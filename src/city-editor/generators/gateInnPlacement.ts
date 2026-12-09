import type { SiteLodging } from "@/city-editor/types/contracts/burgSiteEconomy";
import type { CityDocument, EdgeFeatureGroup, Point } from "@/city-editor/types/document";
import type { GateInn } from "@/city-editor/types/vector/inn";
import { externalGateRoads } from "./approachBeyond";
import { mainCommerceRoadIndex } from "./approachCommerce";
import { commerceSeatFromDocument } from "./commerceCulture";
import { featureGroupVertices } from "./features";
import { nearestOnPolyline } from "./geom";
import type { GuildSiteView, GuildWorksSite } from "./guildFacilityPlacement";
import { cobbledApproach, cobbledWidthMeters, roadUse } from "./roadTraffic";
import { defaultRoadWidthMeters, townExtentMeters } from "./settlementExtent";

/**
 * Wayside inns and caravanserais sit outside the gate of the busiest road.
 * With approach commerce on, one wayside inn sits outside the land main gate
 * and its court follows that gate's wagon count (approach-commerce-quarters.md §6.2).
 * The open court is 12 m² per stall, and the rooms ring that court.
 */

export type { GateInn };

/** One stall's share of the courtyard. */
export const STABLE_COURT_M2 = 12;
export const MIN_COURT_M2 = 64;
export const MAX_COURT_M2 = 1400;

const RING: Record<SiteLodging["kind"], number> = { inn: 5.5, caravanserai: 7.5 };
const NAME: Record<SiteLodging["kind"], string> = { inn: "Wayside Inn", caravanserai: "Caravanserai" };

export function courtAreaM2(stableSpaces: number): number {
  return Math.round(Math.min(MAX_COURT_M2, Math.max(MIN_COURT_M2, Math.max(0, stableSpaces) * STABLE_COURT_M2)));
}

/** Full court sides. `across` is the depth away from the road; the 1.45 ratio matches placement. */
export function courtBox(stableSpaces: number): { area: number; along: number; across: number } {
  const area = courtAreaM2(stableSpaces);
  const across = Math.sqrt(area / 1.45);
  return { area, along: across > 0 ? area / across : 0, across };
}

/** A wagon needs about this radius to turn, and a passage at least this long to drive through. */
export const WAGON_TURN_RADIUS_M = 8;

export type CourtAdmission = "turn" | "through";

/** Stall count for a commerce inn. Zero wagons, and any non-finite count, place nothing. */
export function stableSpacesFromWagons(wagonsPerYear: number): number {
  if (!Number.isFinite(wagonsPerYear) || !(wagonsPerYear > 0)) return 0;
  return Math.round(wagonsPerYear);
}

/**
 * How a commerce court admits wagons. A turning court needs 16 m on the short side.
 * Otherwise a through-yard needs one side of at least 8 m, with a separate exit.
 * Null omits the court. Economy inns do not consult this.
 */
export function courtAdmission(stableSpaces: number): CourtAdmission | null {
  if (!(stableSpaces > 0)) return null;
  const box = courtBox(stableSpaces);
  const short = Math.min(box.along, box.across);
  const long = Math.max(box.along, box.across);
  if (short >= WAGON_TURN_RADIUS_M * 2) return "turn";
  if (long >= WAGON_TURN_RADIUS_M) return "through";
  return null;
}

export interface CommerceInnRequest {
  group: EdgeFeatureGroup;
  lodging: SiteLodging;
  admission: CourtAdmission;
  /** "center" is the Japanese market-street inn. Omitted and "outside" keep the gate court. */
  seat?: "outside" | "center";
}

/**
 * One wayside inn outside the land main gate when commerce quarters are on.
 * Null keeps today's busiest-road lodging, including a sea main gate and a town
 * whose wagon count rounds to zero.
 */
