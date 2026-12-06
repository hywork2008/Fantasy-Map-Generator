import { gapBelow } from "@/city-editor/generators/defenseClearance";
import { polygonOverlaps } from "@/city-editor/generators/fortifications";
import { nearestOnPolyline, pointInPolygon, polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import { allocateGrowthBudget, frontageSkewDegrees, polylineArc } from "@/city-editor/generators/urbanGrowth";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { townWallPaths } from "@/city-editor/generators/vector/townWalls";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorGrowthRecord } from "@/city-editor/types/vector/urban";
import type { UrbanMorphologyProfile } from "@/types/urbanMorphology";
import { getUrbanDwellings } from "@/utils/urbanDwellings";
import { growthRandom, outsidePopulationCap } from "@/utils/urbanMorphology";
import { vectorApproachBands, vectorGrowthBands } from "./approachBands";

/** A stretch of land beyond the town where it grows, as the mesh editor's growth plan holds it (`planUrbanGrowth`). */
export interface VectorGrowthRegion {
  id: string;
  /** An approach road beyond the gate, or the way out to an anchor (a cemetery, a religious house). */
  kind: "approachRibbon" | "anchorCluster";
  points: Point[];
  weight: number;
  /** Along `points`, where the region starts and how far it runs; and how far either side of them it reaches. */
  start: number;
  length: number;
  halfWidth: number;
  /** Dwellings the region may take of the town's outside budget. */
  budget: number;
}

/** The growth of an FMG burg with an urban-morphology profile beyond its town (feature parity P9b, P9e-2). */
export interface VectorGrowthPlan {
  walled: boolean;
  outsideCap: number;
  outsideBudget: number;
  regions: VectorGrowthRegion[];
  /** Lines between the approaches that stay open country, and the half width they keep free. */
  openWedges: { points: [Point, Point]; halfWidth: number }[];
  /** The fairground beside the busiest major approach, when the town holds a fair. */
  fair?: Point[];
  /** Why the plan is narrower than the mesh editor's. */
  reasons: string[];
}

/** Half width of an approach's growth: a major approach 55 m either side, a minor one 30 m (`planUrbanGrowth`). */
const MAJOR_HALF_WIDTH = 55;
const MINOR_HALF_WIDTH = 30;
/** An anchor (a cemetery, a religious house) draws houses this far round the way out to it, 100 m along it. */
const ANCHOR = { weight: 0.15, length: 100, halfWidth: 35 } as const;
/** An anchor this far from an approach is not joined to it. */
const ANCHOR_REACH_METERS = 40;
/** A gap of this angle between two approaches stays open country along its bisector, 30 m wide. */
const WEDGE_MIN_RADIANS = Math.PI / 6;
const WEDGE_HALF_WIDTH = 15;
/** Size of the fairground and how far from the road its middle stands: the mesh editor's 24 x 18 m open ground,
 * made 22 m deep so its market day's two rows of stalls stand clear of the 4 m aisle between them (P9f-3). */
const FAIR = { halfLength: 12, halfDepth: 11, offset: 31 } as const;
/** A growth lot is a modest house plot. */
const LOT_M2 = { min: 20, max: 220 } as const;

/**
 * The town's dwellings beyond its land, as the mesh editor's growth plan counts them (`planUrbanGrowth`). A walled
 * town builds outside what it grew since its last wall phase (35% of it), at least 1% of its dwellings when it has an
 * anchor, at most its outside cap (5-25% by its growth and defence pressure). An open town takes the cap: the mesh
 * editor lets it grow along every approach, its rows bounded by the map's cells, while a meshless open town's land is
 * sized for its people and its approaches would otherwise outgrow it.
 */
export function vectorGrowthBudget(
  profile: UrbanMorphologyProfile,
  dwellings: number,
  walled: boolean
): { cap: number; budget: number } {
  const population = dwellings * 4.5,
    cap = Math.floor(outsidePopulationCap(profile, population) * dwellings);
  if (!walled) return { cap, budget: cap };
  const previous = profile.wallPhases.at(-1)?.people ?? population,
    growth = Math.max(0, (population - previous) / 4.5);
  return {
    cap,
    budget: Math.min(cap, Math.ceil(Math.max(profile.anchors.length ? dwellings * 0.01 : 0, growth * 0.35)))
  };
}

