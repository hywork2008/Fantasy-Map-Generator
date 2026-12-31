import {
  type ApproachCommercePlan,
  type ApproachCommerceRoad,
  commerceGateShares,
  mainCommerceRoadIndex,
  resolveApproachCommerce
} from "@/city-editor/generators/approachCommerce";
import { type CommerceSeat, commerceSeat } from "@/city-editor/generators/commerceCulture";
import {
  type CommerceFacilityRole,
  facilityRolesFromShares,
  placeCommerceFacilitiesOn
} from "@/city-editor/generators/commerceGateFacilities";
import { type CourtAdmission, courtAdmission, stableSpacesFromWagons } from "@/city-editor/generators/gateInnPlacement";
import { nearestOnPolyline, pointInPolygon, polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import { COBBLE_WIDTH_SCALE } from "@/city-editor/generators/roadTraffic";
import { validateVectorCommerce } from "@/city-editor/generators/vector/commerceWorks";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { regionBoolean, regionsExceed, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { type PathSample, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { validateVectorInns } from "@/city-editor/generators/vector/inn";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { SiteLodging } from "@/city-editor/types/contracts/burgSiteEconomy";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCommerceYard } from "@/city-editor/types/vector/commerce";
import type { CurveAnchor, VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorBlock, VectorPolygon } from "@/city-editor/types/vector/generation";
import { descriptorRoadIndex, vectorApproachBands } from "./approachBands";
import { isCastlePostern } from "./castleIds";
import { vectorWorksSite } from "./guilds";
import { joinedLand } from "./joinedLand";
import { CIVIC_PLAZA_ID } from "./market";
import { vectorTownExtent } from "./townExtent";

/** A town's gates as the mesh editor's ward and commerce rules read them: where each road enters the town. */
export interface VectorTownGate {
  point: Point;
  /** The descriptor road it carries, when it is an FMG road or one of its branches. */
  roadIndex?: number;
}

/**
 * Where the town's roads enter it: the passage gates of its wall, or where an open town's approaches leave its land
 * (the start of their land-use bands, P9e-1). A gate carrying no road is kept, without a road index.
 */
export function vectorTownGates(doc: VectorCityDocument): VectorTownGate[] {
  const roads = doc.site?.descriptor?.roads ?? [],
    index = (pathId: string) => {
      const i = descriptorRoadIndex(roads, pathId);
      return i >= 0 ? { roadIndex: i } : {};
    },
    walled = Object.values(doc.connections.gates).filter(
      g => g.kind === "passage" && doc.paths[g.wallPathId] && !isCastlePostern(doc, g)
    );
  if (walled.length)
    return walled.map(g => {
      const road = doc.connections.nodes[g.nodeId]?.anchors.find(a => doc.paths[a.pathId]?.role === "road");
      return { point: evaluateAnchor(doc.paths[g.wallPathId], g.anchor), ...(road ? index(road.pathId) : {}) };
    });
  const { bands, open } = vectorApproachBands(doc);
  return open ? bands.map(b => ({ point: b.points[0], ...index(b.groupId) })) : [];
}

/**
 * The market street of an FMG city generated with `approachCommerce: "on"` (approach-commerce-quarters.md §6.1,
 * feature parity P9f): the busiest gate by its measured cargo (or the through axis of two gates, or a sea landing that
 * outweighs them) and the street from it to the plaza. Null when the setting is off, the town is not an FMG city, or
 * no gate carries a measured profile, as in the mesh editor.
 */
export function vectorCommercePlan(doc: VectorCityDocument): ApproachCommercePlan | null {
  const descriptor = doc.site?.descriptor;
  if (!descriptor || doc.context.requestedSettings?.approachCommerce !== "on") return null;
  const roads = descriptor.roads as readonly ApproachCommerceRoad[],
    plaza = doc.environment?.features[CIVIC_PLAZA_ID],
    harbor = Object.values(doc.environment?.features ?? {}).find(f => f.kind === "harbor");
  return resolveApproachCommerce({
    roads,
    importedRoads: roads.map((_, sourceIndex) => ({ sourceIndex })),
    gates: vectorTownGates(doc).map(g => ({
      point: g.point,
      ...(g.roadIndex !== undefined ? { roadIndex: g.roadIndex } : {}),
      water: false
    })),
    plaza: plaza ? polygonCentroid(plaza.boundary.outer) : (doc.site?.center ?? null),
    landing: harbor ? polygonCentroid(harbor.boundary.outer) : null,
    port: !!descriptor.burg.port,
    extentMeters: vectorTownExtent(doc)
  });
}

/** Whether a lot stands on the open market ground inside the main gate (`marketFunnelDisks`). */
export function inMarketFunnel(plan: ApproachCommercePlan | null, polygon: readonly Point[]): boolean {
  if (!plan?.funnel.length) return false;
  return plan.funnel.some(
    d =>
      pointInPolygon(d.center, polygon as Point[]) ||
      polygon.some((p, i) => {
        const q = polygon[(i + 1) % polygon.length],
          dx = q[0] - p[0],
          dy = q[1] - p[1],
          l2 = dx * dx + dy * dy || 1,
          t = Math.max(0, Math.min(1, ((d.center[0] - p[0]) * dx + (d.center[1] - p[1]) * dy) / l2));
        return Math.hypot(p[0] + dx * t - d.center[0], p[1] + dy * t - d.center[1]) < d.radius;
      })
  );
}

/** The culture seat of the town's commerce (§6.5): Japanese, a caravanserai culture (Islamic) or European. */
export function vectorCommerceSeat(doc: VectorCityDocument): CommerceSeat {
  const descriptor = doc.site?.descriptor;
  return commerceSeat({ civilization: descriptor?.civilization, facilities: descriptor?.economy?.facilities });
}

/**
 * The cargo roles of the town's gates (§6.3, `facilityRolesFromShares`): a livestock market, a grain market and
 * granary, a bulk yard or a caravanserai per gate whose cargo asks for one, and the retail court by the plaza. A land
 * role stands at its gate. Empty unless approach commerce is on.
 */
export function vectorCommerceRoles(doc: VectorCityDocument): CommerceFacilityRole[] {
  const descriptor = doc.site?.descriptor;
  if (!descriptor || doc.context.requestedSettings?.approachCommerce !== "on") return [];
  const plaza = doc.environment?.features[CIVIC_PLAZA_ID],
    centre = plaza ? polygonCentroid(plaza.boundary.outer) : (doc.site?.center ?? [0, 0]),
    gates = vectorTownGates(doc),
    harbor = Object.values(doc.environment?.features ?? {}).find(f => f.kind === "harbor"),
    roles = facilityRolesFromShares(
      commerceGateShares(descriptor.roads as readonly ApproachCommerceRoad[], !!descriptor.burg.port),
      centre
    );
  return roles.flatMap((role): CommerceFacilityRole[] => {
    if (role.kind === "retailMarket") return [role];
    if (role.roadIndex == null)
      return role.kind === "caravanserai" && harbor ? [{ ...role, point: polygonCentroid(harbor.boundary.outer) }] : [];
    const gate = gates.find(g => g.roadIndex === role.roadIndex);
    return gate ? [{ ...role, point: gate.point }] : [];
  });
}

/** A descriptor road's approach beyond the town, its townward end first. */
export function vectorApproachOut(
  doc: VectorCityDocument,
  roadIndex: number,
  insideTown: (p: Point) => boolean
): Point[] | null {
  const road = doc.site?.descriptor?.roads[roadIndex],
    path =
      road &&
      (doc.paths[`fmg-road:${road.routeId}:${roadIndex}`] ?? doc.paths[`fmg-branch:${road.routeId}:${roadIndex}`]);
  if (!path) return null;
  let points = samplePath(path).map(s => s.point);
  if (!insideTown(points[0]) && insideTown(points.at(-1)!)) points = [...points].reverse();
  const out = points.findIndex(p => !insideTown(p));
  return out < 0 ? null : points.slice(Math.max(0, out - 1));
}

/**
 * The cargo gate works of a town with approach commerce (approach-commerce-quarters.md §6.3, P9f-2), by the mesh
 * editor's rules (`placeCommerceFacilities`): a livestock market beside the road outside its gate, a grain market and
 * a granary just inside it, a retail court by the plaza, and a caravanserai (a khan by the plaza in a caravanserai
 * culture) on the street from its gate. The site grows to take the works beyond it; a caravanserai joins the inns.
 */
export function raiseVectorCommerce(
  doc: VectorCityDocument,
  blocks: VectorBlock[]
): { document: VectorCityDocument; wanted: number; placed: number } {
  const roles = vectorCommerceRoles(doc).filter(r => r.kind !== "bulkYard"),
    site = doc.site;
  if (!roles.length || !site) return { document: doc, wanted: 0, placed: 0 };
  const { view, insideTown } = vectorWorksSite(doc, blocks),
    plaza = doc.environment?.features[CIVIC_PLAZA_ID],
    year = site.descriptor?.economy?.year ?? 0,
    works = placeCommerceFacilitiesOn(
      view,
      roles,
      plaza ? polygonCentroid(plaza.boundary.outer) : site.center,
      i => vectorApproachOut(doc, i, insideTown),
      year,
      vectorCommerceSeat(doc),
      true
    ),
    placed = works.yards.length + works.inns.length;
  if (!placed) return { document: doc, wanted: roles.length, placed: 0 };
  const yards = works.yards.map(
      (y): VectorCommerceYard => ({
        id: y.id,
        form: y.form,
        name: y.name,
        areaM2: y.areaM2,
        year: y.year,
        outside: y.outside,
        polygon: polygonArea(y.polygon) < 0 ? [...y.polygon].reverse() : y.polygon
      })
    ),
    outside = [...yards.map(y => y.polygon), ...works.inns.map(i => i.footprint)]
      .map((outer): VectorPolygon => ({ outer: polygonArea(outer) < 0 ? [...outer].reverse() : outer, holes: [] }))
      .filter(r => regionsExceed([r], site.domain, 1e-3));
  const next: VectorCityDocument = {
    ...doc,
    site: outside.length ? { ...site, domain: joinedLand(regionBoolean(site.domain, outside, "union")) } : site,
    environment: {
      features: {},
      hidden: [],
      ...doc.environment,
      ...(yards.length ? { commerce: { yards } } : {}),
      ...(works.inns.length ? { inns: [...(doc.environment?.inns ?? []), ...works.inns] } : {})
    }
  };
  return validateVectorCommerce(next).length || validateVectorInns(next).length
    ? { document: doc, wanted: roles.length, placed: 0 }
    : { document: next, wanted: roles.length, placed };
}

/**
 * The commerce inn of a town with approach commerce (§6.2, `commerceInnRequest`): one wayside inn on the land main
 * gate's approach, its court sized by that gate's wagons a year (12 m² a stall), admitting them by turning or through
 * a second gate; in a Japanese town on the market street in the centre. Null when the setting is off, the main gate
 * is the sea, or the court would hold no wagon.
 */
export function vectorCommerceInn(doc: VectorCityDocument): {
  lodging: SiteLodging;
  admission: CourtAdmission;
  seat: "outside" | "center";
  path: VectorPath;
} | null {
  const descriptor = doc.site?.descriptor;
  if (!descriptor || doc.context.requestedSettings?.approachCommerce !== "on") return null;
  const roads = descriptor.roads as readonly ApproachCommerceRoad[],
    index = mainCommerceRoadIndex(roads, !!descriptor.burg.port);
  if (index == null) return null;
  const profile = roads[index]?.approachProfile,
    stableSpaces = profile ? stableSpacesFromWagons(profile.wagonsPerYear) : 0,
    admission = courtAdmission(stableSpaces),
    road = descriptor.roads[index],
    path = doc.paths[`fmg-road:${road.routeId}:${index}`] ?? doc.paths[`fmg-branch:${road.routeId}:${index}`];
  if (!admission || !path) return null;
  return {
    lodging: { kind: "inn", count: 1, scale: 1, stableSpaces },
    admission,
    seat: vectorCommerceSeat(doc) === "japanese" ? "center" : "outside",
    path
  };
}

/** The market street's widths tried, as the mesh editor's cobbled step (`COBBLE_WIDTH_SCALE`), then a narrower one. */
const MARKET_STREET_SCALES = [COBBLE_WIDTH_SCALE, 1.3] as const;
/** Over this length inside the gate the market street widens from the road's width to its own. */
const MARKET_STREET_RAMP_METERS = 8;

/**
 * The market street of a town with approach commerce one step wider than its road inside the town (§6.1,
 * `marketStreetWidthMeters`, P9f-2): the road of the main gate (and of its axis partner) widens just inside its gate
 * and keeps its width to its town end. A meshless town lays its civic centre before its gates, so a width that would
 * reach the plaza, a placement or any other ground the document checks is narrowed, then dropped. Returns the paths
 * widened.
 */
export function widenVectorMarketStreet(doc: VectorCityDocument): string[] {
  const plan = vectorCommercePlan(doc),
    descriptor = doc.site?.descriptor;
  if (!plan || !descriptor) return [];
  let baseline: Set<string> | undefined;
  const gates = vectorTownGates(doc),
    widened: string[] = [],
    taken = (path: VectorPath) => {
      const surface = pathSurface(path);
      return [
        ...Object.values(doc.environment?.features ?? {}).map(f => f.boundary),
        ...Object.values(doc.placements).map(p => p.site)
      ].filter(r => regionsOverlap([surface], [r], 1e-3));
    };
  for (const index of plan.gateIndexes) {
    const gate = gates[index];
    if (gate?.roadIndex === undefined) continue;
    const road = descriptor.roads[gate.roadIndex],
      id = [`fmg-road:${road.routeId}:${gate.roadIndex}`, `fmg-branch:${road.routeId}:${gate.roadIndex}`].find(
        k => doc.paths[k]
      );
    const path = id ? doc.paths[id] : undefined;
    if (!path || path.width.stations.length || pathIsClosed(path)) continue;
    const samples = samplePath(path),
      line = samples.map(q => q.point),
      hit = nearestOnPolyline(gate.point, line),
      gateDistance =
        samples[hit.segIndex].distance + (samples[hit.segIndex + 1].distance - samples[hit.segIndex].distance) * hit.t,
      end = samples.at(-1)!,
      // The town end of the road is the one nearer the plaza.
      inwardAtStart =
        Math.hypot(samples[0].point[0] - plan.plaza[0], samples[0].point[1] - plan.plaza[1]) <
        Math.hypot(end.point[0] - plan.plaza[0], end.point[1] - plan.plaza[1]),
      rampDistance = gateDistance + (inwardAtStart ? -1 : 1) * MARKET_STREET_RAMP_METERS;
    if (rampDistance <= 1 || rampDistance >= end.distance - 1) continue;
    const gateAnchor = anchorAt(samples, gateDistance),
      rampAnchor = anchorAt(samples, rampDistance),
      endAnchor = end.anchor;
    const before = new Set(taken(path)),
      narrow = { leftMeters: path.width.leftMeters, rightMeters: path.width.rightMeters };
    for (const scale of MARKET_STREET_SCALES) {
      const wide = { leftMeters: narrow.leftMeters * scale, rightMeters: narrow.rightMeters * scale },
        candidate: VectorPath = {
          ...path,
          width: inwardAtStart
            ? {
                ...path.width,
                ...wide,
                stations: [
                  { anchor: rampAnchor, ...wide },
                  { anchor: gateAnchor, ...narrow },
                  { anchor: endAnchor, ...narrow }
                ]
              }
            : {
                ...path.width,
                ...narrow,
                stations: [
                  { anchor: gateAnchor, ...narrow },
                  { anchor: rampAnchor, ...wide },
                  { anchor: endAnchor, ...wide }
                ]
              }
        };
      try {
        if (taken(candidate).some(r => !before.has(r))) continue;
      } catch {
        continue;
      }
      const original = doc.paths[path.id],
        site = doc.site!,
        fixed = site.fixedPaths;
      baseline ??= new Set(validateVectorDocument(doc));
      // An FMG road is the site's fixed input: the site keeps the width it is laid with.
      doc.paths[path.id] = candidate;
      if (fixed.some(p => p.id === path.id))
        doc.site = { ...site, fixedPaths: fixed.map(p => (p.id === path.id ? structuredClone(candidate) : p)) };
      if (validateVectorDocument(doc).some(e => !baseline!.has(e))) {
        doc.paths[path.id] = original;
        doc.site = site;
        continue;
      }
      widened.push(path.id);
      break;
    }
  }
  return widened;
}

/** The anchor at `distance` along a sampled path: between two samples of one segment, its parameter by distance. */
function anchorAt(samples: PathSample[], distance: number): CurveAnchor {
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1],
      b = samples[i];
    if (distance > b.distance) continue;
    if (a.anchor.segmentId !== b.anchor.segmentId || b.distance - a.distance < 1e-9)
      return distance - a.distance < b.distance - distance ? a.anchor : b.anchor;
    const k = (distance - a.distance) / (b.distance - a.distance);
    return { ...a.anchor, t: a.anchor.t + (b.anchor.t - a.anchor.t) * k };
  }
  return samples.at(-1)!.anchor;
}
