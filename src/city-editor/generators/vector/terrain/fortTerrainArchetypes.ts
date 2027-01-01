import { makeRng } from "@/city-editor/generators/prng";
import type { CastleSiteTerrain, FortApproachMode } from "@/city-editor/types/castle";
import type {
  ElevationPreset,
  FortReliefClass,
  FortTerrainArchetype,
  FortTerrainSetting
} from "@/city-editor/types/generationSettings";
import type { TerrainTemplateId } from "@/city-editor/types/terrain";

export interface FortArchetypeResolveInput {
  seed: string;
  fortTerrain?: FortTerrainSetting;
  hasRivers?: boolean;
  hasCoast?: boolean;
  castleStyle?: string;
  /** A Japanese castle, on the relief asked for: a hill castle wants ridges. */
  japanese?: boolean;
  reliefClass?: FortReliefClass | "auto";
  siteTerrain?: CastleSiteTerrain;
  approachMode?: FortApproachMode;
  elevationPreset?: ElevationPreset;
  terrainTemplate?: TerrainTemplateId;
}

/** Inland weights. Lone hills (`summit-crag`, `mesa`, `pinnacle`) are drawn for under a fifth of forts together
 * (docs/plan/ce-meshless-natural-fort-terrain.md §4.2). */
const ARCHETYPE_WEIGHTS_INLAND: Partial<Record<FortTerrainArchetype, number>> = {
  "spur-fort": 17,
  "summit-crag": 9,
  "ridge-crest": 11,
  "mountain-pass": 9,
  "escarpment-edge": 8,
  "crag-and-tail": 12,
  "cuesta-crest": 10,
  mesa: 6,
  pinnacle: 4,
  "lowland-moated": 10
};

/**
 * By a river the incised bend and the pass lead; a tuff plateau cut by the river (`mesa`), a crag with its tail and a
 * cuesta's scarp over the valley follow (§7.2, §10.1).
 */
const ARCHETYPE_WEIGHTS_RIVER: Partial<Record<FortTerrainArchetype, number>> = {
  "river-bend": 24,
  "mountain-pass": 17,
  "spur-fort": 14,
  "escarpment-edge": 10,
  "summit-crag": 7,
  "crag-and-tail": 7,
  "cuesta-crest": 5,
  mesa: 4,
  pinnacle: 2,
  "lowland-moated": 10
};

/** On a coast the headland leads; a sea crag with its tail, a cuesta's scarp and a stack follow (§7.2, §10.1). */
const ARCHETYPE_WEIGHTS_COAST: Partial<Record<FortTerrainArchetype, number>> = {
  "coastal-headland": 32,
  "escarpment-edge": 16,
  "spur-fort": 14,
  "summit-crag": 9,
  "crag-and-tail": 7,
  "cuesta-crest": 6,
  mesa: 3,
  pinnacle: 3,
  "lowland-moated": 10
};

const ARCHETYPE_WEIGHTS_RIVER_COAST: Partial<Record<FortTerrainArchetype, number>> = {
  "coastal-headland": 26,
  "river-bend": 21,
  "escarpment-edge": 14,
  "spur-fort": 10,
  "crag-and-tail": 6,
  "cuesta-crest": 5,
  "summit-crag": 4,
  mesa: 3,
  pinnacle: 1,
  "lowland-moated": 10
};

/** Japanese hill castles lay along ridges and spurs (docs/plan/ce-meshless-japanese-hill-castles.md §4.1); a castle of
 * the plain stood in its moat. */
const ARCHETYPE_WEIGHTS_HILL_CASTLE: Partial<Record<FortTerrainArchetype, number>> = {
  "ridge-crest": 26,
  "spur-fort": 24,
  "summit-crag": 14,
  "cuesta-crest": 12,
  "crag-and-tail": 7,
  "escarpment-edge": 7,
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
  } else if (input.japanese && !hasCoast) {
    weights = { ...ARCHETYPE_WEIGHTS_HILL_CASTLE, ...(hasRivers ? { "river-bend": 8 } : {}) };
    if (input.reliefClass === "upland" || input.reliefClass === "mountain") delete weights["lowland-moated"];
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
    weights = retainOnly(weights, new Set(["mountain-pass", "river-bend", "spur-fort", "mesa"]));
  } else if (input.elevationPreset === "slope") {
    weights = retainOnly(weights, new Set(["escarpment-edge", "spur-fort", "coastal-headland", "cuesta-crest"]));
  } else if (input.elevationPreset === "dome") {
    weights = retainOnly(weights, new Set(["summit-crag", "ridge-crest", "spur-fort", "crag-and-tail", "pinnacle"]));
  } else if (input.elevationPreset === "basin") {
    weights = retainOnly(weights, new Set(["lowland-moated", "summit-crag", "pinnacle"]));
  }

  // Narrow by explicit CastleSiteTerrain (§3.2 / §6.1).
  if (input.siteTerrain === "steep-hill" || input.siteTerrain === "cliff-crag") {
    delete weights["lowland-moated"];
  } else if (input.siteTerrain === "low-hill") {
    weights = retainOnly(
      weights,
      new Set(["spur-fort", "escarpment-edge", "river-bend", "crag-and-tail", "lowland-moated"])
    );
  } else if (input.siteTerrain === "natural") {
    weights = retainOnly(weights, new Set(["lowland-moated", "escarpment-edge", "river-bend"]));
  }

  // Narrow by explicit FortApproachMode (§3.2 / §6.1, matches resolveCastleSiteTerrain).
  if (input.approachMode === "crag-viaduct") {
    weights = retainOnly(
      weights,
      new Set(["spur-fort", "ridge-crest", "summit-crag", "escarpment-edge", "coastal-headland", "mesa", "pinnacle"])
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
