import { makeRng } from "@/city-editor/generators/prng";
import type { CastleSiteTerrain, FortApproachMode } from "@/city-editor/types/castle";
import type { ElevationPreset, FortTerrainArchetype, FortTerrainSetting } from "@/city-editor/types/generationSettings";
import type { TerrainTemplateId } from "@/city-editor/types/terrain";

export interface FortArchetypeResolveInput {
  seed: string;
  fortTerrain?: FortTerrainSetting;
  hasRivers?: boolean;
  hasCoast?: boolean;
  castleStyle?: string;
  siteTerrain?: CastleSiteTerrain;
  approachMode?: FortApproachMode;
  elevationPreset?: ElevationPreset;
  terrainTemplate?: TerrainTemplateId;
}

/** Inland weights (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §7.2), the steep landforms included. */
const ARCHETYPE_WEIGHTS_INLAND: Partial<Record<FortTerrainArchetype, number>> = {
  "spur-fort": 17,
  "summit-crag": 13,
  "ridge-crest": 11,
  "mountain-pass": 9,
  "escarpment-edge": 8,
  "crag-and-tail": 12,
  "cuesta-crest": 10,
  mesa: 6,
  pinnacle: 4,
  "lowland-moated": 10
};

const ARCHETYPE_WEIGHTS_RIVER: Partial<Record<FortTerrainArchetype, number>> = {
  "river-bend": 27,
  "mountain-pass": 21,
  "spur-fort": 18,
  "escarpment-edge": 14,
  "summit-crag": 10,
  "lowland-moated": 10
};

const ARCHETYPE_WEIGHTS_COAST: Partial<Record<FortTerrainArchetype, number>> = {
  "coastal-headland": 38,
  "escarpment-edge": 22,
  "spur-fort": 18,
  "summit-crag": 12,
  "lowland-moated": 10
};

const ARCHETYPE_WEIGHTS_RIVER_COAST: Partial<Record<FortTerrainArchetype, number>> = {
  "coastal-headland": 30,
  "river-bend": 25,
  "escarpment-edge": 18,
  "spur-fort": 12,
  "summit-crag": 5,
  "lowland-moated": 10
};

function drawWeightedArchetype(
  rng: () => number,
  weights: Partial<Record<FortTerrainArchetype, number>>
): FortTerrainArchetype {
  const entries = (Object.entries(weights) as [FortTerrainArchetype, number][]).filter(([, w]) => w > 0);
  if (!entries.length) return "spur-fort";
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let pick = rng() * total;
  for (const [k, w] of entries) {
    pick -= w;
    if (pick <= 0) return k;
  }
  return entries[entries.length - 1][0];
}

function retainOnly(
  weights: Partial<Record<FortTerrainArchetype, number>>,
  allowed: ReadonlySet<FortTerrainArchetype>
): Partial<Record<FortTerrainArchetype, number>> {
  const filtered: Partial<Record<FortTerrainArchetype, number>> = {};
  for (const [k, w] of Object.entries(weights) as [FortTerrainArchetype, number][]) {
    if (allowed.has(k) && w > 0) filtered[k] = w;
  }
  if (Object.keys(filtered).length > 0) return filtered;
  const fallback: Partial<Record<FortTerrainArchetype, number>> = {};
  for (const k of allowed) fallback[k] = 10;
  return fallback;
}

/**
 * Resolve the effective `FortTerrainArchetype` from user settings, geography, style, and compatibility rules
 * (docs/plan/ce-meshless-fort-stronghold-terrain.md §3.2, §6.1).
 */
export function resolveFortTerrainArchetype(input: FortArchetypeResolveInput): FortTerrainArchetype | undefined {
  const explicit = input.fortTerrain;
  if (explicit === "off") return undefined;
  if (explicit && explicit !== "auto") return explicit;

  // Explicit mesh-editor terrainField templates (non-"cells") win over auto stronghold terrain (§6.1).
  if (input.terrainTemplate && input.terrainTemplate !== "cells") return undefined;

  const hasRivers = !!input.hasRivers;
  const hasCoast = !!input.hasCoast;

  let weights: Partial<Record<FortTerrainArchetype, number>>;
  if (input.castleStyle === "motte-bailey") {
    weights = { "lowland-moated": 75, ...(hasRivers ? { "river-bend": 25 } : { "escarpment-edge": 25 }) };
  } else if (input.castleStyle === "bastion-citadel") {
    weights = {
      "escarpment-edge": 30,
      "lowland-moated": 30,
      "spur-fort": 25,
      ...(hasCoast ? { "coastal-headland": 15 } : { "river-bend": 15 })
    };
  } else if (hasRivers && hasCoast) {
    weights = { ...ARCHETYPE_WEIGHTS_RIVER_COAST };
  } else if (hasCoast) {
    weights = { ...ARCHETYPE_WEIGHTS_COAST };
  } else if (hasRivers) {
    weights = { ...ARCHETYPE_WEIGHTS_RIVER };
  } else {
    weights = { ...ARCHETYPE_WEIGHTS_INLAND };
  }

  // Filter by explicit ElevationPreset compatibility (§6.1).
  if (input.elevationPreset === "valley") {
    weights = retainOnly(weights, new Set(["mountain-pass", "river-bend", "spur-fort"]));
  } else if (input.elevationPreset === "slope") {
    weights = retainOnly(weights, new Set(["escarpment-edge", "spur-fort", "coastal-headland"]));
  } else if (input.elevationPreset === "dome") {
    weights = retainOnly(weights, new Set(["summit-crag", "ridge-crest", "spur-fort"]));
  } else if (input.elevationPreset === "basin") {
    weights = retainOnly(weights, new Set(["lowland-moated", "summit-crag"]));
  }

  // Narrow by explicit CastleSiteTerrain (§3.2 / §6.1).
  if (input.siteTerrain === "steep-hill" || input.siteTerrain === "cliff-crag") {
    delete weights["lowland-moated"];
  } else if (input.siteTerrain === "low-hill") {
    weights = retainOnly(weights, new Set(["spur-fort", "escarpment-edge", "river-bend", "lowland-moated"]));
  } else if (input.siteTerrain === "natural") {
    weights = retainOnly(weights, new Set(["lowland-moated", "escarpment-edge", "river-bend"]));
  }

  // Narrow by explicit FortApproachMode (§3.2 / §6.1, matches resolveCastleSiteTerrain).
  if (input.approachMode === "crag-viaduct") {
    weights = retainOnly(
      weights,
      new Set(["spur-fort", "ridge-crest", "summit-crag", "escarpment-edge", "coastal-headland"])
    );
  } else if (input.approachMode === "graded-ramp") {
    delete weights["lowland-moated"];
  } else if (
    input.approachMode === "barbican-moat" ||
    input.approachMode === "drawbridge-moat" ||
    input.approachMode === "stone-bridge-moat" ||
    input.approachMode === "barbican-flat"
  ) {
    weights = retainOnly(weights, new Set(["lowland-moated", "river-bend", "escarpment-edge"]));
  }

  const rng = makeRng(`${input.seed}:fort-terrain:archetype`);
  return drawWeightedArchetype(rng, weights);
}
