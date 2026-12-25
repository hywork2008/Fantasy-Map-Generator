import type { ResidentialHeightKind } from "@/city-editor/generators/buildingHeightPolicy";
import { fitResidentialHeightCapacity } from "@/city-editor/generators/buildingHeightPolicy";
import { dwellingCapacity } from "@/city-editor/generators/residentialCapacityFormula";
import type { vectorHousingHeights } from "@/city-editor/generators/vector/generation/housingHeights";
import { perimeterHouseDwellings } from "@/city-editor/generators/vector/generation/urbanCapacity";
import { growthRandom } from "@/utils/urbanMorphology";

/** A house of the town that may rise under growth pressure (P9e-3), as adopted. */
export interface LiftableHouse {
  entry: { storeys: number; dwellings: number };
  key: string;
  footprint: number;
  kind: ResidentialHeightKind;
}

/**
 * The mesh editor's growth-pressure storeys (`fitMorphologyHeightDistribution`): the town's houses rise a storey at
 * a time, lowest first and the market and merchant streets before the rich and the ordinary ones, to the burg's
 * inside storeys and the height limit, until the dwellings it lacks are housed. Returns the dwellings added.
 */
export function liftUnderPressure(
  seed: string,
  heights: ReturnType<typeof vectorHousingHeights>,
  houses: readonly LiftableHouse[],
  short: number
): number {
  if (!heights.pressureStoreys || !houses.length) return 0;
  const units = houses.map(h => ({
      key: h.key,
      storeys: h.entry.storeys,
      maximum: Math.max(h.entry.storeys, heights.limit(h.key, heights.pressureStoreys!)),
      footprint: h.footprint,
      priority:
        (h.kind === "commercial" ? 0 : h.kind === "rich" ? 0.2 : 0.4) + growthRandom(`${seed}:${h.key}:priority`) * 0.6
    })),
    before = units.reduce((n, u) => n + dwellingCapacity(u.footprint, u.storeys), 0),
    fitted = fitResidentialHeightCapacity(units, before + short);
  let added = 0;
  fitted.forEach((u, i) => {
    const { entry } = houses[i];
    if (u.storeys === entry.storeys) return;
    const dwellings = perimeterHouseDwellings(u.footprint, u.storeys);
    added += dwellings - entry.dwellings;
    entry.storeys = u.storeys;
    entry.dwellings = dwellings;
  });
  return added;
}