export function commerceInnRequest(document: CityDocument): CommerceInnRequest | null {
  const settings = document.fabric?.generation?.settings;
  if (settings?.approachCommerce !== "on") return null;
  const roads = settings.descriptor?.roads ?? [];
  const port = settings.descriptor?.burg.port === true || settings.config?.features.port === true;
  const index = mainCommerceRoadIndex(roads, port);
  if (index == null) return null;
  const profile = roads[index]?.approachProfile;
  if (!profile) return null;
  const stableSpaces = stableSpacesFromWagons(profile.wagonsPerYear);
  const admission = courtAdmission(stableSpaces);
  if (!admission) return null;
  const group = externalGateRoads(document).find(road => road.group.sourceRoad?.index === index)?.group;
  if (!group) return null;
  const japanese = commerceSeatFromDocument(document) === "japanese";
  return {
    group,
    lodging: { kind: "inn", count: 1, scale: 1, stableSpaces },
    admission,
    seat: japanese ? "center" : "outside"
  };
}

function hypot(a: Point, b: Point): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function rect(center: Point, along: Point, across: Point, halfAlong: number, halfAcross: number): Point[] {
  const at = (u: number, v: number): Point => [
    center[0] + along[0] * u + across[0] * v,
    center[1] + along[1] * u + across[1] * v
  ];
  return [
    at(-halfAlong, -halfAcross),
    at(halfAlong, -halfAcross),
    at(halfAlong, halfAcross),
    at(-halfAlong, halfAcross)
  ];
}

function midpoint(a: Point, b: Point): Point {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

export function stallMarks(court: Point[], spaces: number): Array<[Point, Point]> {
  const drawn = Math.min(8, Math.max(spaces > 0 ? 1 : 0, spaces));
  if (drawn < 1) return [];
  const farA = court[3];
  const farB = court[2];
  const near = midpoint(court[0], court[1]);
  const far = midpoint(farA, farB);
  const span = hypot(near, far) || 1;
  const inward: Point = [((near[0] - far[0]) / span) * 2.2, ((near[1] - far[1]) / span) * 2.2];
  const marks: Array<[Point, Point]> = [];
  for (let i = 1; i <= drawn; i++) {
    const t = i / (drawn + 1);
    const p: Point = [farA[0] + (farB[0] - farA[0]) * t, farA[1] + (farB[1] - farA[1]) * t];
    marks.push([p, [p[0] + inward[0], p[1] + inward[1]]]);
  }
  return marks;
}

function outsideScore(site: GuildSiteView, point: Point): number {
  return site.insideTown(point) ? 0 : site.townDistance(point) + 1;
}

function townFirst(site: GuildSiteView, points: Point[]): Point[] {
  if (points.length < 2) return points;
  return outsideScore(site, points.at(-1)!) >= outsideScore(site, points[0]) ? points : [...points].reverse();
}

function chainBeyond(cursor: Point, pieces: Point[][]): Point[] {
  const unused = pieces.filter(piece => piece.length >= 2).map(piece => piece.map(point => [...point] as Point));
  const extra: Point[] = [];
  let at = cursor;
  while (unused.length) {
    let best = -1;
    let bestDistance = 80;
    let reverse = false;
    for (let i = 0; i < unused.length; i++) {
      const piece = unused[i];
      const start = hypot(piece[0], at);
      const end = hypot(piece.at(-1)!, at);
      const distance = Math.min(start, end);
      if (distance < bestDistance) {
        best = i;
        bestDistance = distance;
        reverse = end < start;
      }
    }
    if (best < 0) break;
    const piece = unused.splice(best, 1)[0];
    if (reverse) piece.reverse();
    for (const point of piece) {
      if (hypot(point, at) > 0.4) extra.push(point);
      at = point;
    }
  }
  return extra;
}

function approachPoints(document: CityDocument, group: EdgeFeatureGroup, site: GuildSiteView): Point[] {
  const mesh = townFirst(
    site,
    featureGroupVertices(document, group)
      .map(id => document.mesh.vertices[id]?.point)
      .filter((point): point is Point => !!point)
  );
  if (mesh.length < 2) return mesh;
  const source = group.sourceRoad;
  const pieces = (document.frameRoads ?? [])
    .filter(leg => source && leg.sourceIndex === source.index && leg.routeId === source.routeId)
    .flatMap(leg => leg.pieces.filter(piece => piece.kind === "road").map(piece => piece.points));
  return [...mesh, ...chainBeyond(mesh.at(-1)!, pieces)];
}

function sample(points: Point[], distance: number): { point: Point; tangent: Point } | null {
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const length = hypot(a, b);
    if (length < 1e-6) continue;
    if (walked + length >= distance) {
      const t = (distance - walked) / length;
      return {
        point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
        tangent: [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
      };
    }
    walked += length;
  }
  return null;
}

function exitDistance(site: GuildWorksSite, points: Point[]): number {
  let walked = 0;
  let wasInside = site.insideTown(points[0]) || site.townDistance(points[0]) < 8;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const length = hypot(a, b);
    if (length < 1e-6) continue;
    const steps = Math.max(1, Math.ceil(length));
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      const point: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const outside = !site.insideTown(point) && site.townDistance(point) > 6;
      if (wasInside && outside) return walked + length * t;
      if (!outside) wasInside = true;
    }
    walked += length;
  }
  return site.insideTown(points[0]) ? walked : 12;
}