/** The town's own land as one ring: inside its outer wall, or an open town's edge. */
function townRing(doc: VectorCityDocument): Point[] | undefined {
  return vectorApproachBands(doc).ring;
}

/**
 * The growth plan of an FMG burg with an urban-morphology profile (P9e-2), by the mesh editor's `planUrbanGrowth`:
 * its approaches (P9b) and the anchors beyond the town joined to them, each taking a share of the outside budget by
 * weight; the open wedges between approaches; the fairground of a town that holds a fair. Undefined without a
 * profile.
 */
export function vectorGrowthPlan(doc: VectorCityDocument): VectorGrowthPlan | undefined {
  const site = doc.site,
    profile = site?.descriptor?.urbanMorphology;
  if (!site || !profile) return undefined;
  const approach = vectorApproachBands(doc),
    ring = approach.ring,
    walled = !approach.open && !!ring,
    dwellings = site.descriptor!.burg.dwellings ?? getUrbanDwellings(doc.context.targetPopulation ?? 0),
    { cap, budget } = vectorGrowthBudget(profile, dwellings, walled),
    bands = vectorGrowthBands(doc, approach.bands) ?? [],
    regions: VectorGrowthRegion[] = [],
    seen = new Set<string>();
  for (const band of bands) {
    if (seen.has(band.growthId)) continue;
    seen.add(band.growthId);
    regions.push({
      id: band.growthId,
      kind: "approachRibbon",
      points: band.points,
      weight: band.weight,
      start: band.clearance,
      length: band.length,
      halfWidth: band.weight >= 0.55 ? MAJOR_HALF_WIDTH : MINOR_HALF_WIDTH,
      budget: 0
    });
  }
  const outside = (p: Point) => !ring || !pointInPolygon(p, ring),
    addAnchor = (id: string, point: Point, access: Point[]) => {
      if (!outside(point) || access.length < 2) return;
      regions.push({
        id: `${profile.seed}:anchor:${id}`,
        kind: "anchorCluster",
        points: access,
        budget: 0,
        start: 0,
        ...ANCHOR
      });
    },
    // An anchor near an approach is reached from it.
    connect = (id: string, point: Point) => {
      const near = bands.map(b => nearestOnPolyline(point, b.points)).sort((a, b) => a.dist - b.dist)[0];
      if (near && near.dist > 0 && near.dist <= ANCHOR_REACH_METERS) addAnchor(id, point, [near.point, point]);
    };
  // A cemetery outside the town is reached by its own way from the road (P6a).
  const cemetery = doc.environment?.features["feature:civic-cemetery"];
  if (cemetery && outside(polygonCentroid(cemetery.boundary.outer)))
    addAnchor(cemetery.id, cemetery.entrance, [cemetery.connector[1], cemetery.connector[0]]);
  for (const monastery of Object.values(doc.environment?.monasteries ?? {})) connect(monastery.id, monastery.gate);
  const church = doc.environment?.features["feature:civic-church"];
  if (church) connect(church.id, polygonCentroid(church.boundary.outer));
  const allocations = allocateGrowthBudget(budget, regions);
  for (const r of regions) r.budget = allocations[r.id];
  // Open country along the bisector of each wide gap between the approaches, from inside the town out past the map.
  const centre = site.center,
    radius = ring
      ? Math.max(...ring.map(p => Math.hypot(p[0] - centre[0], p[1] - centre[1])))
      : doc.frame.extentMeters / 2,
    angles = regions
      .filter(r => r.kind === "approachRibbon")
      .map(r => Math.atan2(r.points.at(-1)![1] - centre[1], r.points.at(-1)![0] - centre[0]))
      .sort((a, b) => a - b),
    openWedges: VectorGrowthPlan["openWedges"] = [];
  if (angles.length >= 2)
    for (let i = 0; i < angles.length; i++) {
      const delta = (angles[(i + 1) % angles.length] - angles[i] + 2 * Math.PI) % (2 * Math.PI);
      if (delta < WEDGE_MIN_RADIANS) continue;
      const a = angles[i] + delta / 2,
        at = (r: number): Point => [centre[0] + Math.cos(a) * r, centre[1] + Math.sin(a) * r];
      openWedges.push({ points: [at(radius * 0.6), at(radius + 600)], halfWidth: WEDGE_HALF_WIDTH });
    }
  // The fairground: on the left of the heaviest major approach, 30% of its way out (at most 100 m).
  let fair: Point[] | undefined;
  if (profile.anchors.some(a => a.kind === "fair")) {
    const road = majorApproaches(regions)[0];
    if (road) fair = fairBeside(road.points, road.start + Math.min(100, road.length * 0.3), FAIR.offset);
  }
  return {
    walled,
    outsideCap: cap,
    outsideBudget: budget,
    regions,
    openWedges,
    ...(fair ? { fair } : {}),
    reasons: regions.length ? [] : ["no-buildable-outside-approach"]
  };
}

