import { makeRng } from "@/city-editor/generators/prng";
import type {
  CastlePlacementMode,
  CastleSiteTerrain,
  ResolvedCastlePlacementMode,
  ResolvedCastleSiteTerrain
} from "@/city-editor/types/castle";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings } from "@/city-editor/types/vector/generation";

/** Historical-frequency base weights for walled towns (ce-meshless-castle-placement-variants.md §5.2).
 * Detached castles are excluded from automatic selection on walled cities so a city wall cannot shield the town
 * against a distant lord's castle. */
const WALLED_BASE_WEIGHTS: Readonly<Record<ResolvedCastlePlacementMode, number>> = {
  "inner-wall": 50,
  detached: 0,
  "outer-wall": 25,
  straddling: 15,
  interior: 10
};

/** Fallback order when a chosen placement mode cannot fit (ce-meshless-castle-placement-variants.md §5.4). */
const FALLBACK_ORDERS: Readonly<Record<ResolvedCastlePlacementMode, readonly ResolvedCastlePlacementMode[]>> = {
  detached: ["detached", "outer-wall", "inner-wall", "straddling", "interior"],
  "inner-wall": ["inner-wall", "straddling", "outer-wall", "interior"],
  "outer-wall": ["outer-wall", "straddling", "inner-wall", "interior"],
  straddling: ["straddling", "inner-wall", "outer-wall", "interior"],
  interior: ["interior", "inner-wall", "detached"]
};

export const isWallIntegratedPlacement = (
  mode: ResolvedCastlePlacementMode
): mode is "inner-wall" | "outer-wall" | "straddling" =>
  mode === "inner-wall" || mode === "outer-wall" || mode === "straddling";

/**
 * Whether the city allows automatic local castle landforms (low hill, steep hill, cliff/crag).
 * FMG-sourced cities always allow local castle landforms because FMG cells (~40 km) do not encode local crags
 * (ce-meshless-castle-placement-variants.md §6.1, Decision 3). Standalone cities allow them when relief is not flat.
 */
export function allowsAutoCastleLandform(doc: Pick<VectorCityDocument, "site" | "environment">): boolean {
  if (doc.site?.kind === "fmg") return true;
  return !!doc.environment?.relief;
}

function drawWeighted<T extends string>(rng: ReturnType<typeof makeRng>, weights: Record<T, number>): T {
  const entries = (Object.entries(weights) as [T, number][]).filter(([, w]) => w > 0);
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  if (total <= 0) return entries[0]?.[0] ?? (Object.keys(weights)[0] as T);
  let pick = rng() * total;
  for (const [key, w] of entries) {
    pick -= w;
    if (pick <= 0) return key;
  }
  return entries[entries.length - 1][0];
}

export interface CastlePlacementResolveOptions {
  /** Whether a closed or open town wall is present. */
  hasWall: boolean;
  /** Whether existing relief already has a prominent hill outside the town. Read only in a town without a wall. */
  hasNaturalDetachedHill?: boolean;
  /** Whether the castle uses bastion-citadel style (age of exploration+ bastioned citadel). */
  bastionCitadel?: boolean;
}

/**
 * Resolve the target castle placement mode from explicit settings, legacy position/relationship settings,
 * or historical-weighted auto selection (ce-meshless-castle-placement-variants.md §5, §7.1).
 */
