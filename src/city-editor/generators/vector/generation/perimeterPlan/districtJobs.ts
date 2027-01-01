import RBush from "rbush";
import type { BurgagePlanContext } from "@/city-editor/generators/burgage/perimeterCell";
import {
  burgageProfileFor,
  hasWarriorQuarter,
  isBurgageFabric,
  JAPANESE_TOWN_PROFILE,
  JP_CAPITAL_TOWN_PROFILE,
  JP_CASTLE_TOWN_PROFILE
} from "@/city-editor/generators/burgage/profiles";
import { tenantShare } from "@/city-editor/generators/burgage/tenements";
import { compactBlockScale, isCompactV2Fabric, isSubdividedFabric } from "@/city-editor/generators/compactBlocks";
import { withoutHolesNatural } from "@/city-editor/generators/compactV2";
import { nearestOnPolyline, pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { plannedRoads } from "@/city-editor/generators/vector/fabric/lines";
import { CASTLE_FEATURE_ID, CASTLE_SITE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { vectorDistrictId } from "@/city-editor/generators/vector/generation/districtId";
import { vectorHousingCulture } from "@/city-editor/generators/vector/generation/housingCulture";
import { vectorTownExtent } from "@/city-editor/generators/vector/generation/townExtent";
import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { sampledClosedRing } from "@/city-editor/generators/vector/geometry/routing";
import { samplePath, simplifyFreehand } from "@/city-editor/generators/vector/geometry/sampling";
import { townCircuits, townWallPaths } from "@/city-editor/generators/vector/townWalls";
import { isJapaneseTown } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/document";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorBlock, VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { getUrbanDwellings } from "@/utils/urbanDwellings";
import { boxOf } from "./boxes";
import { centimetreOutline, pinchedPieces, withoutHoles } from "./districtOutlines";
import { groundGrid } from "./ground";
import type { PerimeterDistrictJob, PerimeterPlanContext } from "./types";

/**
 * The harbour's quays, yards and cart paths as frontage: a quayside is a street in itself, so a district fronts it as
 * it fronts a main road and lays no street of its own beside it. The quays' own land ends on the space outlines; a cart
 * path's reservation is at least 4 m wide (`harborReservations`).
 */
function harborFrontages(doc: VectorCityDocument): PerimeterPlanContext["roads"] {
  const harbor = doc.environment?.harbor;
  if (!harbor) return [];
  return [
    ...harbor.spaces.map(s => ({ points: [...s.polygon.outer, s.polygon.outer[0]], frontage: 1 })),
    ...harbor.frontages.map(f => ({ points: [f.a, f.b], frontage: Math.max(4, f.widthMeters) })),
    ...harbor.accesses.map(a => ({ points: a.points, frontage: Math.max(4, a.widthMeters) }))
  ];
}

/** Two districts' edges at most this far apart, with nothing between them, are one boundary. */
const NEIGHBOUR_GAP_METERS = 1;
/** Edges this close to parallel (sine of the angle) can share a street. */
const NEIGHBOUR_SINE = Math.sin((10 * Math.PI) / 180);

/**
 * Edges of two districts that lie against each other, as the two sides of the 0.2 m slit `withoutHoles` cuts: each
 * would otherwise lay a street along its side, two lanes side by side. The district whose id sorts first keeps its
 * street, so the choice does not depend on the jobs' order; the other one fronts it. Mutates the jobs.
 */
function markNeighbourEdges(jobs: PerimeterDistrictJob[]) {
  const edges = new RBush<{
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    job: number;
    a: Point;
    b: Point;
  }>();
  edges.load(
    jobs.flatMap((job, j) =>
      job.outline.map((a, k) => {
        const b = job.outline[(k + 1) % job.outline.length];
        return { ...boxOf([a, b], NEIGHBOUR_GAP_METERS), job: j, a, b };
      })
    )
  );
  jobs.forEach((job, j) => {
    const neighbours: NonNullable<PerimeterDistrictJob["neighbours"]> = [];
    job.outline.forEach((a, k) => {
      const b = job.outline[(k + 1) % job.outline.length],
        length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 1) return;
      const direction: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length],
        near = edges.search(boxOf([a, b])).filter(e => {
          if (e.job === j) return false;
          const l = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
          return (
            l > 1e-6 &&
            Math.abs(direction[0] * (e.b[1] - e.a[1]) - direction[1] * (e.b[0] - e.a[0])) / l <= NEIGHBOUR_SINE
          );
        }),
        other = [0.1, 0.5, 0.9]
          .map(t => {
            const p: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
              hit = near
                .map(e => ({ job: e.job, dist: nearestOnPolyline(p, [e.a, e.b]).dist }))
                .sort((x, y) => x.dist - y.dist)[0];
            return hit && hit.dist <= NEIGHBOUR_GAP_METERS ? hit.job : -1;
          })
          .reduce((x, y) => (x === y ? x : -1));
      if (other >= 0) neighbours.push({ edge: k, keep: job.districtId < jobs[other].districtId });
    });
    if (neighbours.length) job.neighbours = neighbours;
  });
}