/**
 * The growth region a house lot beyond the town belongs to, by the mesh editor's growth mask
 * (`shapeUrbanGrowthFabric`), or none: clear of the fairground and the open wedges, wholly within a region, fronting
 * an approach within 15°, and kept by the rows that thin out from 85% at the region's start to 30% at its end, 35 m
 * at a time. Its draw keys the row number first: the mesh editor's `${id}:row:${n}` leaves neighbouring rows nearly
 * the same draw under FNV-1a, emptying or filling whole approaches (P9b). A modest plot, clear of the glacis.
 */
export function vectorGrowthRegionOf(
  plan: VectorGrowthPlan,
  polygon: Point[],
  wallDistance: (p: Point) => number = () => Infinity,
  /** The rows the plan leaves open at first (`thinned`); a region that has not spent its budget builds them too. */
  thinned = true,
  /** Regions with budget left: of regions laid along the same road, a lot joins one still building. */
  open: (id: string) => boolean = () => true
): VectorGrowthRegion | undefined {
  if (plan.fair && polygonOverlaps(polygon, plan.fair)) return undefined;
  if (plan.openWedges.some(w => gapBelow(polygon, [w.points], w.halfWidth))) return undefined;
  const area = Math.abs(polygonArea(polygon));
  if (area < LOT_M2.min || area > LOT_M2.max) return undefined;
  const holding = plan.regions.filter(r =>
      polygon.every(p => {
        const hit = polylineArc(p, r.points);
        return hit.s >= r.start && hit.s <= r.start + r.length && hit.distance <= r.halfWidth;
      })
    ),
    region = holding.find(r => open(r.id)) ?? holding[0];
  if (!region) return undefined;
  if (region.kind === "approachRibbon") {
    if (frontageSkewDegrees(polygon, region.points) > 15) return undefined;
    if (polygon.some(p => wallDistance(p) < region.start)) return undefined;
  }
  const s = polylineArc(polygonCentroid(polygon), region.points).s,
    progress = Math.min(1, Math.max(0, (s - region.start) / region.length));
  return !thinned || growthRandom(`row:${Math.floor(s / 35)}:${region.id}`) <= 0.85 - 0.55 * progress
    ? region
    : undefined;
}

/** The record the urban stage keeps of the plan: its budget, each region's share and what it built, and the street
 * blocks of an old suburb the last wall took in. */
export function vectorGrowthRecord(
  plan: VectorGrowthPlan,
  remaining: Record<string, number>,
  absorbedBlockIds: string[]
): VectorGrowthRecord {
  return {
    outsideCap: plan.outsideCap,
    outsideBudget: plan.outsideBudget,
    regions: plan.regions.map(r => ({
      id: r.id,
      kind: r.kind,
      budget: r.budget,
      placed: Math.max(0, r.budget - (remaining[r.id] ?? r.budget))
    })),
    openWedges: plan.openWedges.length,
    ...(plan.fair ? { fair: true } : {}),
    absorbedBlockIds,
    reasons: plan.reasons
  };
}

/**
 * The street blocks of an old suburb the town's last wall took in (`planUrbanGrowth`'s absorbed clusters): with more
 * than one wall phase, those between the inner and the outer wall within 60 m of an approach road. Without an inner
 * wall the old line is not drawn, and none is named.
 */
