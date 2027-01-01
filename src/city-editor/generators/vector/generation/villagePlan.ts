import { tidyRing } from "@/city-editor/generators/burgage/frame";
import {
  JP_HOMESTEAD_PROFILE,
  jpRoadTownProfile,
  VILLAGE_TOFT_PROFILE,
  type VillageToftProfile
} from "@/city-editor/generators/burgage/profiles";
import { planRoadsideBlocks } from "@/city-editor/generators/burgage/roadsideBlocks";
import {
  azimuthToVec,
  convexHull,
  nearestOnPolyline,
  pointInPolygon,
  polygonArea,
  polygonCentroid
} from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { joinVectorGenerationAnchors, rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion, regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import {
  type BurgagePlot,
  plotRegionOf,
  type RoadsideArm,
  type RoadsideVillagePlan,
  type VillageFabric
} from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorBlock, VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorPark } from "@/city-editor/types/vector/urban";
import { growthRandom } from "@/utils/urbanMorphology";
import { roadToFerryLanding } from "./ferries";
import { HEADMAN_FRONTAGE_METERS, homesteadBuildings } from "./homestead";
import { planMoatedVillage } from "./moatedVillage";
import type { PerimeterDistrictResult } from "./perimeterPlan/types";
import { MAIN_ROAD_MIN_WIDTH_METERS, ROAD_JUNCTION_METERS, villageArms } from "./villageArms";

/**
 * The village of `burgage-village` (docs/plan/ce-meshless-roadside-burgage-village.md V2): no round site is cut into
 * street blocks; the tofts are laid along the roads out of the centre (`planRoadsideBlocks`) and handed to the CE
 * perimeter plan's later steps as districts, one per roadside block with its lanes and the second-row block behind.
 */

/**
 * The buildings of a toft (plan §14.2): single storey, long side to the road (V-R15), a little back from it. A toft
 * of full width takes a longhouse, home and byre under one roof (Hangleton 12 × 6 m, Hound Tor up to 19 m), or a
 * cottage with a barn standing apart at right angles to it (Herefordshire). A split or second-row plot takes a
 * cottage of one or two rooms (Herefordshire 5 × 3.5 m, Hangleton under 9 m).
 */
const TOFT_MIN_FRONTAGE_METERS = 15;
const LONGHOUSE_SHARE = 0.65;
const LONGHOUSE_LENGTH_METERS: readonly [number, number] = [12, 19];
const LONGHOUSE_WIDTH_METERS: readonly [number, number] = [5, 6];
const COTTAGE_LENGTH_METERS: readonly [number, number] = [5, 9];
const COTTAGE_WIDTH_METERS: readonly [number, number] = [3.5, 5];
/** No source gives a barn's size: a game adjustment between the cottage and the longhouse. */
const BARN_LENGTH_METERS: readonly [number, number] = [6, 10];
const BARN_WIDTH_METERS: readonly [number, number] = [4, 5];
/** The yard between the house's line and the barn. */
const BARN_YARD_METERS: readonly [number, number] = [3, 6];
/** Back from the road, and the gap the buildings keep to the toft's sides (the passage to the yard is wider). */
const SETBACK_METERS: readonly [number, number] = [0.5, 2.5];
const SIDE_GAP_METERS = 0.8;
const PASSAGE_METERS = 3;

export interface VillageBuilding {
  polygon: Point[];
  outbuilding?: true;
}

