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
import { japaneseFacilityKind, japanesePagoda } from "@/city-editor/generators/japaneseFacilities";
import { vectorAppearanceContext } from "@/city-editor/generators/vector/generation/housingCulture";
import type { BuildingMassing } from "@/city-editor/types/contracts/buildingMassing";
import { isVillageFabric } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { vectorHouseProfile } from "./houseAppearance";
import { type JapaneseModel, japaneseFacilityModels, japaneseModelFabric } from "./japaneseModels";
import type { VectorRenderSurface } from "./renderDataTypes";
import { isEdo } from "./waysidePeriod";

/** A workshop of one storey is this tall at its eaves. */
const WORKSHOP_STOREY_METERS = 3;
const TEMPLE_STOREY_METERS = 4;
const SACRED: ReadonlySet<string> = new Set([
  "temple",
  "village-temple",
  "town-temple",
  "shrine",
  "main-shrine",
  "town-shrine",
  "head-temple"
]);

/** The walls and roof of the houses of a town drawn in the Japanese style: thatched in a village, boarded in a town
 * (docs/plan/ce-meshless-japanese-plot-patterns.md §6.1). Undefined in any other style. */
export function vectorJapaneseHouse(
  doc: Pick<VectorCityDocument, "context" | "recipe" | "site" | "urban">
): HouseKind | undefined {
  if (vectorHouseProfile(doc) !== "japanese") return undefined;
  const fabric = doc.urban?.settings.plotFabric;
  return isVillageFabric(fabric) && fabric !== "jp-road-town" ? JAPANESE_FARMHOUSE : JAPANESE_TOWN_HOUSE;
}

/** A facility of a town in the Japanese style: its plain shape, and its Blender-built model with what stands in its
 * precinct, each piece on its own ground. */
export interface JapaneseWorkshop {
  massing: BuildingMassing;
  appearance?: BuildingAppearance;
  model?: JapaneseModel;
  precinct?: { model: JapaneseModel; elevationMeters: number }[];
  /** The ground its precinct fills, where that is more than its placement's site. */
  ground?: readonly Point[];
}

/**
 * The facilities of a town in the Japanese style, by placement: single-storey houses like the rest, and halls of temples
 * and shrines. Undefined in any other style.
 */
export function japaneseWorkshops(
  doc: VectorCityDocument,
  surfaces: readonly VectorRenderSurface[],
  groundAt: (point: Point) => number
): Map<string, JapaneseWorkshop> | undefined {
  const house = vectorJapaneseHouse(doc);
  if (!house) return undefined;
  const period = doc.context.historicalPeriod ?? "lateMedieval",
    houseContext = massingContext({ period, seed: doc.recipe.seed, house }),
    modelled = !!japaneseModelFabric(doc),
    sacredContext = massingContext({ period, seed: doc.recipe.seed, house: JAPANESE_TEMPLE }),
    appearanceContext = vectorAppearanceContext(period, doc.site?.descriptor, doc.context.requestedSettings);
  const precinctOf = new Map(
    Object.values(doc.environment?.features ?? {}).flatMap(f =>
      f.kind === "temple" ? f.placementIds.map(id => [id, f.boundary.outer] as const) : []
    )
  );
  return new Map(
    surfaces.flatMap(({ kind, placement, polygons }) => {
      if (kind !== "building" || !placement || !polygons.length) return [];
      const facility = japaneseFacilityKind(placement.modelId);
      if (!facility && !streetHouseKind(placement.modelId)) return [];
      const { id } = placement,
        sacred = !!facility && (SACRED.has(facility) || !!japanesePagoda(facility)),
        context = sacred ? sacredContext : houseContext,
        models = modelled
          ? japaneseFacilityModels(
              placement,
              polygons.map(p => p.outer),
              precinctOf.get(id),
              isEdo(period)
            )
          : undefined;
      return [
        [
          id,
          {
            ...(models
              ? {
                  model: models.building,
                  precinct: models.precinct.map(model => ({ model, elevationMeters: groundAt(model.center) })),
                  ...(precinctOf.has(id) ? { ground: precinctOf.get(id)! } : {})
                }
              : {}),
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