export function vectorAbsorbedBlocks(
  doc: VectorCityDocument,
  blocks: readonly { id: string; polygon: { outer: Point[] } }[]
): { ids: string[]; reason?: string } {
  const profile = doc.site?.descriptor?.urbanMorphology;
  if (!profile || profile.wallPhases.length <= 1) return { ids: [] };
  const walls = townWallPaths(doc),
    inner = walls.find(p => p.id.includes("inner")),
    ring = townRing(doc);
  if (!inner || !ring) return { ids: [], reason: "old-wall-not-representable" };
  const innerLine = samplePath(inner).map(q => q.point),
    approaches = new Set(vectorApproachBands(doc).bands.map(b => b.groupId)),
    roads = Object.values(doc.paths)
      .filter(p => p.role === "road" && approaches.has(p.id))
      .map(p => samplePath(p).map(q => q.point));
  return {
    ids: blocks
      .filter(b => {
        const c = polygonCentroid(b.polygon.outer);
        return (
          pointInPolygon(c, ring) &&
          !pointInPolygon(c, innerLine) &&
          roads.some(line => nearestOnPolyline(c, line).dist < 60)
        );
      })
      .map(b => b.id)
  };
}

/** The major approaches of a growth plan, the heaviest first. */
function majorApproaches(regions: VectorGrowthRegion[]): VectorGrowthRegion[] {
  return regions
    .filter(r => r.kind === "approachRibbon" && r.halfWidth === MAJOR_HALF_WIDTH)
    .sort((a, b) => b.weight - a.weight);
}

/** The fairground's ground `along` metres out along a road, its middle `offset` metres to the road's left (to its
 * right when negative). Undefined past the road's end. */
function fairBeside(points: Point[], along: number, offset: number): Point[] | undefined {
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!l || walked + l < along) {
      walked += l;
      continue;
    }
    const tx = (b[0] - a[0]) / l,
      ty = (b[1] - a[1]) / l,
      c: Point = [a[0] + tx * (along - walked) - ty * offset, a[1] + ty * (along - walked) + tx * offset];
    return (
      [
        [-FAIR.halfLength, -FAIR.halfDepth],
        [FAIR.halfLength, -FAIR.halfDepth],
        [FAIR.halfLength, FAIR.halfDepth],
        [-FAIR.halfLength, FAIR.halfDepth]
      ] as Point[]
    ).map(([u, v]): Point => [c[0] + tx * u - ty * v, c[1] + ty * u + tx * v]);
  }
  return undefined;
}

/** Where the planned fairground is taken (`raiseVectorFair`), the ground tried beside the major approaches, the
 * heaviest first: this far out past their clearance, either side, this far from the road. */
const FAIR_ALONG_METERS = [30, 50, 70, 100, 130, 160];
const FAIR_OFFSETS_METERS = [FAIR.offset, -FAIR.offset, FAIR.offset + 9, -FAIR.offset - 9];

/** The fairground's feature id. */
export const FAIR_FEATURE_ID = "feature:growth-fair";

/**
 * Lay the fairground of a town that holds a fair (P9e-2, `planUrbanGrowth`'s fair): open ground of its own beside
 * its busiest major approach, kept clear of houses. It is laid only where it stands clear of the water, the roads,
 * the placements and the reserved ground; the site takes its land.
 */
