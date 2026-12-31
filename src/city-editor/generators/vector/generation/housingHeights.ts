import { lotFloorSpecs, varyFloorHeights } from "@/city-editor/generators/buildingFloors";
import { storeysWithinLimit } from "@/city-editor/generators/buildingHeightLimits";
import {
  heightSeed,
  type ResidentialHeightKind,
  residentialHeightWeights,
  sampleStoreysFromWeights,
  supportsBuildingHeightVariation
} from "@/city-editor/generators/buildingHeightPolicy";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { residentialStoreys } from "@/utils/urbanMorphology";

/**
 * House heights of a meshless city by the mesh editor's rules (P3b): the period's storey weights per street
 * block, the requested height limit, and the per-house floor-height variation. The requested settings decide;
 * a city without them keeps the period's standard storeys, as before P3b.
 */
export interface VectorHousingHeights {
  /** True when storeys follow the period weights instead of the standard storeys. */
  varied: boolean;
  /** Storeys of one house, never below one. `inside` is false outside the town wall (the mesh outskirts). */
  storeys(houseKey: string, blockId: string, inside: boolean, kind?: ResidentialHeightKind): number;
  /** Mean storeys of a walled house, for sizing the site before any house exists. */
  expectedStoreys: number;
  /** Floor uses and heights of a house, with its variation when heights vary. */
  floors(houseKey: string, storeys: number): ReturnType<typeof lotFloorSpecs>;
  /** Storeys of a house held to the requested height limit, never below one. */
  limit(houseKey: string, storeys: number): number;
  /** The storeys an FMG burg's houses inside the town may rise to when the town cannot house its people
   * (growth pressure, P9e-3); undefined when heights do not vary or the burg has no urban-morphology profile. */
  pressureStoreys?: number;
}

/** A street block and a draw identify a house across regenerations; the key feeds the height streams. */
export const vectorHouseHeightKey = (blockId: string, draw: number) => `${blockId}#${draw}`;

export function vectorHousingHeights(
  doc: Pick<VectorCityDocument, "context" | "recipe" | "site">
): VectorHousingHeights {
  const period = doc.context.historicalPeriod,
    requested = doc.context.requestedSettings,
    tradition = doc.site?.descriptor?.civilization?.tradition,
    limit = requested?.buildingHeightLimit,
    varied = requested?.buildingHeightPolicy?.version === 1 && supportsBuildingHeightVariation(period, tradition),
    seed = heightSeed(doc.recipe.seed),
    floors = (key: string, storeys: number) => {
      const specs = lotFloorSpecs({ role: "main" }, storeys, period);
      return varied ? varyFloorHeights(specs, `${seed}:${key}`) : specs;
    },
    // A limit below one storey still leaves a one-storey house: a lot is never adopted empty.
    capped = (key: string, storeys: number) =>
      Math.max(
        1,
        storeysWithinLimit(limit, storeys, n => floors(key, n))
      ),
    standard = residentialStoreys(period).standard,
    profile = doc.site?.descriptor?.urbanMorphology;
  return {
    varied,
    storeys: (key, blockId, inside, kind = "ordinary") =>
      capped(
        key,
        varied
          ? sampleStoreysFromWeights(seed, key, blockId, residentialHeightWeights(period, inside ? kind : "outside"))
          : standard
      ),
    expectedStoreys: expectedVectorHouseStoreys(period, requested, tradition),
    floors,
    limit: capped,
    ...(varied && profile
      ? {
          // The mesh editor's inside storeys (`planUrbanGrowth`): the standard storeys of the burg's own period, held
          // to the town's period maximum (`fitMorphologyHeightDistribution`).
          pressureStoreys: Math.min(
            residentialStoreys(profile.period).standard,
            residentialStoreys(period ?? "ageOfExploration").maximum
          )
        }
      : {})
  };
}

/** Mean storeys of a walled house under the requested settings; sizes the site before any house exists. A
 * height-only limit is left to the margin of the sizing. */
export function expectedVectorHouseStoreys(
  period: string,
  requested: Pick<GenerationSettings, "buildingHeightPolicy" | "buildingHeightLimit" | "plotFabric"> | undefined,
  tradition?: string
): number {
  // One household to a single-storey house on its strip plot (docs/plan/ce-meshless-japanese-plot-patterns.md §3.2).
  if (plotRegionOf(requested?.plotFabric) === "japan") return 1;
  const weights = residentialHeightWeights(period, "ordinary"),
    mean =
      requested?.buildingHeightPolicy?.version === 1 && supportsBuildingHeightVariation(period, tradition)
        ? weights.reduce((n, w, i) => n + w * (i + 1), 0)
        : residentialStoreys(period).standard;
  return Math.min(mean, Math.max(1, requested?.buildingHeightLimit?.maxStoreys ?? Infinity));
}