/**
 * Edges of districts along a facility already placed (the plan is laid again round the facilities): a facility's door
 * opens onto the street along its ground, so that street is never left out as a strip's back. Mutates the jobs.
 */
function markFacilitySides(doc: VectorCityDocument, jobs: PerimeterDistrictJob[]) {
  const rings = Object.values(doc.placements).flatMap(p =>
    p.building?.kind === "facility" ? p.building.reserved.map(r => [...r.outer, r.outer[0]]) : []
  );
  if (!rings.length) return;
  const index = new RBush<{ minX: number; minY: number; maxX: number; maxY: number; ring: Point[] }>();
  index.load(rings.map(ring => ({ ...boxOf(ring, NEIGHBOUR_GAP_METERS), ring })));
  for (const job of jobs) {
    const sides = job.outline.flatMap((a, k) => {
      const b = job.outline[(k + 1) % job.outline.length],
        mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      return index
        .search({ minX: mid[0], minY: mid[1], maxX: mid[0], maxY: mid[1] })
        .some(e => nearestOnPolyline(mid, e.ring).dist <= NEIGHBOUR_GAP_METERS)
        ? [k]
        : [];
    });
    if (sides.length) job.facilitySides = sides;
  }
}

/** A job for each simple outline the blocks give, with the ids assigned over all of them. */
function outlineJobs(blocks: readonly VectorBlock[]): PerimeterDistrictJob[] {
  const jobs: PerimeterDistrictJob[] = [],
    districtIds = new Set<string>();
  const claimId = (block: Pick<VectorBlock, "outer" | "holes" | "frontage">) => {
    // Blocks never coincide, but a collision must not merge two districts' random streams.
    let districtId = vectorDistrictId(block);
    for (let n = 2; districtIds.has(districtId); n++) districtId = `${vectorDistrictId(block)}:${n}`;
    districtIds.add(districtId);
    return districtId;
  };
  for (const sourceBlock of blocks) {
    const districtId = claimId(sourceBlock);
    // Every street block of the town is laid out, a main road at its edge or not: lanes run round every block, along
    // the river and the wall too, so each opens onto its neighbours (docs/plan/ce-outskirts-workshop-sizes.md §8.20).
    if (sourceBlock.holes.length) continue;
    const outline = centimetreOutline(sourceBlock.outer);
    if (outline) {
      jobs.push({ districtId, outline });
      continue;
    }
    // An outline that folds onto itself at any simplification (pinched to a neck narrower than the rounding, say,
    // beside reserved works) is laid out as the simple pieces the fold resolves into, the two sides of the neck,
    // instead of left empty (docs/analytics/ce-meshless-fmg-20261205.md).
    for (const piece of pinchedPieces(sourceBlock.outer)) {
      const pieceOutline = centimetreOutline(piece);
      if (pieceOutline)
        jobs.push({
          districtId: claimId({ outer: piece, holes: [], frontage: sourceBlock.frontage }),
          outline: pieceOutline
        });
    }
  }
  return jobs;
}

/**
 * The outer town wall as rings. A coastal town's wall runs from shore to shore and makes no circuit: closed across its
 * ends along the shore, it bounds the town all the same (as `generateVectorUrban` tells its core), so its street blocks
 * are intramural, not laid out as the open country's.
 */
function outerWallRings(doc: VectorCityDocument): Point[][] {
  const circuits = townCircuits(doc)
    .filter(c => !c.parentCircuitId)
    .map(c => sampledClosedRing(doc, c.pathId));
  if (circuits.length) return circuits;
  const shore = townWallPaths(doc).find(p => !pathIsClosed(p) && !p.id.includes("inner"));
  return shore ? [samplePath(shore).map(q => q.point)] : [];
}

/** Ground a household of townspeople takes, its share of an alley with it; a tenant's, his share of a long house and its
 * yard; and the ground a compound takes. */
const COMPOUND_LAND = {
  "jp-castle-town": { townPlot: 78, tenantPlot: 48 },
  // A town house with its share of the open ground within the block.
  "jp-capital-town": { townPlot: 200, compound: 2600, even: JP_CAPITAL_TOWN_PROFILE.mansionShare.even }
} as const;
/** The town's land that is plots, not streets; and the plots laid for each household and its workshops. */
const PLOT_LAND_SHARE = 0.8;
const PLOTS_PER_DWELLING = 1.25;
/** A stretch of a castle town's street, which goes to the lord's men or to townspeople by one draw. */
const CASTLE_DRAW_M2 = 2700;
/** Points a castle town's ground is sampled at, to find how much of it lies how far from the castle. */
const GROUND_SAMPLES = 1500;

