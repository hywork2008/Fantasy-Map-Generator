import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { joinVectorGenerationAnchors, rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { distance, nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import {
  containsRegion,
  regionArea,
  regionBoolean,
  type VectorPolygon
} from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorBlock } from "@/city-editor/types/vector/generation";
import { CASTLE_SITE_ID } from "./castle";
import { seedVectorCivicCentre, vectorBurial } from "./civic";
import { siteDisk } from "./input";
import { planTownPatches } from "./townPatches";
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
const PINCH_METERS = 0.02;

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

/** Land whose outline meets itself at a corner two blocks share is joined there, over a square metre or so: a site
 * keeps simple outlines. */
function unpinched(land: VectorPolygon[]): VectorPolygon[] {
  const rings = land.flatMap(p => [p.outer, ...p.holes]);
  if (rings.every(r => simpleContour(r, true))) return land;
  const corners = rings.flatMap(r =>
    r.filter((p, i) =>
      r.some((q, j) => {
        const b = r[(j + 1) % r.length];
        return j !== i && (j + 1) % r.length !== i && nearestOnPolyline(p, [q, b]).dist < PINCH_METERS;
      })
    )
  );
  return regionBoolean(
    [
      ...land,
      ...corners.map(([x, y]) => ({
        outer: [
          [x - 0.6, y - 0.6],
          [x + 0.6, y - 0.6],
          [x + 0.6, y + 0.6],
          [x - 0.6, y + 0.6]
        ] as Point[],
        holes: []
      }))
    ],
    [],
    "union"
  );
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
    castle = doc.regions[CASTLE_SITE_ID],
    reserved: VectorPolygon[] = [...(castle ? [{ outer: castle.outer, holes: castle.holes }] : []), ...keepOut],
    dry = regionBoolean(site.domain, [...water, ...reserved], "difference").reduce((n, p) => n + regionArea(p), 0),
    roads = Object.values(doc.paths).filter(p => p.role === "road"),
    lines = roads.map(r => samplePath(r).map(s => s.point)),
    { patches, streets, roadside } = planTownPatches({
      seed: doc.recipe.seed,
      hub: site.center,
      roads: lines,
      rivers: Object.values(doc.paths)
        .filter(p => p.role === "river")
        .map(p => ({
          points: samplePath(p).map(s => s.point),
          halfWidth: Math.max(p.width.leftMeters, p.width.rightMeters)
        })),
      water,
      quaySide,
      reserved,
      areaMeters2: dry * (PLOT_LAND_SHARE[doc.context.requestedSettings?.plotFabric ?? ""] ?? 1),
      halfExtentMeters: doc.frame.extentMeters / 2 - 20,
      ...(doc.frame.mapExtentMeters ? { shownHalfMeters: doc.frame.mapExtentMeters / 2 } : {})
    }),
    inCastle = !!castle && castle.outer.every(p => containsRegion([siteDisk(site.center, plan.radiusMeters)], p));
  site.domain = unpinched(
    regionBoolean(
      [...patches.flatMap(p => p.land), ...(inCastle && castle ? [{ outer: castle.outer, holes: castle.holes }] : [])],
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
  for (const [a, b] of streets) {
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
    doc.paths[id] = {
      id,
      revision: 0,
      role: "road",
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource(line, "polyline", false),
      width: { leftMeters: PATCH_STREET_METERS / 2, rightMeters: PATCH_STREET_METERS / 2, stations: [] }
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
  return roadside;
}