function fits(site: GuildWorksSite, polygon: Point[], clearance: number): boolean {
  if (polygon.some(point => site.insideTown(point) || site.townDistance(point) < 4)) return false;
  if (!site.inFrame(polygon, 4)) return false;
  if (site.hitsWater(polygon, 1) || site.hitsRoutes(polygon, 0.8) || site.hitsBlocked(polygon)) return false;
  if (site.hitsLanes(polygon)) return false;
  // The near wall of the inn stays beyond the gate's glacis, plain or barbican.
  if (!site.clearsGlacis(polygon, clearance)) return false;
  return true;
}

function busiestGroup(document: CityDocument): EdgeFeatureGroup | null {
  let best: { group: EdgeFeatureGroup; traffic: number; rank: number } | null = null;
  for (const exit of externalGateRoads(document)) {
    const use = roadUse(document, exit.group.sourceRoad?.index, exit.group.sourceRoad?.routeId);
    if (!use || use.traffic <= 0) continue;
    if (!best || use.traffic > best.traffic || (use.traffic === best.traffic && use.trafficRank > best.rank))
      best = { group: exit.group, traffic: use.traffic, rank: use.trafficRank };
  }
  return best?.group ?? null;
}

function openings(
  footprint: Point[],
  court: Point[],
  admission?: CourtAdmission
): { entrance: [Point, Point]; exit?: [Point, Point] } {
  // Through-yard: townward short end in, outer short end out. +along is away from town.
  if (admission === "through") {
    return {
      entrance: [midpoint(footprint[0], footprint[3]), midpoint(court[0], court[3])],
      exit: [midpoint(footprint[1], footprint[2]), midpoint(court[1], court[2])]
    };
  }
  return { entrance: [midpoint(footprint[0], footprint[1]), midpoint(court[0], court[1])] };
}