export function villageFarmstead(plot: BurgagePlot, seed: string): VillageBuilding[] {
  const rng = makeRng(`${seed}:village-farmstead:${plot.id}`),
    [a, b] = plot.front,
    f = plot.frontageMeters,
    u: Point = [(b[0] - a[0]) / f, (b[1] - a[1]) / f],
    c = polygonCentroid(plot.ring);
  let v: Point = [-u[1], u[0]];
  if ((c[0] - a[0]) * v[0] + (c[1] - a[1]) * v[1] < 0) v = [-v[0], -v[1]];
  const at = (s: number, t: number): Point => [a[0] + u[0] * s + v[0] * t, a[1] + u[1] * s + v[1] * t],
    box = (s0: number, s1: number, t0: number, t1: number) => [at(s0, t0), at(s1, t0), at(s1, t1), at(s0, t1)],
    setback = rng.range(...SETBACK_METERS),
    left = rng() < 0.5;
  if (f < TOFT_MIN_FRONTAGE_METERS) {
    const length = Math.max(3, Math.min(f - 2 * SIDE_GAP_METERS, rng.range(...COTTAGE_LENGTH_METERS))),
      width = Math.min(rng.range(...COTTAGE_WIDTH_METERS), plot.depthMeters / 3),
      s0 = SIDE_GAP_METERS + rng() * Math.max(0, f - 2 * SIDE_GAP_METERS - length);
    return [{ polygon: box(s0, s0 + length, setback, setback + width) }];
  }
  if (rng() < LONGHOUSE_SHARE) {
    const length = Math.min(f - PASSAGE_METERS - SIDE_GAP_METERS, rng.range(...LONGHOUSE_LENGTH_METERS)),
      width = rng.range(...LONGHOUSE_WIDTH_METERS),
      // The passage to the yard on one side.
      s0 = left ? SIDE_GAP_METERS : f - SIDE_GAP_METERS - length;
    return [{ polygon: box(s0, s0 + length, setback, setback + width) }];
  }
  const length = rng.range(...COTTAGE_LENGTH_METERS),
    width = rng.range(...COTTAGE_WIDTH_METERS),
    barnWidth = rng.range(...BARN_WIDTH_METERS),
    s0 = left ? SIDE_GAP_METERS : f - SIDE_GAP_METERS - length,
    // The barn stands in the yard behind the cottage's line, on the other side, at right angles to it: the street
    // sees the house, not the barn's blank gable (the barn's doors open on the yard).
    b0 = left ? f - SIDE_GAP_METERS - barnWidth : SIDE_GAP_METERS,
    t0 = setback + width + rng.range(...BARN_YARD_METERS),
    barnLength = Math.max(4, Math.min(rng.range(...BARN_LENGTH_METERS), plot.depthMeters - t0 - 2));
  return [
    { polygon: box(s0, s0 + length, setback, setback + width) },
    { polygon: box(b0, b0 + barnWidth, t0, t0 + barnLength), outbuilding: true }
  ];
}

export interface VillagePerimeter {
  districts: PerimeterDistrictResult[];
  plan: RoadsideVillagePlan;
  /** The village's ground (its blocks and lanes' strips), the town land round which the fields lie. */
  land: VectorPolygon[];
  /** How far the tofts reach from the centre: the farthest corner of a laid block. */
  reach: number;
  /** The street green's lawns, drawn as a park's (plan V5); absent when the village has none. */
  green?: VectorPark;
  /** Lanes laid out of the centre for tofts the roads could not take (`layVillageLanes`), added to the document. */
  lanePaths: string[];
}

