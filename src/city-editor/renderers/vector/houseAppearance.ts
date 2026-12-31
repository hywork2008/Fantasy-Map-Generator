import { regionalRoofMaterial, resolveBuildingAppearance } from "@/buildings/appearance/resolver";
import { BUILDING_APPEARANCE_VERSION, type BuildingAppearance } from "@/buildings/appearance/types";
import { limitBuildingRoofColors } from "@/city-editor/generators/buildingAppearanceBuckets";
import type { BuildingLot } from "@/city-editor/generators/buildingLots.types";
import {
  chosenWallFinish,
  plotHousingCulture,
  vectorAppearanceContext,
  vectorHousingCulture
} from "@/city-editor/generators/vector/generation/housingCulture";
import { automaticHousingProfile } from "@/city-editor/renderers/standaloneHousingAppearance";
import type { BuildingMassing } from "@/city-editor/types/contracts/buildingMassing";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/**
 * Regional roofs and wall colours of meshless houses by the mesh editor's appearance rules (P3b), as its
 * automatic culture at high quality: an FMG city takes the culture of its tradition, or one from its climate;
 * a standalone city draws one from its seed. Roof colours are limited per street block as in the mesh editor.
 */
function appearanceContext(doc: Pick<VectorCityDocument, "context" | "site">) {
  return vectorAppearanceContext(doc.context.historicalPeriod, doc.site?.descriptor, doc.context.requestedSettings);
}

/** The houses' housing culture: the one chosen in the meshless city settings, else the automatic one. */
export function vectorHouseProfile(doc: Pick<VectorCityDocument, "context" | "recipe" | "site">) {
  return (
    vectorHousingCulture(doc) ??
    plotHousingCulture(doc.context.requestedSettings) ??
    automaticHousingProfile(appearanceContext(doc), !!doc.site?.descriptor, doc.recipe.seed)
  );
}

export function vectorHouseAppearance(doc: Pick<VectorCityDocument, "context" | "recipe" | "site">) {
  const seed = doc.recipe.seed,
    context = appearanceContext(doc),
    profile = vectorHouseProfile(doc);
  /** Houses of one street block; `rural` marks a block outside the town wall. */
  return (
    blockId: string,
    rural: boolean,
    houses: readonly { id: string; massing: BuildingMassing }[]
  ): { massing: BuildingMassing; appearance?: BuildingAppearance }[] => {
    const lots = houses.map(house => {
      const input = {
        version: BUILDING_APPEARANCE_VERSION,
        profile,
        context,
        seed,
        stableLotId: house.id,
        blockId,
        rural,
        rich: false,
        // The wall finish chosen in the city settings (P9j-3), as the mesh editor's `buildingWallFinish`.
        wallFinish: chosenWallFinish(doc.context.requestedSettings),
        wall: house.massing.wall,
        roof: house.massing.roof.material
      };
      const roof = regionalRoofMaterial(input, house.massing.roof.pitchDeg),
        massing =
          roof === house.massing.roof.material
            ? house.massing
            : { ...house.massing, roof: { ...house.massing.roof, material: roof } };
      return { faceId: blockId, massing, appearance: resolveBuildingAppearance({ ...input, roof }) };
    });
    return limitBuildingRoofColors(lots as unknown as BuildingLot[]).map(lot => ({
      massing: lot.massing!,
      appearance: lot.appearance
    }));
  };
}