function placeOne(
  site: GuildWorksSite,
  lodging: SiteLodging,
  points: Point[],
  start: number,
  roadHalf: number,
  year: number,
  index: number,
  clearance: number,
  reach: number,
  admission?: CourtAdmission
): (GateInn & { station: number; span: number }) | null {
  const box = courtBox(lodging.stableSpaces);
  const courtAlong = box.along / 2;
  const courtAcross = box.across / 2;
  const ring = RING[lodging.kind];
  const halfAlong = courtAlong + ring;
  const halfAcross = courtAcross + ring;
  // Walk far enough to clear the curtain, or the barbican face, before the rooms start.
  for (let extra = 0; extra <= 200 + clearance + reach; extra += 14) {
    const at = sample(points, start + halfAcross + 16 + extra);
    if (!at) break;
    for (const sign of [1, -1] as const) {
      const away: Point = [-at.tangent[1] * sign, at.tangent[0] * sign];
      const center: Point = [
        at.point[0] + away[0] * (halfAcross + roadHalf + 2.5),
        at.point[1] + away[1] * (halfAcross + roadHalf + 2.5)
      ];
      const footprint = rect(center, at.tangent, away, halfAlong, halfAcross);
      if (!fits(site, footprint, clearance)) continue;
      const court = rect(center, at.tangent, away, courtAlong, courtAcross);
      return {
        id: `gate-inn-${lodging.kind}-${index}`,
        kind: lodging.kind,
        name: NAME[lodging.kind],
        stableSpaces: lodging.stableSpaces,
        count: lodging.count,
        year,
        footprint,
        court,
        ...openings(footprint, court, admission),
        stalls: stallMarks(court, lodging.stableSpaces),
        station: start + halfAcross + 16 + extra,
        span: halfAlong * 2
      };
    }
  }
  return null;
}

const CENTER_STATIONS = [22, 36, 52, 68];
const TOIYA_STATIONS = [36, 52, 68, 22];

/** Townward end first, extended back to the plaza when the drawn approach starts at the gate. */
function towardPlaza(points: Point[]): Point[] {
  const plaza: Point = [0, 0];
  const forward = hypot(points[0], plaza) <= hypot(points[points.length - 1], plaza) ? points : [...points].reverse();
  if (hypot(forward[0], plaza) <= 8) return forward;
  return [plaza, ...forward];
}

function insideCourt(site: GuildWorksSite, polygon: Point[]): boolean {
  if (!polygon.every(point => site.insideTown(point))) return false;
  if (!site.inFrame(polygon, 2)) return false;
  if (site.hitsWater(polygon, 0.6) || site.hitsRoutes(polygon, 0.6) || site.hitsBlocked(polygon)) return false;
  return !site.hitsLanes(polygon);
}

/** A court beside the market street, inside the town. */
function placeBeside(
  site: GuildWorksSite,
  points: Point[],
  stations: readonly number[],
  preferSign: 1 | -1,
  lodging: SiteLodging,
  name: string,
  id: string,
  year: number,
  roadHalf: number,
  admission?: CourtAdmission
): GateInn | null {
  const box = courtBox(lodging.stableSpaces);
  const courtAlong = box.along / 2;
  const courtAcross = box.across / 2;
  const ring = RING[lodging.kind];
  const halfAlong = courtAlong + ring;
  const halfAcross = courtAcross + ring;
  const signs: Array<1 | -1> = [preferSign, preferSign === 1 ? -1 : 1];
  for (const distance of stations) {
    const at = sample(points, distance + halfAlong);
    if (!at) continue;
    for (const sign of signs) {
      const away: Point = [-at.tangent[1] * sign, at.tangent[0] * sign];
      const center: Point = [
        at.point[0] + away[0] * (halfAcross + roadHalf + 2.5),
        at.point[1] + away[1] * (halfAcross + roadHalf + 2.5)
      ];
      const footprint = rect(center, at.tangent, away, halfAlong, halfAcross);
      if (!insideCourt(site, footprint)) continue;
      const court = rect(center, at.tangent, away, courtAlong, courtAcross);
      return {
        id,
        kind: lodging.kind,
        name,
        stableSpaces: lodging.stableSpaces,
        count: lodging.count,
        year,
        footprint,
        court,
        ...openings(footprint, court, admission),
        stalls: stallMarks(court, lodging.stableSpaces)
      };
    }
  }
  return null;
}