/** The roadside village for `required` dwellings as CE perimeter districts. */
export function planVillagePerimeter(
  doc: VectorCityDocument,
  required: number,
  options: {
    lotOccupancy: number;
    /** Tofts the village's workshops will take besides its houses (plan V5). */
    facilityPlots?: number;
    /** Ground the plan keeps off besides the document's own (the tanners' row). */
    protectedRegions?: VectorPolygon[];
    /** The village's plot pattern. */
    fabric?: VillageFabric;
    /** A hamlet (docs/plan/ce-meshless-burg-group-generation.md §5.2.5): one row of tofts along its roads, no second
     * row, back lane, lane of its own or green. */
    hamlet?: boolean;
  }
): VillagePerimeter {
  let arms: RoadsideArm[] = villageArms(doc);
  const obstacles: Point[][] = [
    ...featureReservations(doc).map(r => r.outer),
    ...Object.values(doc.regions)
      .filter(r => r.kind !== "district")
      .map(r => r.outer),
    ...Object.values(doc.placements).map(p => p.site.outer),
    ...allVectorWater(doc).map(w => w.outer),
    // The civic centre's lanes and any road the arms do not follow.
    ...Object.values(doc.paths)
      .filter(p => p.role === "road" && p.width.leftMeters + p.width.rightMeters < MAIN_ROAD_MIN_WIDTH_METERS)
      .map(p => pathSurface(p).outer),
    ...(options.protectedRegions ?? []).map(r => r.outer)
  ];
  const need =
    villageNeed(required, options.lotOccupancy, options.facilityPlots) +
    (plotRegionOf(options.fabric) === "japan" ? 1 : 0);
  const moated = options.fabric === "jp-moated-village" ? planMoatedVillage(doc, need) : undefined,
    // A moated village without room for its ring is laid along its roads.
    japan = plotRegionOf(options.fabric) === "japan",
    post = options.fabric === "jp-road-town",
    profile = post ? jpRoadTownProfile() : japan ? JP_HOMESTEAD_PROFILE : VILLAGE_TOFT_PROFILE,
    green = options.hamlet || japan ? undefined : villageGreen(doc.recipe.seed, arms),
    halfExtentMeters = doc.frame.extentMeters / 2 - FRAME_MARGIN_METERS,
    planOn = (on: readonly RoadsideArm[]) =>
      planRoadsideBlocks({
        ...(green ? { green } : {}),
        seed: doc.recipe.seed,
        arms: on,
        need,
        obstacles,
        halfExtentMeters,
        profile,
        ...(options.hamlet || post ? { singleRow: true } : {})
      });
  // A post town keeps to the one road that runs through it while that road holds it.
  const through = post ? throughRoad(arms) : arms;
  let plan = moated?.plan ?? planOn(through);
  if (moated) arms = moated.arms;
  else if (post && plan.shortfall) plan = planOn(arms);
  else arms = through;
  const lanes =
    !moated &&
    !options.hamlet &&
    (plan.shortfall || (japan && !post && planReach(plan, arms) > profile.armMeters.first))
      ? layVillageLanes(doc, arms, obstacles, plan, planOn, profile)
      : { arms: [], paths: [] };
  if (lanes.arms.length) {
    arms = [...arms, ...lanes.arms];
    plan = planOn(arms);
  }
  if (japan && !post && !moated && !options.hamlet) plan = withHeadman(plan, doc.site?.center ?? [0, 0]);
  const parcel = (ring: Point[], id: string): VectorBlock => {
    const outer = ring.map((p): Point => [Math.round(p[0] * 100) / 100 || 0, Math.round(p[1] * 100) / 100 || 0]);
    return { id, outer, holes: [], areaMeters2: regionArea({ outer, holes: [] }), frontage: [], reachable: true };
  };
  const districts: PerimeterDistrictResult[] = [];
  for (const block of plan.blocks.filter(b => b.tier === 1)) {
    const behind = plan.blocks.find(b => b.tier === 2 && b.id === block.id.replace(":t1:", ":t2:")),
      lanes = plan.lanes.filter(l => [":cross", ":back", ":front"].some(k => l.id === `${block.id}${k}`)),
      id = `village:${block.id}`;
    // The district takes the block, its lanes' strips and the block behind: a hull of their corners.
    const outline = villageOutline([
      ...block.ring,
      ...(behind?.ring ?? []),
      ...lanes.flatMap(l => {
        const [p, q] = [l.points[0], l.points.at(-1)!],
          len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1,
          n: Point = [((q[1] - p[1]) / len) * (l.widthMeters / 2), ((p[0] - q[0]) / len) * (l.widthMeters / 2)];
        return [p, q].flatMap((x): Point[] => [
          [x[0] + n[0], x[1] + n[1]],
          [x[0] - n[0], x[1] - n[1]]
        ]);
      })
    ]);
    const cells = [block, ...(behind ? [behind] : [])].map(b => ({
      cell: {
        id: b.id,
        districtId: id,
        ring: b.ring,
        lanes: [],
        attachments: [],
        mouths: [],
        plots: b.plots.map(p => ({ ring: p.ring, front: p.front, kind: p.kind }))
      },
      blocks: b.plots
        .map((p, i) => parcel(p.ring, `${b.id}:parcel:${i}`))
        .filter(x => simpleContour(x.outer, true) && x.areaMeters2 > 1e-6),
      // A toft's buildings share their house's draw, so an outbuilding stands where its house does.
      houses: b.plots.flatMap(p => {
        const buildings = post
            ? stripHouse(p, doc.recipe.seed)
            : japan
              ? homesteadBuildings(p, doc.recipe.seed, moated && MOATED_INSET_METERS)
              : villageFarmstead(p, doc.recipe.seed),
          draw = growthRandom(JSON.stringify(buildings[0].polygon));
        return buildings.map(x => ({
          cellId: b.id,
          districtId: id,
          polygon: x.polygon,
          draw,
          farmstead: p.id,
          ...(x.outbuilding ? { outbuilding: true as const } : {})
        }));
      })
    }));
    districts.push({
      district: {
        id,
        outline,
        boundaries: outline.map(() => ({ feature: false, barrier: false, setback: 0 })),
        streets: lanes.map(l => ({ points: l.points, widthMeters: l.widthMeters })),
        mouths: [],
        cells: cells.map(c => c.cell)
      },
      blocks: cells.flatMap(c => c.blocks),
      houses: cells.flatMap(c => c.houses)
    });
  }
  const centre = doc.site?.center ?? [0, 0];
  const lawns = plan.greens
    .map(ring => ring.map((p): [number, number] => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]))
    .filter(ring => simpleContour(ring, true));
  return {
    ...(lawns.length ? { green: { id: "village-green", lawns, paths: [], tufts: [], trees: [] } } : {}),
    districts,
    plan,
    land: [
      ...districts.map(d => ({ outer: d.district.outline, holes: [] })),
      ...(moated ? [{ outer: moated.within, holes: [] }] : []),
      // The blocks themselves as laid, widened a hair: the outlines are rounded to the centimetre and may shave a
      // plot's edge, and a plot rounded to the centimetre must stay within the town's land.
      ...plan.blocks.map(b => ({
        outer: grown(b.ring, LAND_MARGIN_METERS),
        holes: []
      })),
      // The street before each roadside block, out to the road's centre line: a workshop's door and its approach
      // stand there.
      ...plan.blocks
        .filter(b => b.tier === 1)
        .flatMap(b => {
          const road = arms.find(a => a.id === b.armId)?.points as Point[] | undefined;
          if (!road) return [];
          const [f0, f1] = b.front,
            r0 = nearestOnPolyline(f0, road).point,
            r1 = nearestOnPolyline(f1, road).point,
            outer = tidyRing([f0, f1, r1, r0]);
          return outer.length >= 3 && simpleContour(outer, true) ? [{ outer, holes: [] }] : [];
        })
    ],
    reach: Math.max(0, ...plan.blocks.flatMap(b => b.ring.map(p => Math.hypot(p[0] - centre[0], p[1] - centre[1])))),
    lanePaths: lanes.paths
  };
}

