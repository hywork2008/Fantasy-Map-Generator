import { polygonCentroid } from "@/city-editor/generators/geom";
import { joinVectorGenerationAnchors, rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { distance, nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import {
  containsRegion,
  regionArea,
  regionBoolean,
  regionsOverlap,
  type VectorPolygon
} from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorBlock } from "@/city-editor/types/vector/generation";
import { CASTLE_SITE_ID } from "./castleIds";
import { seedVectorCivicCentre, vectorBurial } from "./civic";
import {
  CAPITAL_TOWN_GRID,
  CASTLE_TOWN_ACROSS_COST,
  CASTLE_TOWN_GRID,
  ENCLOSED_TOWN_GRID,
  gridTownCells,
  planGridTown,
  TEMPLE_TOWN_GRID
} from "./gridTown";
import { raiseHeadTemple } from "./headTemple";
import { siteDisk } from "./input";
import { joinedLand } from "./joinedLand";
import { CastleBlockedError } from "./skeletonSteps/run";
import { hasSogamae } from "./sogamae";
import { vectorGroundSlope } from "./steepLand";
import { planTownPatches, type TownPatchInput, type TownPatchPlan } from "./townPatches";
import { placeTownCivicCentre } from "./townSites";

/** A street between two of the town's blocks: narrower than a main road (`villageArms`' 4 m and up). */
const PATCH_STREET_METERS = 3.6;
/** Share of the town's land that is its core: shops and workshops of the town stand on it, those of the outskirts (smiths,
 * chandlers, glaziers) beyond it. A round town's core is 0.65 of its radius across, 0.42 of its land. */
const CORE_SHARE = 0.78;
/** Land the town takes against the round site's, by its plots: a burgage town's blocks of whole plots held its people on
 * less, a dense one's, its edge thinned, on a little more. */
const PLOT_LAND_SHARE: Record<string, number> = { burgage: 0.85, "burgage-dense": 1.06 };
const STREET_PREFIX = "auto-street:";
const EPS_METERS = 1e-6;

/** The round site the main roads of a town laid out in uneven blocks are routed on; its civic centre from an earlier
 * run goes, as it is laid on the blocks of this one. Mutates the document. */
export function resetTownPlan(doc: VectorCityDocument): void {
  const plan = doc.context.townPlan;
  if (!plan || !doc.site) return;
  for (const id of Object.keys(doc.environment?.features ?? {}))
    if (id.startsWith("feature:civic-")) delete doc.environment!.features[id];
  for (const id of Object.keys(doc.placements)) if (id.startsWith("civic:")) delete doc.placements[id];
  if (doc.environment?.landscape)
    doc.environment.landscape.cemeteries = doc.environment.landscape.cemeteries.filter(c => c.id !== "civic:cemetery");
  delete doc.site.edge;
  delete plan.core;
  doc.site.domain = [siteDisk(doc.site.center, plan.radiusMeters)];
}

/** The civic centre of a town whose plan is not laid out in blocks after all (a wall picked in the panel). */
export function seedPlannedCivicCentre(doc: VectorCityDocument): void {
  const plan = doc.context.townPlan;
  if (!plan) return;
  const burial = townBurial(doc);
  delete doc.context.townPlan;
  if (plan.civic.plaza || plan.civic.temple || plan.civic.burial !== "none")
    seedVectorCivicCentre(doc, plan.civic, burial);
}

const townBurial = (doc: VectorCityDocument) =>
  vectorBurial(
    doc.context.requestedSettings?.burialProfile ?? doc.site?.descriptor?.burialProfile,
    doc.context.historicalPeriod
  ).profile;

/** Whether a road is one the skeleton laid (`layMainRoads`) on the centre's own bank; one beyond the river still takes
 * an approach to its bridge. */
function inTownWay(road: VectorPath, water: VectorPolygon[], centre: Point): boolean {
  if (!road.id.startsWith("auto-road:")) return false;
  const line = samplePath(road).map(s => s.point),
    [a, b] = [line[0], line.at(-1)!],
    mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    n = Math.max(1, Math.ceil(distance(mid, centre) / 2));
  for (let i = 0; i <= n; i++)
    if (containsRegion(water, [mid[0] + ((centre[0] - mid[0]) * i) / n, mid[1] + ((centre[1] - mid[1]) * i) / n]))
      return false;
  return true;
}

/** The roads a town on a grid keeps: the straight ways the skeleton laid from the approaches to the centre would cut its
 * blocks aslant, and its streets take their place. */
export function gridTownRoads(doc: VectorCityDocument): VectorPath[] {
  const water = allVectorWater(doc);
  return Object.values(doc.paths).filter(p => p.role === "road" && !inTownWay(p, water, doc.site!.center));
}

/** Takes roads out, and what the road graph holds of them. */
function dropRoads(doc: VectorCityDocument, roads: readonly VectorPath[]): void {
  if (!roads.length) return;
  const dropped = new Set(roads.map(r => r.id));
  const { nodes, edges } = doc.connections;
  for (const id of dropped) delete doc.paths[id];
  for (const [id, edge] of Object.entries(edges)) if (dropped.has(edge.pathId)) delete edges[id];
  for (const [id, node] of Object.entries(nodes)) {
    node.anchors = node.anchors.filter(a => !dropped.has(a.pathId));
    if (!node.anchors.length) delete nodes[id];
  }
  rebuildRoadGraph(doc);
}

/** Land a capital takes besides: in one of a few blocks, a mansion or two more than usual would crowd out its people. */
const CAPITAL_SPARE_LAND_M2 = 15000;
/** Land a castle town within a bank and moat takes, of an open one's. */
const RINGED_LAND = 1.2;
/** A block a hair wider: blocks set off from their neighbours meet along part of a side, where rounding would leave
 * slivers between them. */
const WIDENED_METERS = 0.02;
function widened(block: VectorPolygon): VectorPolygon {
  const c = polygonCentroid(block.outer);
  return {
    outer: block.outer.map(([x, y]): Point => {
      const l = Math.hypot(x - c[0], y - c[1]);
      return [x + ((x - c[0]) / l) * WIDENED_METERS, y + ((y - c[1]) / l) * WIDENED_METERS];
    }),
    holes: block.holes
  };
}

/**
 * The town laid out along its main roads (docs/plan/ce-meshless-unwalled-irregular-town.md §5): its land in whole
 * uneven blocks, the streets between them, and the square, church and churchyard in blocks of their own. The roads
 * are already laid, and a castle already has its ground. Mutates the document; returns the land beside the main roads
 * just beyond the town.
 */
export function layIrregularTown(
  doc: VectorCityDocument,
  /** Ground besides the castle's own that no street crosses (its hill). */
  keepOut: VectorPolygon[],
  /** The water its port's quays are built on; none for a town without one. */
  quaySide: VectorPolygon[],
  blocksOf: (doc: VectorCityDocument) => VectorBlock[]
): VectorPolygon[] {
  const site = doc.site!,
    plan = doc.context.townPlan!,
    water = allVectorWater(doc),
    slope = vectorGroundSlope(doc),
    castle = doc.regions[CASTLE_SITE_ID],
    reserved: VectorPolygon[] = [...(castle ? [{ outer: castle.outer, holes: castle.holes }] : []), ...keepOut],
    dry = regionBoolean(site.domain, [...water, ...reserved], "difference").reduce((n, p) => n + regionArea(p), 0),
    grid = plotRegionOf(doc.context.requestedSettings?.plotFabric) === "japan";
  // A town on a grid is reached by its streets. The roads to its centre stay only where those cannot take their place.
  const allRoads = Object.values(doc.paths).filter(p => p.role === "road"),
    kept = grid ? gridTownRoads(doc) : allRoads,
    spare = allRoads.filter(r => !kept.includes(r)),
    lineOf = (r: VectorPath) => samplePath(r).map(s => s.point),
    input: TownPatchInput = {
      seed: doc.recipe.seed,
      hub: site.center,
      roads: allRoads.map(lineOf),
      rivers: Object.values(doc.paths)
        .filter(p => p.role === "river")
        .map(p => ({
          points: samplePath(p).map(s => s.point),
          halfWidth: Math.max(p.width.leftMeters, p.width.rightMeters)
        })),
      water,
      quaySide,
      reserved,
      ...(slope
        ? {
            gradeAt: (p: Point) => {
              const g = slope(p);
              return Math.hypot(g.x, g.y);
            }
          }
        : {}),
      areaMeters2: dry * (PLOT_LAND_SHARE[doc.context.requestedSettings?.plotFabric ?? ""] ?? 1),
      halfExtentMeters: doc.frame.extentMeters / 2 - 20,
      ...(doc.frame.mapExtentMeters ? { shownHalfMeters: doc.frame.mapExtentMeters / 2 } : {})
    },
    // The land the water or the castle takes from a castle town, which has little to spare, it finds farther along its
    // streets.
    fabric = doc.context.requestedSettings?.plotFabric,
    // Nobody lives along the roads beyond a bank and moat as they do by an open town: the blocks hold them.
    ringed = hasSogamae({ ...doc.context.requestedSettings, descriptor: site.descriptor }),
    strung =
      fabric === "jp-castle-town"
        ? {
            acrossCost: CASTLE_TOWN_ACROSS_COST,
            grid: CASTLE_TOWN_GRID,
            // Its castle may stand on a block of the grid laid by these roads (`gridCastleSite`).
            bearing: gridTownCells({ ...input, roads: kept.map(lineOf) }, CASTLE_TOWN_GRID).angle,
            areaMeters2:
              Math.max(input.areaMeters2, Math.PI * plan.radiusMeters ** 2 * 0.8) * (ringed ? RINGED_LAND : 1)
          }
        : fabric === "jp-temple-town"
          ? { grid: TEMPLE_TOWN_GRID }
          : fabric === "jp-enclosed-town"
            ? { grid: ENCLOSED_TOWN_GRID }
            : fabric === "jp-capital-town"
              ? { grid: CAPITAL_TOWN_GRID, areaMeters2: input.areaMeters2 + CAPITAL_SPARE_LAND_M2 }
              : {},
    onStreets = grid ? planGridTown({ ...input, ...strung, roads: kept.map(lineOf) }) : undefined,
    laid: TownPatchPlan & { widths?: number[] } = !onStreets
      ? planTownPatches(input)
      : onStreets.cutOff
        ? planGridTown({ ...input, ...strung })
        : onStreets,
    roads = onStreets && !onStreets.cutOff ? kept : allRoads,
    { patches, streets, roadside } = laid,
    inCastle = !!castle && castle.outer.every(p => containsRegion([siteDisk(site.center, plan.radiusMeters)], p));
  if (roads === kept) dropRoads(doc, spare);
  else if (castle && regionsOverlap([castle], spare.map(pathSurface), 1e-5))
    throw new CastleBlockedError({ outer: castle.outer, holes: castle.holes });
  site.domain = joinedLand(
    regionBoolean(
      [
        ...patches.flatMap(p => (fabric === "jp-temple-town" ? p.land.map(widened) : p.land)),
        ...(inCastle && castle ? [{ outer: castle.outer, holes: castle.holes }] : [])
      ],
      [],
      "union"
    )
  );
  // Its core: the patches it took first, to their share of its land.
  const held = patches.reduce((n, p) => n + p.areaMeters2, 0);
  let within = 0;
  plan.core = patches
    .filter(p => {
      within += p.areaMeters2;
      return within <= held * CORE_SHARE;
    })
    .flatMap(p => p.land);
  // The streets join at their shared corners, and onto the main road they end on.
  const ends = new Map<string, { p: Point; anchors: CurveAnchor[] }>();
  let number = 0;
  for (const [index, [a, b]] of streets.entries()) {
    let id = `${STREET_PREFIX}${number++}`;
    while (Object.hasOwn(doc.paths, id)) id = `${STREET_PREFIX}${number++}`;
    const line = [a, b].map((p): Point => {
      const near = roads
        .map(road => {
          const anchor = nearestRoadAnchor(road, p),
            at = evaluateAnchor(road, anchor);
          return { anchor, at, gap: distance(at, p) };
        })
        .sort((x, y) => x.gap - y.gap)[0];
      const joined = near && near.gap < 0.5,
        at = joined ? near.at : p,
        key = `${Math.round(at[0] * 1e4)},${Math.round(at[1] * 1e4)}`;
      if (!ends.has(key)) ends.set(key, { p: at, anchors: joined ? [near.anchor] : [] });
      return ends.get(key)!.p;
    });
    if (distance(line[0], line[1]) < 1) continue;
    const half = (laid.widths?.[index] ?? PATCH_STREET_METERS) / 2;
    doc.paths[id] = {
      id,
      revision: 0,
      role: "road",
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource(line, "polyline", false),
      width: { leftMeters: half, rightMeters: half, stations: [] }
    };
    line.forEach((p, t) => {
      ends
        .get(`${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)}`)!
        .anchors.push({ pathId: id, segmentId: "segment:0", t });
    });
  }
  for (const { p, anchors } of ends.values())
    joinVectorGenerationAnchors(
      doc,
      anchors.filter(a => distance(evaluateAnchor(doc.paths[a.pathId], a), p) <= EPS_METERS)
    );
  rebuildRoadGraph(doc);
  const placed = placeTownCivicCentre(doc.context.targetPopulation, plan.civic, patches, blocksOf(doc), site.center);
  seedVectorCivicCentre(doc, plan.civic, townBurial(doc), placed);
  if (fabric === "jp-temple-town") raiseHeadTemple(doc, patches, blocksOf(doc));
  return roadside;
}
