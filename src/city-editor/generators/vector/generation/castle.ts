import type { Point } from "../../../types/primitives";
import type { VectorCityDocument } from "../../../types/vector/document";
import type { VectorFeature } from "../../../types/vector/environment";
import type { VectorGenerationSettings, VectorPolygon } from "../../../types/vector/generation";
import { buildFortressPlanOnRing } from "../../castleLayoutBuilder";
import { resolveCastleStyle } from "../../castlePatterns";
import { pointInPolygon } from "../../geom";
import { makeRng } from "../../prng";
import { featureReservations } from "../environmentState";
import { buildVectorFeature } from "../featureBuild";
import { evaluateAnchor } from "../geometry/curves";
import { distance } from "../geometry/network";
import { containsRegion, regionArea, regionsOverlap } from "../geometry/regions";
import { samplePath } from "../geometry/sampling";
import { pathSurface, simpleContour } from "../geometry/surfaces";
import { allVectorWater } from "../geometry/water";
import { vectorOccupiedSites } from "../occupancy";
import { vectorTerrain } from "../terrain";

export const CASTLE_SITE_ID = "castle-site";
export const CASTLE_FEATURE_ID = "feature:castle";
/** The mesh editor's castle moat (`circuits.ts`: 8 m). */
const CASTLE_MOAT_METERS = 8;
type CastleSize = "tiny" | "small" | "standard" | "large";
/** The mesh editor's target precinct per size (`castlePlacement.ts`). */
const TARGET_AREA: Record<CastleSize, number> = { tiny: 1800, small: 4000, standard: 9000, large: 18000 };

const square = (center: Point, side: number, angle: number): VectorPolygon => {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return {
    outer: [
      [-side / 2, -side / 2],
      [side / 2, -side / 2],
      [side / 2, side / 2],
      [-side / 2, side / 2]
    ].map(([x, y]) => [center[0] + x * c - y * s, center[1] + x * s + y * c] as Point),
    holes: []
  };
};

/**
 * Reserve the castle precinct before the streets are routed, by the mesh editor's siting rules on the site
 * instead of its cells: size by the town radius (small at 120 m or less, else standard, stepping down when it
 * does not fit), position on the edge in 85% of towns and central otherwise, backed away from the approach roads
 * (the land front), inside the town wall and clear of water, roads, walls and the civic precinct. A detached
 * castle outside the town is not sited: the meshless site holds the town alone.
 */
