import { resolveBuildingAppearance } from "@/buildings/appearance/resolver";
import { BUILDING_APPEARANCE_VERSION, type BuildingAppearance } from "@/buildings/appearance/types";
import { streetHouseKind } from "@/buildings/medieval/streetHouses";
import {
  type HouseKind,
  JAPANESE_FARMHOUSE,
  JAPANESE_TEMPLE,
  JAPANESE_TOWN_HOUSE,
  lotMassing,
  massingContext
} from "@/city-editor/generators/buildingMassing";
import { japaneseFacilityKind } from "@/city-editor/generators/japaneseFacilities";
import { vectorAppearanceContext } from "@/city-editor/generators/vector/generation/housingCulture";
import type { BuildingMassing } from "@/city-editor/types/contracts/buildingMassing";
import { isVillageFabric } from "@/city-editor/types/contracts/burgage";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { vectorHouseProfile } from "./houseAppearance";
import type { VectorRenderSurface } from "./renderDataTypes";

/** A workshop of one storey is this tall at its eaves. */
const WORKSHOP_STOREY_METERS = 3;
const TEMPLE_STOREY_METERS = 4;
const SACRED: ReadonlySet<string> = new Set(["temple", "village-temple", "town-temple", "shrine", "head-temple"]);

/** The walls and roof of the houses of a town drawn in the Japanese style: thatched in a village, boarded in a town
 * (docs/plan/ce-meshless-japanese-plot-patterns.md §6.1). Undefined in any other style. */
export function vectorJapaneseHouse(
  doc: Pick<VectorCityDocument, "context" | "recipe" | "site" | "urban">
): HouseKind | undefined {
  if (vectorHouseProfile(doc) !== "japanese") return undefined;
  const fabric = doc.urban?.settings.plotFabric;
  return isVillageFabric(fabric) && fabric !== "jp-road-town" ? JAPANESE_FARMHOUSE : JAPANESE_TOWN_HOUSE;
}

/**
 * The facilities of a town in the Japanese style, by placement: single-storey houses like the rest, and halls of temples
 * and shrines, since the detailed models are all European. Undefined in any other style.
 */
export function japaneseWorkshops(
  doc: VectorCityDocument,
  surfaces: readonly VectorRenderSurface[]
): Map<string, { massing: BuildingMassing; appearance?: BuildingAppearance }> | undefined {
  const house = vectorJapaneseHouse(doc);
  if (!house) return undefined;
  const period = doc.context.historicalPeriod ?? "lateMedieval",
    houseContext = massingContext({ period, seed: doc.recipe.seed, house }),
    sacredContext = massingContext({ period, seed: doc.recipe.seed, house: JAPANESE_TEMPLE }),
    appearanceContext = vectorAppearanceContext(period, doc.site?.descriptor, doc.context.requestedSettings);
  return new Map(
    surfaces.flatMap(({ kind, placement, polygons }) => {
      if (kind !== "building" || !placement || !polygons.length) return [];
      const facility = japaneseFacilityKind(placement.modelId);
      if (!facility && !streetHouseKind(placement.modelId)) return [];
      const { id } = placement,
        sacred = !!facility && SACRED.has(facility),
        context = sacred ? sacredContext : houseContext;
      return [
        [
          id,
          {
            massing: lotMassing(
              context,
              { polygon: polygons[0].outer, role: "main" },
              1,
              [{ level: 0, use: "craft", heightMeters: sacred ? TEMPLE_STOREY_METERS : WORKSHOP_STOREY_METERS }],
              undefined,
              id
            ),
            appearance: resolveBuildingAppearance({
              version: BUILDING_APPEARANCE_VERSION,
              profile: "japanese",
              context: appearanceContext,
              seed: doc.recipe.seed,
              stableLotId: id,
              blockId: id,
              rural: false,
              rich: false,
              wall: house.wall,
              roof: context.house!.roof.material
            })
          }
        ] as const
      ];
    })
  );
}