export function raiseVectorFair(doc: VectorCityDocument): {
  document: VectorCityDocument;
  placed: boolean;
  /** Why the planned fairground was not laid, when no other ground was clear either (docs/analytics/ce-meshless-fmg-20261205.md E). */
  reason?: string;
} {
  const plan = vectorGrowthPlan(doc),
    site = doc.site;
  if (!plan?.fair || !site) return { document: doc, placed: false };
  const roads = Object.values(doc.paths).filter(p => p.role === "road"),
    blockers: [string, VectorPolygon[]][] = [
      ["water", allVectorWater(doc)],
      ["road", roads.map(pathSurface)],
      ["placement", Object.values(doc.placements).map(p => p.site)],
      ["reserved", featureReservations(doc)]
    ],
    half = doc.frame.extentMeters / 2 - 10;
  // The planned ground first; where it is taken (a meshless town's approaches run past its forest, inns and water),
  // the ground beside the major approaches (docs/analytics/ce-meshless-fmg-20261205.md E).
  const grounds = [
    plan.fair,
    ...[
      ...majorApproaches(plan.regions),
      // A major approach on a causeway or along the water has no dry ground: the other approaches, the heaviest first.
      ...plan.regions
        .filter(r => r.kind === "approachRibbon" && r.halfWidth !== MAJOR_HALF_WIDTH)
        .sort((a, b) => b.weight - a.weight)
    ].flatMap(road =>
      FAIR_ALONG_METERS.filter(d => d < road.length).flatMap(d =>
        FAIR_OFFSETS_METERS.map(offset => fairBeside(road.points, road.start + d, offset))
      )
    )
  ];
  let reason: string | undefined;
  for (const [index, ground] of grounds.entries()) {
    if (!ground) continue;
    const why = (r: string) => {
      if (!index) reason = r;
    };
    if (index && ground.some(p => Math.abs(p[0]) > half || Math.abs(p[1]) > half)) continue;
    const boundary: VectorPolygon = {
        outer: polygonArea(ground) < 0 ? [...ground].reverse() : ground,
        holes: []
      },
      hit = blockers.find(([, regions]) => regionsOverlap([boundary], regions, 1e-5));
    if (hit) {
      why(hit[0]);
      continue;
    }
    const center = polygonCentroid(boundary.outer),
      road = roads
        .map(r => ({
          r,
          d: nearestOnPolyline(
            center,
            samplePath(r).map(s => s.point)
          ).dist
        }))
        .sort((a, b) => a.d - b.d)[0]?.r;
    if (!road) {
      why("no-road");
      continue;
    }
    const access = nearestRoadAnchor(road, center),
      target = evaluateAnchor(road, access),
      entrance = nearestOnPolyline(target, [...boundary.outer, boundary.outer[0]]).point,
      domain = regionBoolean(site.domain, [boundary], "union");
    if (!domain.every(p => simpleContour(p.outer, true) && p.holes.every(h => simpleContour(h, true)))) {
      why("site");
      continue;
    }
    const environment = structuredClone(doc.environment ?? { features: {}, hidden: [] });
    environment.features[FAIR_FEATURE_ID] = {
      id: FAIR_FEATURE_ID,
      kind: "market",
      boundary,
      access,
      entrance,
      connector: [entrance, target],
      pathIds: [],
      placementIds: [],
      pieces: [
        { id: `${FAIR_FEATURE_ID}:ground`, role: "ground", polygon: boundary, heightMeters: 0.02, color: "#d9cfba" }
      ],
      settings: { density: 0, heightMeters: 1, activity: "closed", culture: "timber", moatWidthMeters: 0 },
      editPolicy: "editable"
    };
    return { document: { ...doc, site: { ...site, domain }, environment }, placed: true };
  }
  return { document: doc, placed: false, ...(reason ? { reason } : {}) };
}

/** Land round the way out to each anchor of the growth plan beyond the town (P9e-2): a strip either side of it. */
export function vectorAnchorStrips(doc: VectorCityDocument, halfWidth: number): VectorPolygon[] {
  return (vectorGrowthPlan(doc)?.regions ?? [])
    .filter(r => r.kind === "anchorCluster")
    .flatMap(r => {
      const [a, b] = [r.points[0], r.points.at(-1)!],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 1) return [];
      const u: Point = [(b[0] - a[0]) / l, (b[1] - a[1]) / l],
        n: Point = [-u[1] * halfWidth, u[0] * halfWidth],
        // Past the anchor's gate by half a strip, as the region reaches round it.
        e: Point = [b[0] + u[0] * halfWidth, b[1] + u[1] * halfWidth];
      const outer: Point[] = [
        [a[0] + n[0], a[1] + n[1]],
        [e[0] + n[0], e[1] + n[1]],
        [e[0] - n[0], e[1] - n[1]],
        [a[0] - n[0], a[1] - n[1]]
      ];
      return [{ outer: polygonArea(outer) < 0 ? outer.reverse() : outer, holes: [] }];
    });
}