/** The town's land without its castle's, in square metres. */
function groundM2(doc: VectorCityDocument): number {
  const castle = doc.regions[CASTLE_SITE_ID];
  return Math.max(
    1,
    doc.site!.domain.reduce((n, p) => n + regionArea(p), 0) -
      (castle ? regionArea({ outer: castle.outer, holes: castle.holes }) : 0)
  );
}

/** How far from the castle each of some evenly spread points of the town's ground lies, nearest first. */
function groundDistances(doc: VectorCityDocument, [x, y]: Point): number[] {
  const castle = doc.regions[CASTLE_SITE_ID],
    step = Math.sqrt(groundM2(doc) / GROUND_SAMPLES),
    within = (p: Point, { outer, holes }: VectorPolygon) =>
      pointInPolygon(p, outer) && !holes.some(h => pointInPolygon(p, h)),
    points = new Map<string, number>();
  for (const part of doc.site!.domain) {
    const box = boxOf(part.outer);
    for (let i = Math.ceil(box.minX / step); i * step <= box.maxX; i++)
      for (let j = Math.ceil(box.minY / step); j * step <= box.maxY; j++) {
        const p: Point = [i * step, j * step];
        if (within(p, part) && !(castle && within(p, { outer: castle.outer, holes: castle.holes })))
          points.set(`${i},${j}`, Math.hypot(p[0] - x, p[1] - y));
      }
  }
  return [...points.values()].sort((a, b) => a - b);
}

/**
 * How a castle town's land is shared (docs/plan/ce-meshless-japanese-town-composition.md): the lord's men hold the
 * share its period gives them, or what its townspeople leave. Before 1600 they live among the townspeople, more of them
 * near the castle; from then on in quarters round it.
 */
function warriorLand(
  doc: VectorCityDocument,
  population: number,
  castle: { at: Point; reachMeters: number } | undefined
): Pick<BurgagePlanContext, "compoundScale" | "quarterMeters"> {
  const period = doc.context.historicalPeriod,
    { townPlot, tenantPlot } = COMPOUND_LAND["jp-castle-town"],
    { warriorShare, compoundShare, quarterShare } = JP_CASTLE_TOWN_PROFILE,
    tenants = tenantShare(period),
    // The workshops stand on the street's plots, however many rent a home behind them.
    household = tenants * tenantPlot + (1 - tenants) * townPlot + (PLOTS_PER_DWELLING - 1) * townPlot,
    land = groundM2(doc) * PLOT_LAND_SHARE,
    room = 1 - (getUrbanDwellings(population) * household) / land,
    quarter = hasWarriorQuarter(period),
    wanted = Math.max(0, Math.min(room, quarter ? warriorShare.earlyModern : warriorShare.medieval)),
    // A small town's few stretches of street may all fall to the lord's men: theirs is held below what there is room for.
    spread = Math.sqrt((wanted * (1 - wanted)) / Math.max(1, land / CASTLE_DRAW_M2)),
    share = Math.max(0, Math.min(wanted, room - spread));
  if (!castle) return { compoundScale: share };
  const distances = groundDistances(doc, castle.at);
  if (!distances.length) return { compoundScale: share };
  if (quarter) {
    const { within, beyond } = quarterShare,
      held = Math.max(0, (share - beyond) / (within - beyond));
    return {
      quarterMeters: held > 0 ? distances[Math.min(distances.length - 1, Math.floor(held * distances.length))] : 0
    };
  }
  const { near, far } = compoundShare,
    mean =
      distances.reduce((n, d) => n + near + (far - near) * Math.min(1, d / castle.reachMeters), 0) / distances.length;
  return { compoundScale: share / mean };
}

/** Half a block of a capital, which goes to mansions or to town houses by one draw (`planCapitalTownCell`). */
const CAPITAL_DRAW_M2 = 7500;
/** Of ten small towns drawn with the share itself, several would have more mansions than they have room for: theirs is
 * held this many standard deviations below it. */
const CAPITAL_MARGIN = 1;

/** The same for a capital, whose few large draws may all fall to the mansions. */
function mansionScale(doc: VectorCityDocument, population: number): number {
  const { townPlot, compound, even } = COMPOUND_LAND["jp-capital-town"],
    ground = groundM2(doc),
    land = Math.max(1, ground * PLOT_LAND_SHARE),
    room = (land / townPlot - getUrbanDwellings(population) * PLOTS_PER_DWELLING) / (land / townPlot - land / compound),
    draws = Math.max(1, ground / CAPITAL_DRAW_M2);
  let share = even;
  while (share > 0 && share + CAPITAL_MARGIN * Math.sqrt((share * (1 - share)) / draws) > room) share -= 0.01;
  return Math.max(0, share / even);
}

