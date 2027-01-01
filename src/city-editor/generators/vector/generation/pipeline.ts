import { type GenerationTimingObserver, generationTiming } from "@/city-editor/generators/generationTiming";
import { rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import { castleLandformFootprint } from "./castleLandform";
import { cutInnerWall } from "./innerWall";
import { layIrregularTown } from "./irregularTown";
import { deriveVectorBlocks, freeLand } from "./landBlocks";
import { noteWallCastle, raiseTownCastle, siteTownCastle } from "./skeletonSteps/castle";
import { layTownCentre, noteMissingCemetery } from "./skeletonSteps/centre";
import { encloseTown } from "./skeletonSteps/enclosure";
import { recordSkeleton } from "./skeletonSteps/record";
import { joinCrossingRoads, layMainRoads, quayWater, skeletonLand } from "./skeletonSteps/roads";
import {
  CastleBlockedError,
  type SkeletonPass,
  type VectorGenerationResult,
  type VectorSkeletonOptions
} from "./skeletonSteps/run";
import { openSkeletonTown } from "./skeletonSteps/source";
import { digTownSogamae, digVillageMoat } from "./skeletonSteps/villageMoat";
import { dressOpenLand, raiseTownWorks } from "./skeletonSteps/works";
import { layConcentricStreets } from "./streetRuns";

export type { VectorGenerationResult, VectorSkeletonOptions } from "./skeletonSteps/run";

export const DEFAULT_VECTOR_GENERATION: VectorGenerationSettings = {
  seed: "meshless",
  roadWidthMeters: 5,
  clearanceMeters: 0.5,
  // A town's streets come from its approaches and the lanes round every block (§8.25): no extra main road is laid
  // out to fixed points on a ring.
  branches: 0,
  wall: "none"
};
/** Castle sites tried before the town is laid out without its castle (castle overhaul §4.5). */
const CASTLE_SITE_ATTEMPTS = 6;
/** Adopted geometry is computed here, never while rendering or loading a document. */
export function generateVectorSkeleton(
  input: VectorCityDocument,
  settings: VectorGenerationSettings = DEFAULT_VECTOR_GENERATION,
  timings?: GenerationTimingObserver,
  routingTimings?: GenerationTimingObserver,
  options: VectorSkeletonOptions = {}
): VectorGenerationResult {
  // A castle never costs the town its generation (castle overhaul §4.5): a site that blocks the streets is avoided
  // in the next pass, and after the last one the town is laid out without the castle.
  const castleAvoid: VectorPolygon[] = [];
  for (let attempt = 1; ; attempt++)
    try {
      return skeletonWithFallbacks(input, settings, timings, routingTimings, {
        ...options,
        castleAvoid,
        castleUnplaced: !!settings.castle && attempt > CASTLE_SITE_ATTEMPTS
      });
    } catch (error) {
      if (!(error instanceof CastleBlockedError)) throw error;
      castleAvoid.push(error.site);
    }
}
function skeletonWithFallbacks(
  input: VectorCityDocument,
  settings: VectorGenerationSettings,
  timings: GenerationTimingObserver | undefined,
  routingTimings: GenerationTimingObserver | undefined,
  options: SkeletonPass
): VectorGenerationResult {
  try {
    return skeleton(input, settings, timings, routingTimings, options);
  } catch (error) {
    // A wall holding a share of the town (P9h-3) can leave outskirts land that no gate reaches (a river between the
    // wall and an approach), or find no line round the civic centre: the wall then holds the whole town, and says so.
    if (settings.wallShare && !(error instanceof CastleBlockedError)) {
      const { wallShare: _, ...whole } = settings,
        result = skeletonWithFallbacks(input, whole, undefined, undefined, options);
      for (const doc of [result.document, ...result.stages.map(s => s.document)])
        doc.generation?.diagnostics.push({
          code: "wall-share-unavailable",
          entityId: "auto-wall",
          severity: "warning"
        });
      return result;
    }
    // An old town walled before its streets can leave land between the walls that no approach reaches (a river
    // cutting the ring). The mesh editor then falls back too; here the old-town wall is cut into the laid streets.
    if (settings.innerWall?.order !== "inner-first" || String(error) !== "Error: fixed-port-unreachable") throw error;
    const result = skeleton(
      input,
      { ...settings, innerWall: { ...settings.innerWall, order: "outer-first" } },
      undefined,
      undefined,
      options
    );
    for (const doc of [result.document, ...result.stages.map(s => s.document)])
      doc.generation?.diagnostics.push({
        code: "inner-first-fallback",
        entityId: "auto-inner-wall",
        severity: "warning"
      });
    return result;
  }
}
/** The order a skeleton is laid in. Each part is in `skeletonSteps/`. */
function skeleton(
  input: VectorCityDocument,
  settings: VectorGenerationSettings,
  timings?: GenerationTimingObserver,
  routingTimings?: GenerationTimingObserver,
  options: SkeletonPass = {}
): VectorGenerationResult {
  const timed = generationTiming(timings),
    town = openSkeletonTown(input, settings, options, timed),
    { patches } = town;
  const { enclosure, castle } = encloseTown(town);
  if (settings.layout === "circulade" || settings.layout === "bram")
    layConcentricStreets(town.doc, settings, enclosure.extended);
  noteWallCastle(town);
  if (!patches) siteTownCastle(town, castle);
  const land = skeletonLand(town, enclosure, castle);
  layMainRoads(town, enclosure, land, routingTimings);
  let free = land.free,
    roadside: VectorPolygon[] = [];
  if (patches) {
    // The town after its main roads: the castle at its edge, its land and streets, its civic centre.
    const { doc } = town;
    rebuildRoadGraph(doc);
    siteTownCastle(town, castle);
    const hill = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
    roadside = layIrregularTown(
      doc,
      hill?.kind === "castle-landform" ? [castleLandformFootprint(hill, 4)] : [],
      settings.port ? quayWater(doc) : [],
      deriveVectorBlocks
    );
    free = freeLand(doc);
    timed("town-blocks");
  }
  joinCrossingRoads(town, free);
  layTownCentre(town);
  timed("connections-and-validation/civic-centre");
  if (enclosure.deferredInner) {
    town.doc = cutInnerWall(town.doc, settings, enclosure.deferredInner, town.diagnostics);
    rebuildRoadGraph(town.doc);
  }
  timed("connections-and-validation/inner-wall");
  raiseTownCastle(town, castle);
  noteMissingCemetery(town);
  timed("connections-and-validation/castle");
  digVillageMoat(town);
  digTownSogamae(town);
  timed("connections-and-validation/village-moat");
  raiseTownWorks(town, roadside);
  dressOpenLand(town);
  return recordSkeleton(town, castle);
}