/** The two roads out of the centre that run on from one another most nearly straight; the one there is, where there is
 * but one. */
function throughRoad(arms: readonly RoadsideArm[]): RoadsideArm[] {
  if (arms.length <= 2) return [...arms];
  const heading = ({ points }: RoadsideArm): Point => {
    const from = points[0],
      to = points.find(p => Math.hypot(p[0] - from[0], p[1] - from[1]) > THROUGH_HEADING_METERS) ?? points.at(-1)!,
      l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    return [(to[0] - from[0]) / l, (to[1] - from[1]) / l];
  };
  let best: { pair: RoadsideArm[]; turn: number } | undefined;
  arms.forEach((a, i) => {
    for (const b of arms.slice(i + 1)) {
      const [u, v] = [heading(a), heading(b)],
        turn = u[0] * v[0] + u[1] * v[1];
      if (!best || turn < best.turn) best = { pair: [a, b], turn };
    }
  });
  return best!.pair;
}
const THROUGH_HEADING_METERS = 120;

/** The town house at the front of a post town's strip, and a storehouse in the yard behind some. */
const STRIP_HOUSE_DEPTH: readonly [number, number] = [8, 13];
const STRIP_STORE_SHARE = 0.35;
const STRIP_SIDE_GAP_METERS = 0.35;
function stripHouse(plot: BurgagePlot, seed: string): VillageBuilding[] {
  const rng = makeRng(`${seed}:post-town:${plot.id}`),
    [a, b] = plot.front,
    f = plot.frontageMeters,
    u: Point = [(b[0] - a[0]) / f, (b[1] - a[1]) / f],
    c = polygonCentroid(plot.ring);
  let v: Point = [-u[1], u[0]];
  if ((c[0] - a[0]) * v[0] + (c[1] - a[1]) * v[1] < 0) v = [-v[0], -v[1]];
  const at = (s: number, t: number): Point => [a[0] + u[0] * s + v[0] * t, a[1] + u[1] * s + v[1] * t],
    box = (s0: number, s1: number, t0: number, t1: number) => [at(s0, t0), at(s1, t0), at(s1, t1), at(s0, t1)],
    depth = rng.range(...STRIP_HOUSE_DEPTH),
    out: VillageBuilding[] = [{ polygon: box(STRIP_SIDE_GAP_METERS, f - STRIP_SIDE_GAP_METERS, 0.4, 0.4 + depth) }];
  if (rng() < STRIP_STORE_SHARE) {
    const t0 = depth + rng.range(5, 12);
    out.push({ polygon: box(0.8, 0.8 + Math.min(4.5, f - 1.6), t0, t0 + rng.range(4, 6)), outbuilding: true });
  }
  return out;
}

/** How far out along its road the farthest block of a plan ends. */
const planReach = (plan: RoadsideVillagePlan, arms: readonly RoadsideArm[]): number =>
  Math.max(
    0,
    ...plan.blocks.map(b => {
      const centre = arms.find(a => a.id === b.armId)!.points[0];
      return Math.max(...b.front.map(p => Math.hypot(p[0] - centre[0], p[1] - centre[1])));
    })
  );