/** The plot type from the housing culture, and the wall rings that tell intramural street blocks. */
function burgagePlanContext(
  doc: VectorCityDocument,
  { plotFabric: fabric, population }: Pick<VectorUrbanSettings, "plotFabric" | "population">
): BurgagePlanContext {
  if (isJapaneseTown(fabric)) {
    const capital = fabric === "jp-capital-town",
      castle = (capital || fabric === "jp-castle-town") && doc.environment?.features[CASTLE_FEATURE_ID],
      // A capital without a castle has its great houses in the middle.
      at = castle ? polygonCentroid(castle.boundary.outer) : capital ? doc.site!.center : undefined,
      from = at && {
        at,
        reachMeters: Math.max(
          1,
          ...doc.site!.domain.flatMap(p => p.outer.map(q => Math.hypot(q[0] - at[0], q[1] - at[1])))
        )
      };
    return {
      profile: JAPANESE_TOWN_PROFILE[fabric],
      wallRings: outerWallRings(doc),
      tenants: tenantShare(doc.context.historicalPeriod),
      ...(fabric === "jp-castle-town"
        ? warriorLand(doc, population, from)
        : capital
          ? { compoundScale: mansionScale(doc, population) }
          : {}),
      ...(from ? { castle: from } : {})
    };
  }
  const culture = vectorHousingCulture(doc);
  return {
    ...(fabric === "burgage-dense" ? { dense: true } : {}),
    profile: burgageProfileFor(culture),
    wallRings: outerWallRings(doc),
    ...(culture === "stone-upland" ? { shallow: true } : {})
  };
}

/** District jobs in block order and their shared context. District ids are assigned over every block, so the
 * ids never depend on how the jobs are split. */
export function perimeterJobs(
  doc: VectorCityDocument,
  blocks: VectorBlock[],
  settings: VectorUrbanSettings,
  /** Roads the user made of the plan's own lines (`plannedRoads`). */
  own: ReadonlySet<string> = new Set()
): { context: PerimeterPlanContext; jobs: PerimeterDistrictJob[] } {
  const primary = plannedRoads(doc, own);
  // CE orients districts along nearby wall segments; a 0.5 m simplification keeps that lookup small.
  const walls = Object.values(doc.paths)
    .filter(p => p.role === "wall")
    .flatMap(p => {
      const points = simplifyFreehand(
        samplePath(p).map(s => s.point),
        0.5
      );
      return points.slice(1).map((b, i): [Point, Point] => [points[i], b]);
    });
  const compactV2 = isCompactV2Fabric(settings.plotFabric);
  const subdivided = isSubdividedFabric(settings.plotFabric);
  const jobs = outlineJobs(blocks.flatMap(compactV2 || subdivided ? withoutHolesNatural : withoutHoles));
  markNeighbourEdges(jobs);
  markFacilitySides(doc, jobs);
  const roads = [
    ...primary.map(path => ({
      points: samplePath(path).map(p => p.point),
      frontage: path.width.leftMeters + path.width.rightMeters
    })),
    ...harborFrontages(doc)
  ];
  const hub = doc.site!.center;
  const blockReach =
    compactV2 || subdivided
      ? Math.max(100, ...blocks.flatMap(b => b.outer.map(p => Math.hypot(p[0] - hub[0], p[1] - hub[1]))))
      : 0;
  return {
    context: {
      roads,
      frontageReach: Math.max(0, ...roads.map(r => r.frontage + 0.1)) + 1e-6,
      seed: doc.recipe.seed,
      laneWidthMeters: settings.laneWidthMeters,
      walls,
      hub,
      extentMeters: vectorTownExtent(doc),
      ...(doc.generation?.settings.layout === "classic"
        ? { classic: true }
        : isBurgageFabric(settings.plotFabric)
          ? {
              burgage: burgagePlanContext(doc, settings),
              ...(isJapaneseTown(settings.plotFabric) ? { wholeBlocks: true } : {})
            }
          : {
              ...(compactBlockScale(settings) !== 1 ? { blockScale: compactBlockScale(settings) } : {}),
              ...(compactV2 ? { compactV2: { reach: blockReach } } : {}),
              ...(subdivided ? { subdivided: { reach: blockReach } } : {})
            }),
      ...(doc.environment?.relief ? { ground: groundGrid(doc, blocks) } : {})
    },
    jobs
  };
}