export function reserveVectorCastle(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  /** Sites an earlier pass found cutting an approach off from the centre (`generateVectorSkeleton`). */
  avoid: VectorPolygon[] = []
): boolean {
  const castle = settings.castle;
  if (!castle || !doc.site) return false;
  const hub = doc.site.center,
    radius = Math.max(...doc.site.domain.flatMap(d => d.outer.map(p => distance(p, hub)))),
    rng = makeRng(`${settings.seed}:castle:placement`),
    preferred = castle.position === "auto" ? (rng() < 0.85 ? "edge" : "central") : castle.position,
    positions = castle.position === "auto" ? [preferred, preferred === "edge" ? "central" : "edge"] : [preferred],
    size: CastleSize = castle.size === "auto" ? (radius <= 120 ? "small" : "standard") : castle.size,
    sizes: CastleSize[] =
      castle.size !== "auto" ? [size] : size === "standard" ? ["standard", "small", "tiny"] : [size, "tiny"];
  const roads = Object.values(doc.paths).filter(p => p.role === "road"),
    // The land front: the mean bearing of the approach roads' outer ends.
    front = roads.reduce<Point>(
      (sum, road) => {
        const points = samplePath(road).map(s => s.point),
          far = distance(points[0], hub) > distance(points.at(-1)!, hub) ? points[0] : points.at(-1)!,
          d = distance(far, hub) || 1;
        return [sum[0] + (far[0] - hub[0]) / d, sum[1] + (far[1] - hub[1]) / d];
      },
      [0, 0]
    ),
    walls = Object.values(doc.paths).filter(p => p.role === "wall"),
    outerWall = walls
      .map(w => samplePath(w).map(s => s.point))
      .sort((a, b) => Math.abs(regionArea({ outer: b, holes: [] })) - Math.abs(regionArea({ outer: a, holes: [] })))[0],
    blocked = [
      ...allVectorWater(doc),
      ...featureReservations(doc),
      ...vectorOccupiedSites(doc, "reserved"),
      ...walls.map(pathSurface),
      ...roads.map(pathSurface),
      ...Object.values(doc.regions).filter(r => r.kind === "reservation")
    ];
  const angles = Array.from({ length: 32 }, (_, i) => (i * Math.PI) / 16).sort(
    (a, b) => Math.cos(a) * front[0] + Math.sin(a) * front[1] - (Math.cos(b) * front[0] + Math.sin(b) * front[1])
  );
  const fits = (site: VectorPolygon) =>
    !site.outer.some(p => !containsRegion(doc.site!.domain, p)) &&
    !(outerWall && site.outer.some(p => !pointInPolygon(p, outerWall))) &&
    !regionsOverlap([site], blocked, 1e-5) &&
    !regionsOverlap([site], avoid, 1e-5);
  const candidates = (position: string, sz: CastleSize) => {
    const side = Math.sqrt(TARGET_AREA[sz]),
      reaches =
        position === "edge"
          ? Array.from({ length: 12 }, (_, i) => radius - side * 0.75 - i * radius * 0.04)
          : Array.from({ length: 6 }, (_, i) => side * 0.6 + i * radius * 0.04);
    return reaches.flatMap(reach =>
      reach < side * 0.5
        ? []
        : angles.map(angle => ({
            side,
            site: square([hub[0] + Math.cos(angle) * reach, hub[1] + Math.sin(angle) * reach], side, angle)
          }))
    );
  };
  // On natural relief the castle reads the ground (docs/plan/ce-meshless-natural-relief.md §6.4): a stone castle
  // takes the most prominent site, a motte the low ground; both keep off ground too steep to build its court on.
  if (doc.environment?.relief) {
    const height = vectorTerrain(doc).heightAt,
      motte = castleStyleOf(castle.style, doc).style === "motte-bailey";
    for (const sz of sizes) {
      const scored = [...new Set(positions)]
        .flatMap(position => candidates(position, sz))
        .map(c => ({ ...c, score: siteScore(c.site.outer, c.side, height, motte, height(hub)) }))
        .sort((a, b) => b.score - a.score);
      const best = scored.find(c => fits(c.site));
      if (best) {
        doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...best.site };
        return true;
      }
    }
    return false;
  }
  for (const position of positions)
    for (const sz of sizes)
      for (const { site } of candidates(position, sz)) {
        if (!fits(site)) continue;
        doc.regions[CASTLE_SITE_ID] = { id: CASTLE_SITE_ID, kind: "reservation", ...site };
        return true;
      }
  return false;
}

/** Above this fall across its court, a castle site is penalised: its bailey or ward would stand on a slope. */
const CASTLE_SITE_FALL = 0.15;
/**
 * A castle site on relief (§6.4): its prominence over the ground about it (positive for a hill top or a spur's end),
 * for a stone castle, or its lowness for a motte; less for a court on steep ground.
 */
function siteScore(
  ring: Point[],
  side: number,
  height: (p: Point) => number,
  motte: boolean,
  /** The town centre's ground: on an even slope, where no site stands out, a stone castle takes the upper end. */
  town: number
): number {
  const center: Point = [
      ring.reduce((n, p) => n + p[0], 0) / ring.length,
      ring.reduce((n, p) => n + p[1], 0) / ring.length
    ],
    inside: number[] = [];
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++) {
      const u = (i / 2) * 0.45,
        v = (j / 2) * 0.45,
        a: Point = [ring[1][0] - ring[0][0], ring[1][1] - ring[0][1]],
        b: Point = [ring[3][0] - ring[0][0], ring[3][1] - ring[0][1]];
      inside.push(height([center[0] + a[0] * u + b[0] * v, center[1] + a[1] * u + b[1] * v]));
    }
  const around = Array.from({ length: 16 }, (_, k) => {
      const angle = (k * Math.PI) / 8,
        reach = side * 0.7 + 40;
      return height([center[0] + Math.cos(angle) * reach, center[1] + Math.sin(angle) * reach]);
    }),
    mean = (values: number[]) => values.reduce((n, v) => n + v, 0) / values.length,
    prominence = mean(inside) - mean(around),
    fall = (Math.max(...inside) - Math.min(...inside)) / (side * 0.9),
    steep = Math.max(0, fall - CASTLE_SITE_FALL) * 100;
  return (motte ? -prominence : prominence + (mean(inside) - town) * 0.5) - steep;
}