const VILLAGE_LANE_PREFIX = "village-lane:";
/** A village lane's width: narrower than an approach road (5 m), and still a road the tofts are laid along. */
const VILLAGE_LANE_METERS = MAIN_ROAD_MIN_WIDTH_METERS;
/** A lane stops this far short of water, a reserved site or another road. */
const VILLAGE_LANE_CLEARANCE_METERS = 2;
/** Along a lane, the steps it is tried at, and the stretch out of the junction where the roads it leaves are not
 * counted as in its way. */
const VILLAGE_LANE_STEP_METERS = 2;
const VILLAGE_LANE_JUNCTION_METERS = 15;
/** A lane shorter than this takes no block of tofts. */
const VILLAGE_LANE_MIN_METERS = 60;
/** The main road's heading where a lane leaves it: from there to this far along it. */
const VILLAGE_LANE_HEADING_METERS = 60;
/** A lane leaves the main road no further than this from the centre. */
const VILLAGE_LANE_BRANCH_METERS = 150;

/**
 * Lanes of a village its roads cannot take (ce-meshless-fmg-20261204, the user's decision 2026-12-05): FMG's roads
 * are the roads between places, not a village's own. A village where FMG's road ends (one arm, about 1,500 people
 * at most, plan §5.6) takes a lane either way off its main road, square to it, as near the centre as the lane clears
 * the centre's reserved ground, and lays tofts along it as along a road, taken only once the roads can take no more.
 * Each lane runs no further than its last toft, short of water, reserved ground, other roads and the map's edge (as
 * `layVillageStreet`'s), so it reads as the village's own and not as a way through. A lane holding no toft is not
 * laid. The lanes are added to `doc`, joined to the main road, and returned as arms with their path ids.
 */
