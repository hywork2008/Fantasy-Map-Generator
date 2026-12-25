/** The levels the curtain and the court of a castle stand at. */

import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { naturalHeightFunction } from "@/city-editor/generators/vector/relief";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import { CASTLE_COURT_ID } from "./castleFooting";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { APPROACH_DITCH_ID, APPROACH_PLATFORM_ID, CASTLE_PLATFORM_ID, CASTLE_WALL_METERS } from "./castleProfile";
import { castleTierLevelAt } from "./castleTierPlan";
import { castleTiersFromEarthworks } from "./castleTiers";

/** Whether the castle stands on the ground as it lies (`castle.footing`). */
export const standsOnGround = (settings: Pick<VectorGenerationSettings, "castle"> | undefined) =>
  settings?.castle?.footing === "ground";

/** The ground a castle's parts are footed on: as it lies, with the castle's court levelled and none of its other works. */
export function footingGround(doc: VectorCityDocument): (p: Point) => number {
  const relief = doc.environment?.relief;
  if (!relief) return () => 0;
  return vectorTerrain({
    ...doc,
    environment: {
      ...doc.environment!,
      relief: {
        ...relief,
        earthworks: relief.earthworks.filter(w => w.ownerId !== CASTLE_FEATURE_ID || w.id === CASTLE_COURT_ID)
      }
    }
  }).heightAt;
}

/** The levelled court inside the gate of a castle on natural ground. */
export function castleCourt(doc: VectorCityDocument) {
  const court = doc.environment?.relief?.earthworks.find(w => w.id === CASTLE_COURT_ID);
  return court?.kind === "platform" ? court : undefined;
}

/** Maximum cut depth into the uphill slope beneath a castle's court: deeper cuts sink the curtain below the ground
 * outside and weaken its defense. */
export const CASTLE_MAX_CUT_METERS = 1.2;

/** Compute the castle court / gate sill elevation excluding approach earthworks so H1 stays exact. */
export function castleCurtainBaseLevel(
  doc: VectorCityDocument,
  _settings: VectorGenerationSettings | undefined,
  ring: Point[],
  /** A stepped castle's gate: its level is the floor of the tier it opens from (stepped castle §3.4). */
  gatePoint?: Point
): number {
  const tiers = castleTiersFromEarthworks(doc.environment?.relief?.earthworks ?? []);
  if (tiers.length) return gatePoint ? castleTierLevelAt(tiers, gatePoint) : Math.min(...tiers.map(t => t.levelMeters));
  const court = castleCourt(doc);
  if (court) return court.levelMeters;
  let curtainBase = ring;
  try {
    curtainBase = offsetRing(ring, CASTLE_WALL_METERS / 2);
  } catch {
    // Keep ring if offset fails.
  }
  const relief = doc.environment?.relief;
  if (!relief) return 0;
  const baseRelief = {
    ...relief,
    earthworks: relief.earthworks.filter(w => w.id !== APPROACH_DITCH_ID && w.id !== APPROACH_PLATFORM_ID)
  };
  const baseTerrain = vectorTerrain({ ...doc, environment: { ...doc.environment!, relief: baseRelief } });
  const earthworks = baseRelief.earthworks;
  const platform = earthworks.find(w => w.kind === "platform" && w.id === CASTLE_PLATFORM_ID);
  const mound = earthworks.find(w => w.kind === "mound" && w.ownerId === CASTLE_FEATURE_ID);
  if (platform?.kind === "platform") return platform.levelMeters;
  if (!baseTerrain.relief) return 0;
  if (mound) {
    const natural = naturalHeightFunction(baseRelief);
    const heights = curtainBase.map(natural);
    const low = Math.min(...heights);
    const high = Math.max(...heights);
    return Math.max((low + high) / 2, high - CASTLE_MAX_CUT_METERS);
  }
  const range = baseTerrain.groundRange(curtainBase);
  return Math.max((range.low + range.high) / 2, range.high - CASTLE_MAX_CUT_METERS);
}
