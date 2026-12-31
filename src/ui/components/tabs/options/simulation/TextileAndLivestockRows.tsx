import {
  LIVESTOCK_ERA_FLOOR_MODES,
  LIVESTOCK_ERA_SCALING_MODES,
  SHEEP_TARGET_RANGE_MODES,
  WOOL_HERD_BALANCE_MODES
} from "@/simulation/marketSettings";
import { useMarketSettings } from "./marketSettingsContext";
import { MarketSelectRow, MarketSliderRow } from "./settingRows";

/** Fibre, wardrobes, wool herds and livestock weights. */
export const TextileAndLivestockRows = () => {
  const { marketSettings } = useMarketSettings();
  return (
    <>
      <MarketSliderRow setting="gardenFibreSquareMetresPerPerson" />
      <MarketSliderRow setting="gardenFibreKgPerSquareMetre" />
      <MarketSliderRow setting="woolWardrobesPerAdultYear" />
      <MarketSliderRow setting="linenWardrobesPerAdultYear" />
      <MarketSliderRow setting="childWardrobeFactor" />
      <MarketSliderRow setting="poorWardrobeFactor" />
      <MarketSliderRow setting="undyedWoolWardrobeShare" />
      <MarketSliderRow setting="dyedLinenWardrobeShare" />
      <MarketSliderRow setting="sheepPerRuralPerson" />
      <MarketSelectRow setting="sheepTargetRange" modes={SHEEP_TARGET_RANGE_MODES} />
      <MarketSelectRow setting="woolHerdBalance" modes={WOOL_HERD_BALANCE_MODES} />
      <MarketSliderRow setting="woolHerdAdjustPerYear" />
      <MarketSliderRow setting="closedWoolHerdMargin" />
      <MarketSliderRow setting="closedWoolHerdFactorMin" />
      <MarketSliderRow setting="woadHectaresPerThousandPeople" />
      <MarketSliderRow setting="madderHectaresPerThousandPeople" />
      <MarketSliderRow setting="madderDyeShare" />
      <MarketSelectRow setting="livestockEraScaling" modes={LIVESTOCK_ERA_SCALING_MODES} />
      <MarketSelectRow
        setting="livestockEraFloor"
        modes={LIVESTOCK_ERA_FLOOR_MODES}
        disabled={marketSettings.livestockEraScaling === "fixed"}
      />
      <MarketSliderRow setting="grazingDryMatterIntakeShare" />
      <MarketSliderRow setting="sheepLiveWeightKg" />
      <MarketSliderRow setting="goatLiveWeightKg" />
      <MarketSliderRow setting="cattleLiveWeightKg" />
      <MarketSliderRow setting="horseLiveWeightKg" />
      <MarketSliderRow setting="horsePastureFeedShare" />
      <MarketSliderRow setting="camelLiveWeightKg" />
    </>
  );
};