function layVillageLanes(
  doc: VectorCityDocument,
  arms: readonly RoadsideArm[],
  obstacles: readonly Point[][],
  before: RoadsideVillagePlan,
  planOn: (arms: readonly RoadsideArm[]) => RoadsideVillagePlan,
  profile: VillageToftProfile
): { arms: RoadsideArm[]; paths: string[] } {
  const none = { arms: [], paths: [] };
  if (!arms.length) return none;
  const length = (a: RoadsideArm) =>
      a.points.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - a.points[i][0], p[1] - a.points[i][1]), 0),
    main = arms.reduce((best, a) => (length(a) > length(best) ? a : best)).points as Point[],
    mainLength = length({ id: "", points: main });
  /** The point `s` along the main road from the centre. */
  const alongMain = (s: number): Point => {
    for (let i = 1, run = 0; i < main.length; i++) {
      const d = Math.hypot(main[i][0] - main[i - 1][0], main[i][1] - main[i - 1][1]);
      if (run + d >= s && d > 0) {
        const k = (s - run) / d;
        return [main[i - 1][0] + (main[i][0] - main[i - 1][0]) * k, main[i - 1][1] + (main[i][1] - main[i - 1][1]) * k];
      }
      run += d;
    }
    return main.at(-1)!;
  };
  const rings = obstacles.map(ring => ({ ring, box: ringBox(ring) })),
    roads = Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => ({ points: samplePath(p).map(x => x.point), half: Math.max(p.width.leftMeters, p.width.rightMeters) })),
    edge = doc.frame.extentMeters / 2 - FRAME_MARGIN_METERS - VILLAGE_STREET_EDGE_METERS,
    lane = VILLAGE_LANE_METERS / 2,
    keep = lane + VILLAGE_LANE_CLEARANCE_METERS;
  const clear = (p: Point, along: number) =>
    Math.abs(p[0]) <= edge &&
    Math.abs(p[1]) <= edge &&
    rings.every(
      ({ ring, box }) =>
        p[0] < box[0] - keep ||
        p[0] > box[2] + keep ||
        p[1] < box[1] - keep ||
        p[1] > box[3] + keep ||
        (!pointInPolygon(p, ring) && nearestOnPolyline(p, [...ring, ring[0]]).dist >= keep)
    ) &&
    (along < VILLAGE_LANE_JUNCTION_METERS || roads.every(r => nearestOnPolyline(p, r.points).dist >= keep + r.half));
  /** How far a lane runs clear from `from` along `v`. */
  const run = (from: Point, v: Point) => {
    let reach = 0;
    for (let d = VILLAGE_LANE_STEP_METERS; d <= profile.armMeters.max; d += VILLAGE_LANE_STEP_METERS) {
      if (!clear([from[0] + v[0] * d, from[1] + v[1] * d], d)) break;
      reach = d;
    }
    return reach;
  };
  const lanes: RoadsideArm[] = [],
    spacing = profile.laneSpacingMeters,
    branches = Math.min(spacing ? profile.armMeters.max : VILLAGE_LANE_BRANCH_METERS, mainLength);
  for (const side of [1, -1])
    for (let s = 0; s <= branches; s += VILLAGE_LANE_STEP_METERS) {
      const from = alongMain(s),
        ahead = alongMain(s + VILLAGE_LANE_HEADING_METERS),
        heading = Math.hypot(ahead[0] - from[0], ahead[1] - from[1]);
      if (heading < EPS_METERS) break;
      const v: Point = [(-side * (ahead[1] - from[1])) / heading, (side * (ahead[0] - from[0])) / heading],
        reach = run(from, v);
      if (reach < VILLAGE_LANE_MIN_METERS) continue;
      lanes.push({
        id: `arm:${VILLAGE_LANE_PREFIX}${lanes.length}`,
        points: [from, [from[0] + v[0] * reach, from[1] + v[1] * reach]],
        lane: true,
        from: s
      });
      // A cluster's lanes leave the road at intervals; another village has one either way.
      if (!spacing) break;
      s += spacing - VILLAGE_LANE_STEP_METERS;
    }
  if (!lanes.length) return none;
  const after = planOn([...arms, ...lanes]);
  if (!spacing && after.dwellings <= before.dwellings) return none;
  // Each lane runs to the far end of the last block laid on it.
  const laid: RoadsideArm[] = [],
    paths: string[] = [];
  for (const arm of lanes) {
    const [a, b] = arm.points,
      total = Math.hypot(b[0] - a[0], b[1] - a[1]),
      dir: Point = [(b[0] - a[0]) / total, (b[1] - a[1]) / total],
      reach = Math.min(
        total,
        Math.max(
          0,
          ...after.blocks
            .filter(block => block.armId === arm.id)
            .flatMap(block => block.ring.map(p => (p[0] - a[0]) * dir[0] + (p[1] - a[1]) * dir[1]))
        )
      );
    if (reach < VILLAGE_LANE_MIN_METERS) continue;
    const end: Point = [a[0] + dir[0] * reach, a[1] + dir[1] * reach];
    let id = arm.id.slice("arm:".length);
    while (doc.paths[id]) id += "x";
    doc.paths[id] = {
      id,
      role: "road",
      revision: 0,
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource([a, end], "polyline", false),
      width: { leftMeters: lane, rightMeters: lane, stations: [] }
    };
    const road = Object.values(doc.paths)
      .filter(
        p =>
          p.role === "road" &&
          !paths.includes(p.id) &&
          p.id !== id &&
          p.width.leftMeters + p.width.rightMeters >= MAIN_ROAD_MIN_WIDTH_METERS
      )
      .map(p => ({
        p,
        dist: nearestOnPolyline(
          a,
          samplePath(p).map(x => x.point)
        ).dist
      }))
      .reduce<{ p: VectorPath; dist: number } | undefined>(
        (best, x) => (!best || x.dist < best.dist ? x : best),
        undefined
      );
    joinVectorGenerationAnchors(doc, [
      ...(road && road.dist <= ROAD_JUNCTION_METERS ? [nearestRoadAnchor(road.p, a)] : []),
      { pathId: id, segmentId: "segment:0", t: 0 }
    ]);
    laid.push({ ...arm, points: [a, end] });
    paths.push(id);
  }
  return { arms: laid, paths };
}

const EPS_METERS = 1e-6;

const ringBox = (ring: readonly Point[]) => {
  const xs = ring.map(p => p[0]),
    ys = ring.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
};

/** Share of villages laid round a street green, on their longest road out of the centre: the plan has no rule for
 * which villages had one (§5.2), so the seed decides. */
const GREEN_SHARE = 0.5;
/** Street green (§2.4, Thorpe 1949): 20–45 m between the plot fronts, four to eight times as long. */
const GREEN_WIDTH_METERS: readonly [number, number] = [20, 45];
const GREEN_LENGTH_RATIO: readonly [number, number] = [4, 8];
/** A green ends this far short of its road's end, and no longer than the plan's first reach of a road (175 m). */
const GREEN_MAX_METERS = 175;

function villageGreen(seed: string, arms: readonly RoadsideArm[]) {
  const rng = makeRng(`${seed}:village-green`);
  if (!arms.length || rng() >= GREEN_SHARE) return undefined;
  const length = (a: RoadsideArm) =>
      a.points.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - a.points[i][0], p[1] - a.points[i][1]), 0),
    arm = arms.reduce((best, a) => (length(a) > length(best) ? a : best)),
    widthMeters = rng.range(...GREEN_WIDTH_METERS);
  return {
    armId: arm.id,
    widthMeters,
    lengthMeters: Math.min(GREEN_MAX_METERS, length(arm) - 20, widthMeters * rng.range(...GREEN_LENGTH_RATIO))
  };
}