/** Japanese inn and toiya on the market street. The outside loop still places a caravanserai. */
function placeCenterInns(
  site: GuildWorksSite,
  inns: readonly SiteLodging[],
  points: Point[],
  roadHalf: number,
  year: number,
  admission: CourtAdmission
): GateInn[] {
  const street = towardPlaza(points);
  const placed: GateInn[] = [];
  const inn = inns[0];
  if (inn) {
    const wayside = placeBeside(
      site,
      street,
      CENTER_STATIONS,
      1,
      inn,
      NAME.inn,
      "gate-inn-inn-0",
      year,
      roadHalf,
      admission
    );
    if (wayside) {
      site.claim(wayside.footprint);
      placed.push(wayside);
    }
  }
  const toiya = placeBeside(
    site,
    street,
    TOIYA_STATIONS,
    -1,
    { kind: "inn", count: 1, scale: 1, stableSpaces: 8 },
    "Toiya",
    "gate-inn-toiya-0",
    year,
    roadHalf
  );
  if (toiya) {
    site.claim(toiya.footprint);
    placed.push(toiya);
  }
  return placed;
}

export function placeGateInns(
  site: GuildSiteView,
  lodging: readonly SiteLodging[],
  year: number,
  target?: { group: EdgeFeatureGroup; admission: CourtAdmission; seat?: "outside" | "center" }
): GateInn[] {
  const wanted = lodging.filter(item => item.count > 0);
  if (!wanted.length) return [];
  const group = target?.group ?? busiestGroup(site.document);
  if (!group) return [];
  const points = approachPoints(site.document, group, site);
  if (points.length < 2) return [];
  const use = roadUse(site.document, group.sourceRoad?.index, group.sourceRoad?.routeId);
  const base = defaultRoadWidthMeters(townExtentMeters(site.document.frame));
  const roadHalf = (cobbledApproach(use) ? cobbledWidthMeters(base) : base) / 2;
  return placeInnsOnApproach(site, wanted, year, { points, roadHalf, groupId: group.id }, target);
}

/**
 * Inns and caravanserais along one approach with no town mesh (shared with meshless, P6e): the largest yard first,
 * each just beyond the town edge and the gate's glacis on the approach, the next beyond it; a commerce inn seated in
 * the centre takes the market street instead. `points` run from the town outward.
 */
export function placeInnsOnApproach(
  site: GuildWorksSite,
  wanted: readonly SiteLodging[],
  year: number,
  approach: { points: Point[]; roadHalf: number; groupId: string },
  target?: { admission: CourtAdmission; seat?: "outside" | "center" }
): GateInn[] {
  const { points, roadHalf } = approach;
  const ordered = [...wanted].sort((a, b) => b.stableSpaces - a.stableSpaces || a.kind.localeCompare(b.kind));
  const placed: GateInn[] = [];
  const center = target?.seat === "center";
  if (center && target) {
    placed.push(
      ...placeCenterInns(
        site,
        ordered.filter(item => item.kind === "inn"),
        points,
        roadHalf,
        year,
        target.admission
      )
    );
  }
  const outsideItems = center ? ordered.filter(item => item.kind !== "inn") : ordered;
  let start = exitDistance(site, points);
  const clearance = site.approachClearance(approach.groupId);
  const reach = site.outworkReach(approach.groupId);
  outsideItems.forEach((item, index) => {
    // The through-yard rule is for the commerce inn. A caravanserai keeps one road-side door.
    const admission = target && item.kind === "inn" ? target.admission : undefined;
    const inn = placeOne(site, item, points, start, roadHalf, year, index, clearance, reach, admission);
    if (!inn) return;
    site.claim(inn.footprint);
    placed.push(inn);
    start = inn.station + inn.span + 8;
  });
  return placed;
}

export function innClearsRoad(inn: GateInn, road: Point[], halfWidth: number): boolean {
  return inn.footprint.every(point => nearestOnPolyline(point, road).dist >= halfWidth);
}