export function resolveCastlePlacementMode(
  doc: Pick<VectorCityDocument, "site" | "environment">,
  settings: Pick<VectorGenerationSettings, "seed" | "wall" | "innerWall" | "layout" | "castle" | "settlement">,
  options: CastlePlacementResolveOptions
): ResolvedCastlePlacementMode {
  const castle = settings.castle;
  if (!castle) return "interior";
  if (settings.settlement === "fort") return "interior";

  const explicit: CastlePlacementMode | undefined = castle.placementMode;
  const rng = makeRng(`${settings.seed}:castle:placementMode`);

  // Explicit placementMode takes precedence.
  if (explicit && explicit !== "auto") {
    if (!options.hasWall && isWallIntegratedPlacement(explicit)) return "detached";
    return explicit;
  }

  // Backward compatibility with legacy position / relationship settings (§7.1).
  const hasLegacy = castle.position !== "auto" || castle.relationship !== undefined;
  if (hasLegacy) {
    if (castle.position === "central") return "interior";
    if (castle.position === "edge" && castle.relationship === "detached") return "detached";
    if (castle.relationship === "integrated") {
      if (!options.hasWall) return "detached";
      return drawWeighted(rng, { "inner-wall": 55, "outer-wall": 30, straddling: 15 });
    }
    if (castle.relationship === "detached") {
      return drawWeighted(rng, { detached: 75, interior: 25 });
    }
    if (castle.position === "edge") {
      if (!options.hasWall) return "detached";
      return drawWeighted(rng, { "inner-wall": 55, "outer-wall": 30, straddling: 15 });
    }
  }

  const allowLandform = allowsAutoCastleLandform(doc);

  // Unwalled towns (§5.1). A prominent natural height outside the town takes the castle (castle overhaul C7).
  if (!options.hasWall) {
    if (options.hasNaturalDetachedHill) return "detached";
    return drawWeighted(rng, allowLandform ? { detached: 70, interior: 30 } : { detached: 50, interior: 50 });
  }

  // Walled towns (§5.2 + §5.3). A castle apart is never drawn, not even on a commanding hill outside: the town wall
  // would shield the town against it (docs/plan/ce-meshless-walled-city-medieval-fixes.md D2). Only `placementMode`
  // or the older settings ask for one.
  const weights: Record<ResolvedCastlePlacementMode, number> = { ...WALLED_BASE_WEIGHTS };
  if (!allowLandform) {
    weights["inner-wall"] *= 1.2;
  }
  if (options.bastionCitadel || settings.wall === "bastioned") {
    weights["outer-wall"] *= 1.6;
    weights.straddling *= 1.5;
    if (options.bastionCitadel) weights.interior = 0;
  }
  if (settings.innerWall) weights.interior *= 3.0;
  if (settings.layout === "circulade" || settings.layout === "bram") weights.interior *= 3.0;

  return drawWeighted(rng, weights);
}

/** Ordered list of placement modes to try, starting with `preferred` (§5.4). */
export function castlePlacementFallbackOrder(
  preferred: ResolvedCastlePlacementMode,
  hasWall: boolean
): readonly ResolvedCastlePlacementMode[] {
  const order = FALLBACK_ORDERS[preferred];
  if (!hasWall) return order.filter(m => !isWallIntegratedPlacement(m));
  return preferred === "detached" ? order : order.filter(m => m !== "detached");
}

export interface CastleSiteTerrainResolveOptions {
  /** Whether the castle uses motte-and-bailey style (stays on low ground with artificial motte). */
  isMotte?: boolean;
  /** Whether existing relief already provides a prominent hill at the chosen site. */
  hasExistingProminentHill?: boolean;
}

/**
 * Resolve the local natural landform built for the castle site (ce-meshless-castle-placement-variants.md §6.3).
 */
export function resolveCastleSiteTerrain(
  doc: Pick<VectorCityDocument, "site" | "environment">,
  settings: Pick<VectorGenerationSettings, "seed" | "castle" | "settlement">,
  mode: ResolvedCastlePlacementMode,
  options: CastleSiteTerrainResolveOptions = {}
): ResolvedCastleSiteTerrain {
  const explicit: CastleSiteTerrain | undefined = settings.castle?.siteTerrain;
  // Decision 2 (案A): explicit selection always applies even on flat elevation.
  if (explicit && explicit !== "auto") return explicit;

  // An approach mode asked for chooses the terrain that carries it (docs/plan/ce-meshless-fort-approach-consistency.md
  // §5.2): a crag for a viaduct, a hill to climb for a ramp, the plain where a moat's bridge or a forecourt stands as it
  // is. A forecourt with a wet moat stands on none: the terrain is drawn and the mode gives way (§5.3).
  if (!options.isMotte) {
    const approach = settings.castle?.approachMode;
    if (approach === "crag-viaduct") return "cliff-crag";
    if (approach === "graded-ramp") {
      return isWallIntegratedPlacement(mode) ? "low-hill" : "steep-hill";
    }
    if (
      approach === "drawbridge-moat" ||
      approach === "stone-bridge-moat" ||
      approach === "barbican-moat" ||
      (approach === "barbican-flat" && !settings.castle?.moat)
    )
      return "natural";
  }

  // Auto stays natural on standalone flat elevation, on motte-bailey, or when existing relief already has a hill.
  if (!allowsAutoCastleLandform(doc) || options.isMotte || options.hasExistingProminentHill) return "natural";

  const rng = makeRng(`${settings.seed}:castle:siteTerrain`);
  if (settings.settlement === "fort") {
    return drawWeighted(rng, { "low-hill": 35, "steep-hill": 30, "cliff-crag": 20, natural: 15 });
  }
  if (mode === "detached") {
    return drawWeighted(rng, { "low-hill": 40, "steep-hill": 30, "cliff-crag": 20, natural: 10 });
  }
  if (mode === "outer-wall" || mode === "inner-wall") {
    return rng() < 0.18 ? "low-hill" : "natural";
  }
  return "natural";
}