/** A convex outline round `points` that keeps its shape at the fabric's centimetre: points on a line or a few
 * millimetres apart would round onto each other. */
function villageOutline(points: Point[]): Point[] {
  const hull = convexHull(points.map((p): Point => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]));
  return tidyRing(
    hull.filter((p, i) => {
      const q = hull[(i + hull.length - 1) % hull.length];
      return Math.hypot(p[0] - q[0], p[1] - q[1]) >= 0.05;
    })
  );
}

/**
 * The village with its leading man's homestead: two neighbouring plots near the centre joined into one, wider than any
 * other (docs/plan/ce-meshless-japanese-plot-patterns.md §5.1). The plan as it is where no two make one of that width.
 */
function withHeadman(plan: RoadsideVillagePlan, centre: Point): RoadsideVillagePlan {
  const away = (p: BurgagePlot) => {
      const c = polygonCentroid(p.ring);
      return Math.hypot(c[0] - centre[0], c[1] - centre[1]);
    },
    pairs = plan.blocks
      .filter(b => b.tier === 1)
      .flatMap(block => block.plots.slice(1).map((b, k) => ({ block, k, a: block.plots[k], b })))
      .filter(({ a, b }) => {
        const width = a.frontageMeters + b.frontageMeters;
        return width > HEADMAN_FRONTAGE_METERS && width <= HEADMAN_MAX_METERS;
      })
      .sort((x, y) => away(x.a) + away(x.b) - away(y.a) - away(y.b)),
    pair = pairs[0];
  if (!pair) return plan;
  const { block, k, a, b } = pair,
    // Both rings run the same way round: the outer corners of the two.
    ring = convexHull([...a.ring, ...b.ring]),
    joined: BurgagePlot = {
      ...a,
      ring: polygonArea(ring) * polygonArea(a.ring) < 0 ? ring.reverse() : ring,
      front: [a.front[0], b.front[1]],
      frontageMeters: a.frontageMeters + b.frontageMeters
    };
  return {
    ...plan,
    plots: plan.plots - 1,
    blocks: plan.blocks.map(x =>
      x === block ? { ...x, plots: [...x.plots.slice(0, k), joined, ...x.plots.slice(k + 2)] } : x
    )
  };
}
/** The widest homestead: a moated one of about 50 m a side at Wakatsuki, 51 x 41 m at Hashie-nakayashiki. */
const HEADMAN_MAX_METERS = 62;

/** Every toft houses one household (plan §14.2); a few more are laid for the lots a fit refuses. */
const VILLAGE_NEED_MARGIN = 1.05;
/** Plots a village lays: houses drawn at or above the occupancy stay unbuilt, so it lays that many more. */
export const villageNeed = (required: number, lotOccupancy: number, facilityPlots = 0): number =>
  Math.ceil((required * VILLAGE_NEED_MARGIN) / Math.min(1, Math.max(0.1, lotOccupancy))) + facilityPlots;
/** Plots laid for workshops: one each, two for a large hall or inn (plan §5.5). No row gives them more than half its
 * tofts, so half as many again are laid for the rows to hold them. */
export const villageFacilityPlots = (requests: readonly { id: string }[]): number =>
  requests.reduce((n, r) => n + (/:(guild|inn|hall)/.test(r.id) ? 2 : 1), 0) * VILLAGE_FACILITY_ROOM;
/** Within a moat a homestead has a hedge, not a ditch: its buildings keep this far off it. */
const MOATED_INSET_METERS = 1.2;
/** A settlement larger than this is a town, not a village (plan §14.3). */
export const VILLAGE_MAX_POPULATION = 2000;
/** The most people of each village pattern. A Japanese village of 1,000 is about 220 homesteads, more than any read of in
 * the sources: a hypothesis (docs/plan/ce-meshless-japanese-plot-patterns.md §3.2). */
export const villageMaxPopulation = (fabric: VillageFabric) =>
  plotRegionOf(fabric) === "japan" ? 1000 : VILLAGE_MAX_POPULATION;
