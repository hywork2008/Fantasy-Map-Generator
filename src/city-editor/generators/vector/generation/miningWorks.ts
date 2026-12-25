import type { BVFacilityRequest } from "@/city-editor/generators/allocateBVFacilities";
import { facilityUseOf } from "@/city-editor/generators/facilityUses";
import { isSimplePolygon, pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { MINING_WORK_KINDS, type MiningWorkKind } from "@/city-editor/generators/miningTownProgramme";
import { makeRng } from "@/city-editor/generators/prng";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { regionBoolean, regionsExceed, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { facilityLand } from "./facilityLand";
import { MAP_MARGIN_METERS, PLOT_DEPTH, PLOT_WIDTH, YARD_MARGIN_METERS } from "./miningGround";
import { vectorApproachBands } from "./suburbs";
import { waterDistance } from "./urbanPacking";
import { vectorWindFacing } from "./windmillSiting";

const WORK_KIND = /:mine:([a-z]+):/;
const workKind = (r: Pick<BVFacilityRequest, "id">) => WORK_KIND.exec(r.id)?.[1] as MiningWorkKind | undefined;
/** Whether a request is one of a mining town's works, laid on ground of their own beyond the town. */
export const isMiningWorks = (r: Pick<BVFacilityRequest, "id">) => workKind(r) !== undefined;

const LANE_METERS = 3;
/** A lane leaves the road this far out of the town at the nearest, and the next one a double row of plots on. */
const FIRST_LANE_METERS = 24;
const LANE_SPACING_METERS = 2 * PLOT_DEPTH + LANE_METERS + 3;
/** Where no lane fits, the next start tried this far on. */
const STEP_METERS = 10;
/** The first plots stand this far back from the road's edge, behind the houses that front it. */
const ROAD_VERGE_METERS = 6;
/** Plots along one side of a lane at most. */
const PLOTS_PER_SIDE = 7;
/** Greatest fall of the ground across a yard. */
const MAX_YARD_FALL_METERS = 5;
/** Smelting houses look for water within this distance; beyond it they stand downwind of the town. */
const WATERSIDE_METERS = 150;
interface Lane {
  path: VectorPath;
  anchor: CurveAnchor;
  start: Point;
  out: Point;
  used: number;
}
interface Plot {
  lane: Lane;
  /** Distance of the plot's gate along its lane. */
  along: number;
  centre: Point;
  /** From the yard to the lane. */
  outward: Point;
  water: number;
}

const add = (p: Point, u: Point, k: number): Point => [p[0] + u[0] * k, p[1] + u[1] * k];
const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** A rectangle by its centre, half its size along `u` and half its size along `v`. */
const rectangle = (c: Point, u: Point, hu: number, v: Point, hv: number): VectorPolygon => ({
  outer: [
    add(add(c, u, -hu), v, -hv),
    add(add(c, u, hu), v, -hv),
    add(add(c, u, hu), v, hv),
    add(add(c, u, -hu), v, hv)
  ],
  holes: []
});

/**
 * Lays a mining town's shafts, dressing floors, smelting houses and charcoal barns on ground of their own beyond the
 * town (docs/plan/ce-meshless-mining-town.md §3). Lanes leave the roads out of the town square to them, a row of plots
 * on either side; the smelting houses take the plots nearest water, or those downwind, the charcoal barns the plots by
 * them, the shafts a line across the ground as a vein runs, the dressing floors the plots by the shafts. Laid before
 * the street plan, as the kiln works are, so the streets keep off them. Works the ground cannot hold are taken to lie
 * beyond the map's edge (`offMap`), never on the town's lots.
 */
export function reserveMiningWorks(
  doc: VectorCityDocument,
  requests: readonly BVFacilityRequest[],
  /** Ground set aside before: features, reservations and the works laid already. */
  setAside: readonly VectorPolygon[],
  joinAnchors: (anchors: CurveAnchor[]) => void,
  /** Inside the town wall; by default inside the town's own outline. */
  insideTown?: (p: Point) => boolean
): { placed: string[]; sites: VectorPolygon[]; lanes: string[]; offMap: { id: string; reason: "offMap" }[] } {
  const pending = requests.filter(isMiningWorks),
    out = { placed: [] as string[], sites: [] as VectorPolygon[], lanes: [] as string[] },
    finish = () => ({
      ...out,
      offMap: pending
        .filter(r => !out.placed.includes(`urban:${r.id}`))
        .map(r => ({ id: r.id, reason: "offMap" as const }))
    });
  if (!pending.length || !doc.site) return finish();
  const { bands, ring } = vectorApproachBands(doc, { openWall: true });
  if (!bands.length || !ring) return finish();
  const plots = freePlots(doc, bands, ring, setAside, insideTown),
    chosen = assignPlots(doc, plots, pending);

  // Each lane runs to its farthest yard's gate, and joins the road first: the yards then open onto it.
  const lanePaths = new Map<Lane, VectorPath>();
  for (const { plot } of chosen) plot.lane.used = Math.max(plot.lane.used, plot.along + LANE_METERS);
  for (const lane of new Set(chosen.map(c => c.plot.lane))) {
    let id = `mine-lane:${lanePaths.size}`;
    while (doc.paths[id]) id += "x";
    const path: VectorPath = {
      id,
      revision: 0,
      role: "road",
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource([lane.start, add(lane.start, lane.out, lane.used)], "polyline", false),
      width: { leftMeters: LANE_METERS / 2, rightMeters: LANE_METERS / 2, stations: [] }
    };
    doc.paths[id] = path;
    joinAnchors([lane.anchor, { pathId: id, segmentId: "segment:0", t: 0 }]);
    lanePaths.set(lane, doc.paths[id]);
  }
  for (const { plot, request } of chosen) placeWorks(doc, request, plot, lanePaths.get(plot.lane)!);

  // Their ground joins the town's land, as the kiln works' does; a yard whose ground will not join it is given up.
  const simple = (regions: VectorPolygon[]) =>
    regions.every(
      p =>
        simpleContour(p.outer, true) &&
        isSimplePolygon(p.outer, 1e-12) &&
        p.holes.every(h => simpleContour(h, true) && isSimplePolygon(h, 1e-12))
    );
  let grown = doc.site.domain;
  for (const { request } of chosen) {
    const id = `urban:${request.id}`,
      reserved = doc.placements[id].building!.reserved,
      next = regionBoolean([...grown, ...reserved], [], "union");
    if (simple(next) && !regionsExceed(reserved, next, 1e-5)) {
      grown = next;
      out.placed.push(id);
      out.sites.push(doc.placements[id].site);
    } else delete doc.placements[id];
  }
  // In place: the urban pass keeps the same array as its recorded domain.
  doc.site.domain.splice(0, doc.site.domain.length, ...grown);
  out.lanes = [...lanePaths.values()].map(p => p.id);
  return finish();
}

/** The free plots on either side of the lanes the roads out of the town have room for. */
function freePlots(
  doc: VectorCityDocument,
  bands: ReturnType<typeof vectorApproachBands>["bands"],
  ring: Point[],
  setAside: readonly VectorPolygon[],
  insideTown?: (p: Point) => boolean
): Plot[] {
  const { occupied, protectedLand } = facilityLand(doc),
    inside = (p: Point) => pointInPolygon(p, ring) || !!insideTown?.(p),
    half = Math.min(doc.frame.extentMeters, doc.frame.mapExtentMeters ?? Infinity) / 2 - MAP_MARGIN_METERS,
    terrain = vectorTerrain(doc),
    roads = Object.values(doc.paths).filter(p => p.role === "road"),
    walls = Object.values(doc.paths).filter(p => p.role === "wall" || p.role === "river"),
    // Ground no lane crosses; a yard keeps off the town's land and every road too.
    fixed = [
      ...occupied.all().map(o => o.polygon),
      ...protectedLand.all().map(o => o.polygon),
      ...setAside,
      ...allVectorWater(doc),
      ...walls.map(p => pathSurface(p))
    ],
    roadLand = new Map(roads.map(p => [p.id, pathSurface(p) as VectorPolygon])),
    town = structuredClone(doc.site!.domain),
    laid: VectorPolygon[] = [];
  const onMap = (r: VectorPolygon) => r.outer.every(p => Math.abs(p[0]) <= half && Math.abs(p[1]) <= half),
    clear = (r: VectorPolygon, others: VectorPolygon[]) =>
      onMap(r) && !r.outer.some(inside) && !regionsOverlap([r], others, 1e-5),
    level = (r: VectorPolygon) => {
      if (!terrain.hasRelief) return true;
      const heights = [...r.outer, polygonCentroid(r.outer)].map(p => terrain.heightAt(p));
      return Math.max(...heights) - Math.min(...heights) <= MAX_YARD_FALL_METERS;
    };
  const plots: Plot[] = [];
  for (const band of bands) {
    const path = doc.paths[band.groupId],
      line = band.points;
    if (!path) continue;
    const road = Math.max(path.width.leftMeters, path.width.rightMeters),
      otherRoads = [...roadLand].filter(([id]) => id !== path.id).map(([, land]) => land),
      along = [0];
    for (let i = 1; i < line.length; i++) along.push(along[i - 1] + dist(line[i], line[i - 1]));
    for (let s = band.clearance + FIRST_LANE_METERS; s < along.at(-1)!; ) {
      const i = Math.max(
          1,
          along.findIndex(a => a >= s)
        ),
        a = line[Math.max(0, i - 3)],
        b = line[Math.min(line.length - 1, i + 2)],
        length = dist(a, b) || 1,
        u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      let any = false;
      for (const side of [1, -1] as const) {
        const n: Point = [-u[1] * side, u[0] * side],
          anchor = nearestRoadAnchor(path, line[i]),
          start = evaluateAnchor(path, anchor),
          lane: Lane = { path, anchor, start, out: n, used: 0 },
          fresh: VectorPolygon[] = [];
        for (let k = 0; k < PLOTS_PER_SIDE; k++) {
          const from = road + ROAD_VERGE_METERS + k * PLOT_WIDTH,
            // The lane as far as this pair of yards needs it, from the road's edge.
            reach = from + PLOT_WIDTH / 2 + LANE_METERS + 1,
            // A lane may cross the roadside strip as a street does, never another road, water or a reserved ground.
            run = rectangle(add(start, n, (road + 1 + reach) / 2), n, (reach - road - 1) / 2, u, LANE_METERS / 2 + 0.3);
          if (!clear(run, [...fixed, ...laid, ...otherRoads])) break;
          for (const across of [1, -1] as const) {
            const centre = add(
                add(start, n, from + PLOT_WIDTH / 2),
                u,
                across * (LANE_METERS / 2 + 0.2 + PLOT_DEPTH / 2)
              ),
              plot = rectangle(centre, n, PLOT_WIDTH / 2 - 0.05, u, PLOT_DEPTH / 2 - 0.05);
            if (!clear(plot, [...fixed, ...laid, ...fresh, ...town, ...roadLand.values()]) || !level(plot)) continue;
            fresh.push(plot);
            plots.push({
              lane,
              along: from + PLOT_WIDTH / 2,
              centre,
              outward: [-u[0] * across, -u[1] * across],
              water: waterDistance(doc, [plot])
            });
          }
          // Kept even where no yard fits yet: a yard farther out needs this stretch.
          fresh.push(run);
        }
        if (fresh.length) {
          laid.push(...fresh);
          any = true;
        }
      }
      s += any ? LANE_SPACING_METERS : STEP_METERS;
    }
  }
  return plots;
}
/** Which works stands on which plot. Where the plots are fewer than the works, each kind gives way in proportion. */
function assignPlots(
  doc: VectorCityDocument,
  plots: Plot[],
  requests: readonly BVFacilityRequest[]
): { plot: Plot; request: BVFacilityRequest }[] {
  const free = [...plots],
    centre = doc.site!.center,
    share = Math.min(1, plots.length / requests.length),
    wanted = new Map(
      MINING_WORK_KINDS.map(kind => {
        const all = requests.filter(r => workKind(r) === kind);
        return [kind, share < 1 ? all.slice(0, Math.max(1, Math.floor(all.length * share))) : all];
      })
    ),
    chosen: { plot: Plot; request: BVFacilityRequest }[] = [],
    centresOf = (kind: MiningWorkKind) => chosen.filter(c => workKind(c.request) === kind).map(c => c.plot.centre),
    near = (p: Point, to: Point[]) => (to.length ? Math.min(...to.map(q => dist(p, q))) : dist(p, centre));
  const take = (kind: MiningWorkKind, score: (p: Plot) => number) => {
    for (const request of wanted.get(kind) ?? []) {
      if (!free.length) return;
      let best = 0;
      for (let i = 1; i < free.length; i++) if (score(free[i]) < score(free[best])) best = i;
      chosen.push({ plot: free.splice(best, 1)[0], request });
    }
  };
  // The mills face into the wind: smoke is carried the other way.
  const facing = vectorWindFacing(doc),
    leeward: Point = [-Math.cos(facing), -Math.sin(facing)];
  take("smelting", p => {
    const d = dist(p.centre, centre) || 1;
    return (
      0.15 * d +
      (p.water <= WATERSIDE_METERS
        ? p.water
        : WATERSIDE_METERS +
          80 * (1 - ((p.centre[0] - centre[0]) * leeward[0] + (p.centre[1] - centre[1]) * leeward[1]) / d))
    );
  });
  take("charcoal", p => near(p.centre, centresOf("smelting")));
  // The vein: a line through the ground that is left, in a direction drawn on the town's seed.
  const strike = makeRng(`${doc.recipe.seed}:mine-vein`).range(0, Math.PI),
    across: Point = [-Math.sin(strike), Math.cos(strike)],
    middle: Point = free.length
      ? [
          free.reduce((n, p) => n + p.centre[0], 0) / free.length,
          free.reduce((n, p) => n + p.centre[1], 0) / free.length
        ]
      : centre;
  take(
    "shaft",
    p =>
      Math.abs((p.centre[0] - middle[0]) * across[0] + (p.centre[1] - middle[1]) * across[1]) +
      0.1 * dist(p.centre, middle)
  );
  take("dressing", p => near(p.centre, centresOf("shaft")));
  return chosen;
}

function placeWorks(doc: VectorCityDocument, request: BVFacilityRequest, plot: Plot, lane: VectorPath) {
  const asset = request.asset,
    entrance = asset.entrances[0],
    footprint = asset.footprint[0].outer,
    o = entrance.outward,
    // The yard's gate stands on the plot's lane side, whatever the yard's depth.
    gate = Math.max(...footprint.map(p => p[0] * o[0] + p[1] * o[1])),
    position = add(plot.centre, plot.outward, PLOT_DEPTH / 2 - YARD_MARGIN_METERS - gate),
    angle = Math.atan2(plot.outward[1], plot.outward[0]) - Math.atan2(o[1], o[0]),
    c = Math.cos(angle),
    s = Math.sin(angle),
    transform = (p: Point): Point => [p[0] * c - p[1] * s + position[0], p[0] * s + p[1] * c + position[1]],
    along: Point = [-plot.outward[1], plot.outward[0]],
    [width, depth] = asset.referenceSizeMeters,
    site = rectangle(
      position,
      along,
      width / 2 + YARD_MARGIN_METERS - 0.05,
      plot.outward,
      depth / 2 + YARD_MARGIN_METERS - 0.05
    ),
    // Just inside the gate, as a plot's door is.
    door = add(transform(entrance.point), plot.outward, -0.3),
    anchor = nearestRoadAnchor(lane, door),
    end = evaluateAnchor(lane, anchor),
    reach = dist(end, door),
    id = `urban:${request.id}`;
  doc.placements[id] = {
    id,
    modelId: asset.bvModel!.id,
    position,
    facingDegrees: ((((angle * 180) / Math.PI) % 360) + 360) % 360,
    origin: "automatic",
    editPolicy: "editable",
    site,
    accesses: [anchor],
    building: {
      kind: "facility",
      label: asset.name,
      districtId: "mining-works",
      provenance: "bv",
      dimensionSource: asset.dimensionSource ?? "Provisional dimensions",
      heightMeters: asset.bvModel!.heightMeters,
      footprint: asset.footprint.map(p => ({ outer: p.outer.map(transform), holes: [] })),
      reserved: [site],
      entrances: [
        {
          id: entrance.id,
          point: door,
          outward: [(end[0] - door[0]) / reach, (end[1] - door[1]) / reach],
          widthMeters: entrance.widthMeters,
          connector: [door, end],
          accessIndex: 0
        }
      ],
      dwellings: 0,
      floorFootprintMeters2: 0,
      storeys: 0,
      residentialShare: 0,
      pool: facilityUseOf(request)
    }
  };
}