const BUILDING_HEIGHT: Record<string, number> = {
  main_keep: 24,
  small_keep: 16,
  great_hall: 12,
  palace_wing: 11,
  chapel: 14,
  barracks: 8,
  service: 7,
  watari_yagura: 9,
  tamon_yagura: 9
};

/**
 * Raise the castle on its reserved precinct once the streets exist (P4e): the curtain, gate, approach and moat
 * by the castle feature, and the works inside by the mesh editor's style builder on that curtain ring
 * (`buildFortressPlanOnRing`, style by period and culture as `resolveCastleStyle`). Its paths stay generated.
 */
export function raiseVectorCastle(doc: VectorCityDocument, settings: VectorGenerationSettings): VectorCityDocument {
  const site = doc.regions[CASTLE_SITE_ID];
  if (!site || !settings.castle) return doc;
  delete doc.regions[CASTLE_SITE_ID];
  const boundary: VectorPolygon = { outer: site.outer, holes: site.holes },
    center: Point = [
      site.outer.reduce((n, p) => n + p[0], 0) / site.outer.length,
      site.outer.reduce((n, p) => n + p[1], 0) / site.outer.length
    ],
    roads = Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => ({ p, d: Math.min(...samplePath(p).map(s => distance(s.point, center))) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 6);
  const origins = new Map(Object.values(doc.paths).map(p => [p.id, p.origin]));
  let built: VectorCityDocument | undefined;
  for (const { p } of roads)
    try {
      built = buildVectorFeature(
        doc,
        {
          kind: "castle",
          boundary,
          roadId: p.id,
          density: 0,
          heightMeters: BUILDING_HEIGHT.main_keep,
          activity: "closed",
          culture: settings.wallMaterial === "wood" ? "timber" : "stone",
          moatWidthMeters: settings.castle.moat ? CASTLE_MOAT_METERS : 0
        },
        CASTLE_FEATURE_ID
      );
      break;
    } catch {
      // the next road
    }
  if (!built) return doc;
  // The feature marks what it touched as hand-made; here it is generation output.
  for (const path of Object.values(built.paths))
    if (path.id.startsWith(`${CASTLE_FEATURE_ID}:`)) path.origin = "automatic";
    else if (origins.has(path.id)) path.origin = origins.get(path.id)!;
  const feature = built.environment!.features[CASTLE_FEATURE_ID],
    curtain = built.paths[`${CASTLE_FEATURE_ID}:curtain`],
    gate = Object.values(built.connections.gates).find(g => g.wallPathId === curtain?.id);
  if (curtain && gate) {
    const ring = samplePath(curtain).map(s => s.point),
      plan = buildFortressPlanOnRing(
        distance(ring[0], ring.at(-1)!) < 1e-6 ? ring.slice(0, -1) : ring,
        evaluateAnchor(curtain, gate.anchor),
        castle(settings.castle.style, built)
      ),
      inside = (polygon: Point[]) => polygon.every(p => containsRegion([feature.boundary], p));
    const pieces: VectorFeature["pieces"] = [];
    const piece = (role: VectorFeature["pieces"][number]["role"], polygon: Point[], height: number, color: string) => {
      const ring = polygon.filter((p, i) => distance(p, polygon[(i + polygon.length - 1) % polygon.length]) > 1e-3);
      // Only simple footprints within the precinct are kept, as the document requires of every piece.
      if (ring.length >= 3 && ring.length <= 512 && simpleContour(ring, true) && inside(ring))
        pieces.push({
          id: `${CASTLE_FEATURE_ID}:piece:${pieces.length + 1}`,
          role,
          polygon: { outer: ring, holes: [] },
          heightMeters: height,
          color
        });
    };
    for (const c of plan.courtyards) piece("ground", c.polygon, 0.05, "#cfc3a8");
    let keepKept = false;
    for (const b of plan.buildings) {
      const before = pieces.length;
      // A motte's keep is a timber tower on the mound, not a stone great tower.
      const height = plan.style === "motte-bailey" && b.kind === "main_keep" ? 12 : (BUILDING_HEIGHT[b.kind] ?? 9);
      piece("structure", b.polygon, height, plan.style === "motte-bailey" ? "#7a5f43" : "#8e887e");
      if (b.kind === "main_keep" && pieces.length > before) keepKept = true;
    }
    const beforeTowers = pieces.length;
    for (const t of plan.towers)
      piece(
        "structure",
        t.polygon ??
          Array.from({ length: 10 }, (_, i) => {
            const a = (i * Math.PI * 2) / 10,
              r = t.radius ?? 3;
            return [t.point[0] + Math.cos(a) * r, t.point[1] + Math.sin(a) * r] as Point;
          }),
        t.kind === "wood_watchtower" ? 10 : 14,
        t.kind === "wood_watchtower" ? "#6f5538" : "#7f796f"
      );
    const towersKept = pieces.length - beforeTowers;
    for (const g of plan.defensiveGates) if (g.polygon) piece("structure", g.polygon, 11, "#7f796f");
    // The feature's corner towers stand where the style draws none; its plain keep gives way to the style's.
    const [plainKeep, ...corners] = feature.pieces.filter(p => p.role === "structure");
    if (!towersKept)
      for (const c of corners) pieces.push({ ...c, id: `${CASTLE_FEATURE_ID}:piece:${pieces.length + 1}` });
    if (!keepKept && plainKeep) pieces.push({ ...plainKeep, id: `${CASTLE_FEATURE_ID}:piece:${pieces.length + 1}` });
    if (pieces.some(p => p.role === "structure")) feature.pieces = pieces;
    raiseMotte(built, plan.ramparts);
  }
  return built;
}

/**
 * The motte of a motte-and-bailey castle as earthworks (docs/plan/ce-meshless-natural-relief.md §2.2, §6.4): a mound
 * with a level summit where the castle plan sets its slope, and its own ditch round its foot. Mottes were mostly under
 * 5 m and rarely over 10 m; this one rises with its size, 5 to 9 m, at the upper end so it reads as a mound. On level ground the relief is made for it.
 */
function raiseMotte(doc: VectorCityDocument, ramparts: { kind: string; polygon: Point[] }[]) {
  const slope = ramparts.find(r => r.kind === "motte_slope");
  if (!slope || slope.polygon.length < 3) return;
  const center: Point = [
      slope.polygon.reduce((n, p) => n + p[0], 0) / slope.polygon.length,
      slope.polygon.reduce((n, p) => n + p[1], 0) / slope.polygon.length
    ],
    base = Math.min(...slope.polygon.map(p => distance(p, center))),
    summit = base * 0.52,
    ground = vectorTerrain(doc).heightAt,
    ring = (r: number, n: number) =>
      Array.from({ length: n }, (_, i): Point => {
        const a = (i * Math.PI * 2) / n;
        return [center[0] + Math.cos(a) * r, center[1] + Math.sin(a) * r];
      }),
    foot = ring(base, 16).map(ground),
    rise = Math.min(MOTTE_MAX_METERS, Math.max(MOTTE_MIN_METERS, base * 0.5)),
    ditchRadius = base + MOTTE_DITCH_METERS / 2;
  doc.environment ??= { features: {}, hidden: [] };
  doc.environment.relief ??= { version: 1, source: "settings", seed: 0, parts: [], earthworks: [] };
  const relief = doc.environment.relief;
  relief.earthworks = relief.earthworks.filter(w => w.ownerId !== CASTLE_FEATURE_ID);
  relief.earthworks.push(
    {
      kind: "mound",
      id: `${CASTLE_FEATURE_ID}:motte`,
      ownerId: CASTLE_FEATURE_ID,
      center,
      summitRadiusMeters: summit,
      baseRadiusMeters: base,
      summitMeters: Math.max(...foot) + rise
    },
    {
      kind: "ditch",
      id: `${CASTLE_FEATURE_ID}:motte-ditch`,
      ownerId: CASTLE_FEATURE_ID,
      line: ring(ditchRadius, 24),
      closed: true,
      widthMeters: MOTTE_DITCH_METERS,
      floorWidthMeters: 2,
      floorMeters: Math.min(...ring(ditchRadius, 16).map(ground)) - MOTTE_DITCH_DEPTH_METERS
    }
  );
}
const MOTTE_MIN_METERS = 5;
const MOTTE_MAX_METERS = 9;
const MOTTE_DITCH_METERS = 6;
const MOTTE_DITCH_DEPTH_METERS = 2.5;

function castleStyleOf(style: string | undefined, doc: VectorCityDocument) {
  return castle(style, doc);
}

function castle(style: string | undefined, doc: VectorCityDocument) {
  const civilization = doc.site?.descriptor?.civilization;
  return resolveCastleStyle(
    { historicalPeriod: doc.context.historicalPeriod, civilization, burialProfile: undefined },
    style ? ({ castleStyle: style } as never) : null
  );
}