/** A convex ring moved out by `d` on every side (mitred corners). */
function grown(ring: Point[], d: number): Point[] {
  const c = polygonCentroid(ring),
    n = ring.length,
    normal = (a: Point, b: Point): Point => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
        v: Point = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
      // Away from the centre, whichever way the ring winds.
      return v[0] * ((a[0] + b[0]) / 2 - c[0]) + v[1] * ((a[1] + b[1]) / 2 - c[1]) < 0 ? [-v[0], -v[1]] : v;
    };
  return ring.map((p, i) => {
    const n0 = normal(ring[(i + n - 1) % n], p),
      n1 = normal(p, ring[(i + 1) % n]),
      k = d / Math.max(0.2, 1 + n0[0] * n1[0] + n0[1] * n1[1]);
    return [p[0] + (n0[0] + n1[0]) * k, p[1] + (n0[1] + n1[1]) * k];
  });
}

/** The town's land reaches this far beyond the blocks laid. */
const LAND_MARGIN_METERS = 0.05;
/** Blocks keep this far inside the map's edge. */
const FRAME_MARGIN_METERS = 10;

/** Half the map a village of `dwellings` needs (plan §5.1): its roads' reach, the deepest blocks behind it, and the
 * fields' margin. An estimate on three approaches; the plan reports what the map cannot take. */
export function villageHalfExtentMeters(dwellings: number): number {
  return villageReachMeters(dwellings) + 150 + 60;
}

/** How far a village of `dwellings` is expected to reach along its roads, before its plan is laid. */
export function villageReachMeters(dwellings: number): number {
  return Math.min(750, 120 + dwellings * 1.6);
}

/** The village's core (its market trades, the tanners' "below the town") reaches this share of its tofts' reach; the
 * smiths and the other trades kept out of a town take the tofts beyond it, at the village's ends (plan V5). */
export const VILLAGE_CORE_SHARE = 0.6;
/** Tofts laid per toft a workshop takes: a row keeps half its tofts for houses (`placeFacilitiesOnPlots`). */
export const VILLAGE_FACILITY_ROOM = 1.5;

/** The village street's width: an approach road's (`DEFAULT_VECTOR_GENERATION.roadWidthMeters`). */
const VILLAGE_STREET_METERS = 5;
/** The street stops this far short of the map's edge, so it reads as the village's own and not a way out. */
const VILLAGE_STREET_EDGE_METERS = 100;
/** A street shorter than this holds no toft on either side. */
const VILLAGE_STREET_MIN_METERS = 20;

/**
 * A village FMG reaches only by sea (an island or a cove with no land route) has no road to lay its tofts along: it
 * takes a street of its own through its centre along the shore, as a fishing village's, each way out to `reach` and
 * short of the water and of the map's edge, so it is no route out.
 * A village with a road of FMG's keeps that road alone: one ending at the village stays a dead end. Returns false,
 * with the document unchanged, where the village has a road.
 */
export function layVillageStreet(doc: VectorCityDocument, reach: number): boolean {
  if (villageArms(doc).length) return false;
  const water = allVectorWater(doc),
    wet = (p: Point) => containsRegion(water, p),
    start: Point = doc.site?.center ?? [0, 0];
  if (wet(start)) return false;
  const azimuth = doc.site?.descriptor?.waterbody?.shoreAzimuthDeg,
    toWater = azimuth === undefined ? ([0, 1] as Point) : azimuthToVec(azimuth),
    half = doc.frame.extentMeters / 2 - FRAME_MARGIN_METERS,
    ids: string[] = [];
  for (const along of [
    [-toWater[1], toWater[0]],
    [toWater[1], -toWater[0]]
  ] as Point[]) {
    const room = Math.min(
        ...[0, 1].map(k => (Math.abs(along[k]) < 1e-9 ? Infinity : (Math.sign(along[k]) * half - start[k]) / along[k]))
      ),
      length = Math.min(reach, room - VILLAGE_STREET_EDGE_METERS),
      end: Point = [start[0] + along[0] * length, start[1] + along[1] * length],
      course = roadToFerryLanding([start, end], VILLAGE_STREET_METERS / 2, wet, start) ?? [start, end],
      run = course.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - course[i][0], p[1] - course[i][1]), 0);
    if (run < VILLAGE_STREET_MIN_METERS) continue;
    const id = `village-street:${ids.length}`;
    doc.paths[id] = {
      id,
      role: "road",
      revision: 0,
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource(course, "polyline", false),
      width: { leftMeters: VILLAGE_STREET_METERS / 2, rightMeters: VILLAGE_STREET_METERS / 2, stations: [] }
    };
    ids.push(id);
  }
  if (!ids.length) return false;
  rebuildRoadGraph(doc);
  if (ids.length === 2)
    joinVectorGenerationAnchors(
      doc,
      ids.map(pathId => ({ pathId, segmentId: "segment:0", t: 0 }))
    );
  return true;
}
