import type React from "react";
import { useTranslation } from "react-i18next";
import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { setRequestedMapSetting } from "@/controllers/simulationSettings";
import {
  getInitialSettlementPatternPreset,
  heightmapLandmassThresholds,
  INITIAL_SETTLEMENT_PATTERN_PRESETS
} from "@/data";
import { isFantasyCulturesSet } from "@/data/raceCivicStance";
import { RiverPortLabRows } from "@/debug/riverPortLab/RiverPortLabRows";
import { applyClimateVariabilityToWorld } from "@/generators/climateVariabilityOptions";
import { SITE_BONUS_FULL_HABITABILITY_LIMITS } from "@/generators/siteSuitability";
import { useAppPreferences } from "@/store/appPreferencesState";
import { generationProgressStore, useGenerationProgressState } from "@/store/generationProgressState";
import { useGenerationRequest } from "@/store/generationRequestState";
import { editMapOptions, useMapSetting, useMapValue } from "@/store/mapOptionsState";
import { ECONOMY_REGION_PROFILES, SELECTABLE_ECONOMY_REGION_PROFILES } from "@/types/economyRegion";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import { IconButton } from "@/ui/components/IconButton";
import { LockIconButton } from "@/ui/components/LockIconButton";
import { SliderInput } from "@/ui/components/SliderInput";
import { openDialog } from "@/ui/dialogs/dialogService";
import { lock } from "@/ui/helpers/domUtils";
import { isValidCanvasDimension, MIN_CANVAS_HEIGHT, MIN_CANVAS_WIDTH } from "@/utils/canvasSize";
import { MAX_DEPTH_C, MAX_PERIOD_YEARS, MIN_PERIOD_YEARS } from "@/utils/climateVariability";
import {
  ISLET_LAND_CELL_CHOICES,
  normalizeMapScope,
  PROVINCE_SCOPE_MAX_CELLS,
  PROVINCE_SCOPE_MIN_CELLS
} from "@/utils/mapScope";
import { normalizeStartMoneyScale, START_MONEY_SCALE_LIMITS } from "@/utils/moneyScale";
export const GenerationSettingsTab: React.FC = () => {
  const { t } = useTranslation();
  // The next map's request (docs/plan/options-three-sections.md §3.1, K5c).
  const options = useGenerationRequest();
  const oceanCurrentRenderMode = useAppPreferences(state => state.oceanCurrentRenderMode);
  const setPreference = useAppPreferences(state => state.setPreference);
  // A map value since docs/plan/options-three-sections.md K4: the select edits the current map.
  const enclosureCalculationMode = useMapSetting("enclosureCalculationMode");
  // The current map's fantasy switches (docs/plan/options-sections.md §14): changing one locks it, and the
  // request follows the lock. The rows show while either the map or the request uses a fantasy set.
  const mapCulturesSet = useMapSetting("culturesSet");
  const fireSpiritsEnabled = useMapSetting("fireSpiritsEnabled");
  const gremlinsEnabled = useMapSetting("gremlinsEnabled");
  const isMapGenerationInProgress = useGenerationProgressState(state => state.isOpen);
  // Generation is merely paused for stage review (including the initial map's review
  // flow), not actively computing a stage — safe to redirect it to a new seed instead
  // of waiting for the whole thing to finish.
  const isGenerationPaused = useGenerationProgressState(state => state.isOpen && !state.isGenerating);
  const updateOption = options.setRequest;
  const usesPolityDensity = options.initialSettlementPattern !== "standard";
  const statesNumberLabel = usesPolityDensity ? t("generation.polityDensity") : t("generation.statesNumber");
  const statesNumberTooltip = usesPolityDensity ? t("generation.polityDensityTip") : t("generation.statesNumberTip");

  const updateOptionAndLock = <K extends keyof Omit<typeof options, "setRequest" | "setRequests">>(
    key: K,
    value: (typeof options)[K]
  ) => {
    updateOption(key, value);
    lock(key as string);
  };

  // Map values edited live (docs/plan/options-sections.md O3): the field shows the current map's value
  // and writes both the map and the request, which stays the default of the next map. The request is
  // shown only before a map exists or when the map predates the value.
  const mapNameValue = useMapValue(world => world.options?.mapName) || options.mapName;
  const yearValue = useMapValue(world => world.options?.year) ?? options.year;
  const eraValue = useMapValue(world => world.options?.era) ?? options.era;
  const historicalPeriodValue = useMapValue(world => world.options?.historicalPeriod) ?? options.historicalPeriod;
  const stateLabelsModeValue = useMapValue(world => world.options?.stateLabelsMode) ?? options.stateLabelsMode;
  const climate = {
    climateVariabilityStart:
      useMapValue(world => world.options?.climateVariability?.start) ?? options.climateVariabilityStart,
    climateVariabilityMode:
      useMapValue(world => world.options?.climateVariability?.mode) ?? options.climateVariabilityMode,
    climateVariabilityPeriodYears:
      useMapValue(world => world.options?.climateVariability?.periodYears) ?? options.climateVariabilityPeriodYears,
    climateVariabilityDepthC:
      useMapValue(world => world.options?.climateVariability?.depthC) ?? options.climateVariabilityDepthC,
    climateVariabilityVolcanicPerCentury:
      useMapValue(world => world.options?.climateVariability?.volcanicPerCentury) ??
      options.climateVariabilityVolcanicPerCentury
  };

  /** Climate variability also applies live to the generated map (start year stays the anchor). */
  const updateClimateVariability = <
    K extends
      | "climateVariabilityStart"
      | "climateVariabilityMode"
      | "climateVariabilityPeriodYears"
      | "climateVariabilityDepthC"
      | "climateVariabilityVolcanicPerCentury"
  >(
    key: K,
    value: (typeof options)[K]
  ) => {
    updateOptionAndLock(key, value);
    if (!worldContext.grid?.cells?.i?.length) return;
    // The map's other values stay; only the edited one changes.
    const next = { climateVariability: worldContext.options.climateVariability };
    applyClimateVariabilityToWorld(next, { ...climate, [key]: value }, simulationContext.currentYear);
    editMapOptions({ options: { climateVariability: next.climateVariability } });
    document.dispatchEvent(new CustomEvent("fmg:world-recalculate", { detail: { climate: true } }));
  };

  const handleMapSizeChange = () => {
    document.dispatchEvent(new CustomEvent("react-map-size-change"));
  };

  // While a generation is paused for stage review (including the initial map's own
  // review flow, which otherwise leaves no window to apply a custom seed without a
  // URL param), redirect the already-running pipeline instead of starting a second,
  // concurrent one. Once generation is fully idle, fall through to the normal
  // confirm-and-regenerate path used by the "New Map" button.
  const generateWithSeed = () => {
    if (isGenerationPaused) {
      generationProgressStore.getState().restartWithSeed(options.seed);
      return;
    }
    if (isMapGenerationInProgress) return;
    document.dispatchEvent(new CustomEvent("react-generate-map-with-seed", { detail: { seed: options.seed } }));
  };

  const updateCanvasDimension = (key: "mapWidth" | "mapHeight", value: string) => {
    const minimum = key === "mapWidth" ? MIN_CANVAS_WIDTH : MIN_CANVAS_HEIGHT;
    const dimension = Number(value);
    if (!isValidCanvasDimension(dimension, minimum)) {
      updateOption(key, options[key]);
      return;
    }

    updateOption(key, dimension);
    handleMapSizeChange();
  };

  const handleRestoreDefaultSize = () => {
    options.setRequests({ mapWidth: window.innerWidth, mapHeight: window.innerHeight });
    setTimeout(handleMapSizeChange, 0);
  };

  return (
    <div>
      <p data-tip={t("generation.headingTip")}>{t("generation.heading")}</p>
      <table id="generationSettingsTable">
        <tbody>
          <tr data-tip={t("generation.canvasSizeTip")}>
            <td>
              <IconButton
                data-tip={t("generation.restoreCanvasSize")}
                icon="icon-ccw"
                onClick={handleRestoreDefaultSize}
              />
            </td>
            <th>{t("generation.canvasSize")}</th>
            <td>
              <input
                id="mapWidthInput"
                className="paired"
                type="number"
                min={MIN_CANVAS_WIDTH}
                value={options.mapWidth}
                onChange={e => updateCanvasDimension("mapWidth", e.target.value)}
              />
              <span>x</span>
              <input
                id="mapHeightInput"
                className="paired"
                type="number"
                min={MIN_CANVAS_HEIGHT}
                value={options.mapHeight}
                onChange={e => updateCanvasDimension("mapHeight", e.target.value)}
              />
              <span>px</span>
            </td>
            <td></td>
          </tr>

          <tr data-tip={t("generation.mapSeedTip")}>
            <td>
              <i data-tip={t("generation.showSeedHistory")} id="optionsMapHistory" className="icon-hourglass-1"></i>
            </td>
            <th>{t("generation.mapSeed")}</th>
            <td>
              <input
                id="optionsSeed"
                className="long"
                type="number"
                min="1"
                max="999999999"
                step="1"
                value={options.seed}
                onChange={e => updateOption("seed", e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter" && (!isMapGenerationInProgress || isGenerationPaused)) {
                    generateWithSeed();
                  }
                }}
              />
              <IconButton
                data-tip={t("generation.generateWithSeed")}
                icon="icon-play"
                disabled={isMapGenerationInProgress && !isGenerationPaused}
                onClick={generateWithSeed}
              />
            </td>
            <td>
              <i data-tip={t("generation.copySeed")} id="optionsCopySeed" className="icon-docs"></i>
            </td>
          </tr>

          <tr data-tip={t("generation.pointsNumberTip")}>
            <td>
              <LockIconButton id="points" />
            </td>
            <th>{t("generation.pointsNumber")}</th>
            <td>
              <input
                type="range"
                min="1"
                max="13"
                value={options.points}
                onChange={e => updateOptionAndLock("points", Number(e.target.value))}
              />
            </td>
            <td>
              <output style={{ color: options.points === 4 ? "#053305" : "#dfdf12" }}>
                {options.points === 4 ? "10K" : `${options.points * 2.5}K`}
              </output>
            </td>
          </tr>

          <tr data-tip={t("generation.mapScopeTip")}>
            <td>
              <LockIconButton id="mapScope" />
            </td>
            <th>{t("generation.mapScope")}</th>
            <td colSpan={2}>
              <select
                value={options.mapScope}
                onChange={e => updateOptionAndLock("mapScope", normalizeMapScope(e.target.value))}
              >
                <option value="world">{t("generation.mapScopeWorld")}</option>
                <option value="province">{t("generation.mapScopeProvince")}</option>
                <option value="islet">{t("generation.mapScopeIslet")}</option>
              </select>
            </td>
          </tr>

          {options.mapScope === "province" && (
            <tr data-tip={t("generation.mapScopeCellsTip")}>
              <td>
                <LockIconButton id="mapScopeCells" />
              </td>
              <th>{t("generation.mapScopeCells")}</th>
              <td>
                <input
                  type="range"
                  min={PROVINCE_SCOPE_MIN_CELLS}
                  max={PROVINCE_SCOPE_MAX_CELLS}
                  step="50"
                  value={options.mapScopeCells}
                  onChange={e => updateOptionAndLock("mapScopeCells", Number(e.target.value))}
                />
              </td>
              <td>
                <output>{options.mapScopeCells}</output>
              </td>
            </tr>
          )}

          {import.meta.env.DEV && options.mapScope === "province" && <RiverPortLabRows />}

          {options.mapScope === "islet" && (
            <tr data-tip={t("generation.isletLandCellsTip")}>
              <td>
                <LockIconButton id="isletLandCells" />
              </td>
              <th>{t("generation.isletLandCells")}</th>
              <td colSpan={2}>
                <select
                  value={options.isletLandCells}
                  onChange={e => updateOptionAndLock("isletLandCells", Number(e.target.value))}
                >
                  <option value={0}>{t("generation.isletLandCellsRandom")}</option>
                  {ISLET_LAND_CELL_CHOICES.map(cells => (
                    <option key={cells} value={cells}>
                      {cells}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          )}

          <tr>
            <th colSpan={4}>{t("generation.sectionLandscape")}</th>
          </tr>
          <tr data-tip={t("generation.heightmapTip")}>
            <td>
              <LockIconButton id="template" />
            </td>
            <th>{t("generation.heightmap")}</th>
            <td
              id="templateInputContainer"
              className="pointer"
              onClick={() => document.dispatchEvent(new CustomEvent("react-open-template-selection"))}
            >
              {/* i18n-ignore: template id */}
              <span className="d-inline-block">{options.template || "highIsland"}</span>
              <input id="templateInput" type="hidden" value={options.template} readOnly />
            </td>
            <td></td>
          </tr>

          <tr data-tip={t("generation.randomHeightmapPoolTip")}>
            <td>
              <LockIconButton id="templateRandomization" />
            </td>
            <th>{t("generation.randomHeightmapPool")}</th>
            <td colSpan={2}>
              <select
                value={options.templateRandomization}
                onChange={e =>
                  updateOptionAndLock("templateRandomization", e.target.value as typeof options.templateRandomization)
                }
              >
                <option value="all">{t("generation.allTemplates")}</option>
                <option value="landRich">
                  {t("generation.landRich", { percent: heightmapLandmassThresholds.landRichMinimum })}
                </option>
                <option value="oceanRich">
                  {t("generation.oceanRich", { percent: 100 - heightmapLandmassThresholds.oceanRichMaximum })}
                </option>
              </select>
            </td>
          </tr>

          <tr>
            <th colSpan={4}>{t("generation.sectionClimate")}</th>
          </tr>
          <tr data-tip={t("generation.economyRegionTip")}>
            <td>
              <LockIconButton id="economyRegionProfile" />
            </td>
            <th>
              <label htmlFor="economyRegionProfile">{t("generation.economyRegion")}</label>
            </th>
            <td colSpan={2}>
              <select
                id="economyRegionProfile"
                value={options.economyRegionProfile}
                onChange={e =>
                  updateOptionAndLock("economyRegionProfile", e.target.value as typeof options.economyRegionProfile)
                }
              >
                {ECONOMY_REGION_PROFILES.filter(
                  // A request set outside this tab (a stored lock) still shows as what it is.
                  id => SELECTABLE_ECONOMY_REGION_PROFILES.includes(id) || id === options.economyRegionProfile
                ).map(id => (
                  <option key={id} value={id}>
                    {t(`generation.economyRegions.${id}`)}
                  </option>
                ))}
              </select>
            </td>
          </tr>
          <tr data-tip={t("generation.economyStartTip")}>
            <td>
              <LockIconButton id="economyStartMode" />
            </td>
            <th>
              <label htmlFor="economyStartMode">{t("generation.economyStart")}</label>
            </th>
            <td colSpan={2}>
              <select
                id="economyStartMode"
                value={options.economyStartMode}
                onChange={e =>
                  updateOptionAndLock("economyStartMode", e.target.value as typeof options.economyStartMode)
                }
              >
                <option value="provisioned">{t("generation.economyStartProvisioned")}</option>
                <option value="balanced">{t("generation.economyStartBalanced")}</option>
                <option value="subsistence">{t("generation.economyStartSubsistence")}</option>
              </select>
            </td>
          </tr>
          <tr data-tip={t("generation.startMoneyScaleTip")}>
            <td>
              <LockIconButton id="startMoneyScale" />
            </td>
            <th>{t("generation.startMoneyScale")}</th>
            <td colSpan={2}>
              <SliderInput
                min={String(START_MONEY_SCALE_LIMITS.min)}
                max={String(START_MONEY_SCALE_LIMITS.max)}
                step={String(START_MONEY_SCALE_LIMITS.step)}
                value={options.startMoneyScale}
                onChange={v => updateOptionAndLock("startMoneyScale", normalizeStartMoneyScale(Number(v)))}
              />
            </td>
          </tr>
          <tr data-tip={t("generation.biomeRegionTip")}>
            <td>
              <LockIconButton id="biomeRegionProfile" />
            </td>
            <th>
              <label htmlFor="biomeRegionProfile">{t("generation.biomeRegion")}</label>
            </th>
            <td colSpan={2}>
              <select
                id="biomeRegionProfile"
                name="biomeRegionProfile"
                value={options.biomeRegionProfile}
                onChange={e => {
                  options.setRequests({
                    biomeRegionProfile: e.target.value as typeof options.biomeRegionProfile
                  });
                  lock("biomeRegionProfile");
                  document.dispatchEvent(new CustomEvent("fmg:world-recalculate", { detail: { biomes: true } }));
                  // While paused for stage review, the visible map is a separate SVG preview
                  // (main.ts's renderGenerationReviewPreview) that only redraws on this event —
                  // fmg:world-recalculate's own render call targets the normal live map and is a
                  // no-op during that preview. A no-op when no review is paused (see main.ts's
                  // fmg:render-generation-review listener), so safe to always dispatch.
                  document.dispatchEvent(new CustomEvent("fmg:render-generation-review"));
                }}
              >
                <option value="global">{t("generation.biomeRegions.global")}</option>
                <option value="medievalEurope">{t("generation.biomeRegions.medievalEurope")}</option>
                <option value="mediterranean">{t("generation.biomeRegions.mediterranean")}</option>
                <option value="tropicalRiverBasin">{t("generation.biomeRegions.tropicalRiverBasin")}</option>
                <option value="mountainRealm">{t("generation.biomeRegions.mountainRealm")}</option>
              </select>
            </td>
          </tr>

          <tr data-tip={t("generation.volcanismChanceTip")}>
            <td>
              <LockIconButton id="volcanismChance" />
            </td>
            <th>{t("generation.volcanismChance")}</th>
            <td colSpan={2}>
              <SliderInput
                min="0"
                max="100"
                value={options.volcanismChance}
                onChange={v => updateOptionAndLock("volcanismChance", Number(v))}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.activeVolcanoChanceTip")}>
            <td>
              <LockIconButton id="volcanoActiveChance" />
            </td>
            <th>{t("generation.activeVolcanoChance")}</th>
            <td colSpan={2}>
              <SliderInput
                min="0"
                max="100"
                value={options.volcanoActiveChance}
                onChange={v => updateOptionAndLock("volcanoActiveChance", Number(v))}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.volcanicSoilStrengthTip")}>
            <td>
              <LockIconButton id="volcanicSoilStrength" />
            </td>
            <th>{t("generation.volcanicSoilStrength")}</th>
            <td colSpan={2}>
              <SliderInput
                min="0"
                max="100"
                value={options.volcanicSoilStrength}
                onChange={v => {
                  updateOptionAndLock("volcanicSoilStrength", Number(v));
                  document.dispatchEvent(new CustomEvent("fmg:world-recalculate", { detail: { biomes: true } }));
                  // See the Biome region handler above — needed while paused for stage review.
                  document.dispatchEvent(new CustomEvent("fmg:render-generation-review"));
                }}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.climateVariabilityStartTip")}>
            <td>
              <LockIconButton id="climateVariabilityStart" />
            </td>
            <th>
              <label htmlFor="climateVariabilityStart">{t("generation.climateVariabilityStart")}</label>
            </th>
            <td colSpan={2}>
              <select
                id="climateVariabilityStart"
                value={climate.climateVariabilityStart}
                onChange={e =>
                  updateClimateVariability(
                    "climateVariabilityStart",
                    e.target.value as typeof options.climateVariabilityStart
                  )
                }
              >
                <option value="off">{t("generation.climateVariabilityStarts.off")}</option>
                <option value="fromStart">{t("generation.climateVariabilityStarts.fromStart")}</option>
                <option value="later">{t("generation.climateVariabilityStarts.later")}</option>
              </select>
            </td>
          </tr>

          <tr data-tip={t("generation.climateVariabilityModeTip")}>
            <td>
              <LockIconButton id="climateVariabilityMode" />
            </td>
            <th>
              <label htmlFor="climateVariabilityMode">{t("generation.climateVariabilityMode")}</label>
            </th>
            <td colSpan={2}>
              <select
                id="climateVariabilityMode"
                value={climate.climateVariabilityMode}
                onChange={e =>
                  updateClimateVariability(
                    "climateVariabilityMode",
                    e.target.value as typeof options.climateVariabilityMode
                  )
                }
              >
                <option value="irregular">{t("generation.climateVariabilityModes.irregular")}</option>
                <option value="periodic">{t("generation.climateVariabilityModes.periodic")}</option>
              </select>
            </td>
          </tr>

          <tr data-tip={t("generation.climateVariabilityPeriodTip")}>
            <td>
              <LockIconButton id="climateVariabilityPeriodYears" />
            </td>
            <th>{t("generation.climateVariabilityPeriod")}</th>
            <td colSpan={2}>
              <SliderInput
                min={MIN_PERIOD_YEARS}
                max={MAX_PERIOD_YEARS}
                step={10}
                value={climate.climateVariabilityPeriodYears}
                onChange={v => updateClimateVariability("climateVariabilityPeriodYears", Number(v))}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.climateVariabilityDepthTip")}>
            <td>
              <LockIconButton id="climateVariabilityDepthC" />
            </td>
            <th>{t("generation.climateVariabilityDepth")}</th>
            <td colSpan={2}>
              <SliderInput
                min={0}
                max={MAX_DEPTH_C}
                step={0.1}
                value={climate.climateVariabilityDepthC}
                onChange={v => updateClimateVariability("climateVariabilityDepthC", Number(v))}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.climateVariabilityVolcanicTip")}>
            <td>
              <LockIconButton id="climateVariabilityVolcanicPerCentury" />
            </td>
            <th>{t("generation.climateVariabilityVolcanic")}</th>
            <td colSpan={2}>
              <SliderInput
                min={0}
                max={10}
                step={0.1}
                value={climate.climateVariabilityVolcanicPerCentury}
                onChange={v => updateClimateVariability("climateVariabilityVolcanicPerCentury", Number(v))}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.enclosureCalculationTip")}>
            <td>
              <LockIconButton id="enclosureCalculationMode" value={enclosureCalculationMode} />
            </td>
            <th>
              <label htmlFor="enclosureCalculationMode">{t("generation.enclosureCalculation")}</label>
            </th>
            <td colSpan={2}>
              <select
                id="enclosureCalculationMode"
                name="enclosureCalculationMode"
                value={enclosureCalculationMode}
                onChange={e => {
                  setRequestedMapSetting(
                    "enclosureCalculationMode",
                    e.target.value as typeof options.enclosureCalculationMode,
                    true
                  );
                  document.dispatchEvent(new CustomEvent("react-change-enclosure-calculation"));
                }}
              >
                <option value="oceanCurrents">{t("generation.enclosureOceanCurrents")}</option>
                <option value="oceanCurrentsAmbient">{t("generation.enclosureOceanCurrentsAmbient")}</option>
                <option value="radius">{t("generation.enclosureRadius")}</option>
              </select>
            </td>
          </tr>

          <tr data-tip={t("generation.oceanCurrentRenderingTip")}>
            <td></td>
            <th>
              <label htmlFor="oceanCurrentRenderMode">{t("generation.oceanCurrentRendering")}</label>
            </th>
            <td colSpan={2}>
              <select
                id="oceanCurrentRenderMode"
                name="oceanCurrentRenderMode"
                value={oceanCurrentRenderMode}
                onChange={e => {
                  setPreference("oceanCurrentRenderMode", e.target.value as typeof oceanCurrentRenderMode);
                  document.dispatchEvent(new CustomEvent("react-change-ocean-current-render-mode"));
                }}
              >
                <option value="path">{t("generation.oceanCurrentPath")}</option>
                <option value="intensity">{t("generation.oceanCurrentIntensity")}</option>
              </select>
            </td>
          </tr>

          <tr>
            <th colSpan={4}>{t("generation.sectionCultures")}</th>
          </tr>

          <tr data-tip={t("generation.culturesNumberTip")}>
            <td>
              <LockIconButton id="cultures" />
            </td>
            <th>{t("generation.culturesNumber")}</th>
            <td colSpan={2}>
              <input
                type="range"
                min="1"
                max="100"
                value={options.cultures}
                onChange={e => updateOptionAndLock("cultures", Number(e.target.value))}
              />
              <input
                type="number"
                min="1"
                max="100"
                value={options.cultures}
                onChange={e => updateOptionAndLock("cultures", Number(e.target.value))}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.culturesSetTip")}>
            <td>
              <LockIconButton id="culturesSet" />
            </td>
            <th>{t("generation.culturesSet")}</th>
            <td>
              <select
                id="culturesSet"
                value={options.culturesSet}
                onChange={e => {
                  updateOptionAndLock("culturesSet", e.target.value);
                  document.dispatchEvent(new CustomEvent("react-change-cultures-set"));
                }}
              >
                <option value="world" data-max="32">
                  {t("generation.culturesSets.world")}
                </option>
                <option value="european" data-max="15">
                  {t("generation.culturesSets.european")}
                </option>
                <option value="oriental" data-max="13">
                  {t("generation.culturesSets.oriental")}
                </option>
                <option value="english" data-max="10">
                  {t("generation.culturesSets.english")}
                </option>
                <option value="antique" data-max="10">
                  {t("generation.culturesSets.antique")}
                </option>
                <option value="highFantasy" data-max="19">
                  {t("generation.culturesSets.highFantasy")}
                </option>
                <option value="darkFantasy" data-max="36">
                  {t("generation.culturesSets.darkFantasy")}
                </option>
                <option value="random" data-max="100">
                  {t("generation.culturesSets.random")}
                </option>
              </select>
            </td>
            <td></td>
          </tr>

          {(isFantasyCulturesSet(options.culturesSet) || isFantasyCulturesSet(mapCulturesSet)) && (
            <>
              <tr data-tip={t("generation.fireSpiritsTip")}>
                <td>
                  <LockIconButton id="fireSpiritsEnabled" value={String(fireSpiritsEnabled)} />
                </td>
                <th>
                  <label htmlFor="fireSpiritsEnabled">{t("generation.fireSpirits")}</label>
                </th>
                <td colSpan={2}>
                  <input
                    id="fireSpiritsEnabled"
                    type="checkbox"
                    checked={fireSpiritsEnabled}
                    onChange={e => setRequestedMapSetting("fireSpiritsEnabled", e.target.checked, true)}
                  />
                </td>
              </tr>

              <tr data-tip={t("generation.gremlinsTip")}>
                <td>
                  <LockIconButton id="gremlinsEnabled" value={String(gremlinsEnabled)} />
                </td>
                <th>
                  <label htmlFor="gremlinsEnabled">{t("generation.gremlins")}</label>
                </th>
                <td colSpan={2}>
                  <input
                    id="gremlinsEnabled"
                    type="checkbox"
                    checked={gremlinsEnabled}
                    onChange={e => setRequestedMapSetting("gremlinsEnabled", e.target.checked, true)}
                  />
                </td>
              </tr>
            </>
          )}

          <tr data-tip={t("generation.raceSettingsTip")}>
            <td>
              <LockIconButton id="allowedRaceKeys" />
            </td>
            <th>{t("generation.raceSettings")}</th>
            <td colSpan={2}>
              <button type="button" className="button" onClick={() => openDialog("racePersonNames")}>
                <i className="icon-book" style={{ marginRight: "0.4em" }} />
                {t("common.configure")}
              </button>
            </td>
          </tr>

          <tr data-tip={t("generation.initialPopulationTip")}>
            <td>
              <LockIconButton id="initialPopulationSaturation" />
            </td>
            <th>{t("generation.initialPopulation")}</th>
            <td colSpan={2}>
              <SliderInput
                min="10"
                max="100"
                step="5"
                value={options.initialPopulationSaturation}
                onChange={v => updateOptionAndLock("initialPopulationSaturation", Number(v))}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.siteBonusFullHabitabilityTip")}>
            <td>
              <LockIconButton id="siteBonusFullHabitability" />
            </td>
            <th>{t("generation.siteBonusFullHabitability")}</th>
            <td colSpan={2}>
              <SliderInput
                min={String(SITE_BONUS_FULL_HABITABILITY_LIMITS.min)}
                max={String(SITE_BONUS_FULL_HABITABILITY_LIMITS.max)}
                step={String(SITE_BONUS_FULL_HABITABILITY_LIMITS.step)}
                value={options.siteBonusFullHabitability}
                onChange={v => updateOptionAndLock("siteBonusFullHabitability", Number(v))}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.settlementPatternTip")}>
            <td>
              <LockIconButton id="initialSettlementPattern" />
            </td>
            <th>{t("generation.settlementPattern")}</th>
            <td colSpan={2}>
              <select
                value={options.initialSettlementPattern}
                onChange={e => {
                  const initialSettlementPattern = e.target.value as typeof options.initialSettlementPattern;
                  const preset = getInitialSettlementPatternPreset(initialSettlementPattern);
                  options.setRequests({
                    initialSettlementPattern,
                    initialPopulationSaturation: preset.initialPopulationSaturation,
                    oikoumeneLandShare: preset.settledFootprint
                  });
                  // Persist pattern + linked oikoumene share together so reloads stay consistent.
                  lock("initialSettlementPattern");
                  lock("oikoumeneLandShare");
                  lock("initialPopulationSaturation");
                }}
              >
                {INITIAL_SETTLEMENT_PATTERN_PRESETS.map(preset => (
                  <option key={preset.id} value={preset.id}>
                    {t(`generation.settlementPatterns.${preset.id}`, { defaultValue: preset.label })}
                  </option>
                ))}
              </select>
            </td>
          </tr>

          <tr
            data-tip={t("generation.oikoumeneLandShareTip")}
            style={{
              display: options.initialSettlementPattern === "standard" ? "none" : undefined
            }}
          >
            <td>
              <LockIconButton id="oikoumeneLandShare" />
            </td>
            <th>{t("generation.oikoumeneLandShare")}</th>
            <td colSpan={2}>
              <SliderInput
                min="15"
                max="85"
                step="5"
                value={Math.round(options.oikoumeneLandShare * 100)}
                onChange={v => updateOptionAndLock("oikoumeneLandShare", Number(v) / 100)}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.burgsNumberTip")}>
            <td>
              <LockIconButton id="manors" />
            </td>
            <th>{t("generation.burgsNumber")}</th>
            <td>
              <input
                id="manorsInput"
                type="range"
                min="0"
                max="1000"
                step="1"
                value={options.manors}
                onChange={e => updateOptionAndLock("manors", Number(e.target.value))}
              />
            </td>
            <td>
              <output id="manorsOutput">{options.manors === 1000 ? t("common.auto") : options.manors}</output>
            </td>
          </tr>

          <tr>
            <th colSpan={4}>{t("generation.sectionRealms")}</th>
          </tr>
          <tr
            data-tip={t("generation.frontierStartModeTip")}
            style={{
              display: options.initialSettlementPattern === "frontier" ? undefined : "none"
            }}
          >
            <td>
              <LockIconButton id="frontierStartMode" />
            </td>
            <th>{t("generation.frontierStartMode")}</th>
            <td colSpan={2}>
              <select
                value={options.frontierStartMode}
                onChange={e =>
                  updateOptionAndLock("frontierStartMode", e.target.value as typeof options.frontierStartMode)
                }
              >
                <option value="landOrigin">{t("generation.frontierStartModes.landOrigin")}</option>
                <option value="seaborne">{t("generation.frontierStartModes.seaborne")}</option>
              </select>
            </td>
          </tr>

          <tr
            data-tip={t("generation.frontierPolitySpacingTip")}
            style={{
              display: options.initialSettlementPattern === "frontier" ? undefined : "none"
            }}
          >
            <td>
              <LockIconButton id="frontierPolitySpacing" />
            </td>
            <th>{t("generation.frontierPolitySpacing")}</th>
            <td colSpan={2}>
              <select
                value={options.frontierPolitySpacing}
                onChange={e =>
                  updateOptionAndLock("frontierPolitySpacing", e.target.value as typeof options.frontierPolitySpacing)
                }
              >
                <option value="dispersed">{t("generation.frontierPolitySpacings.dispersed")}</option>
                <option value="clustered">{t("generation.frontierPolitySpacings.clustered")}</option>
              </select>
            </td>
          </tr>

          <tr data-tip={t("generation.portCoastPlacementTip")}>
            <td>
              <LockIconButton id="portCoastPlacement" />
            </td>
            <th>{t("generation.portCoastPlacement")}</th>
            <td colSpan={2}>
              <select
                value={options.portCoastPlacement}
                onChange={e =>
                  updateOptionAndLock("portCoastPlacement", e.target.value as typeof options.portCoastPlacement)
                }
              >
                <option value="pinned">{t("generation.portCoastPlacements.pinned")}</option>
                <option value="drawn">{t("generation.portCoastPlacements.drawn")}</option>
              </select>
            </td>
          </tr>

          <tr data-tip={t("generation.harbourQuayScopeTip")}>
            <td>
              <LockIconButton id="harbourQuayScope" />
            </td>
            <th>{t("generation.harbourQuayScope")}</th>
            <td colSpan={2}>
              <select
                value={options.harbourQuayScope}
                onChange={e =>
                  updateOptionAndLock("harbourQuayScope", e.target.value as typeof options.harbourQuayScope)
                }
              >
                <option value="cellAndAdjacentWater">{t("generation.harbourQuayScopes.cellAndAdjacentWater")}</option>
                <option value="homeCell">{t("generation.harbourQuayScopes.homeCell")}</option>
              </select>
            </td>
          </tr>

          <tr
            data-tip={t("generation.initialPolityRealmSizeTip")}
            style={{
              display: options.initialSettlementPattern === "standard" ? "none" : undefined
            }}
          >
            <td>
              <LockIconButton id="initialPolityRealmSize" />
            </td>
            <th>{t("generation.initialPolityRealmSize")}</th>
            <td colSpan={2}>
              <SliderInput
                min="1"
                max="30"
                value={options.initialPolityRealmSize}
                onChange={v => updateOptionAndLock("initialPolityRealmSize", Number(v))}
              />
            </td>
          </tr>

          <tr data-tip={statesNumberTooltip}>
            <td>
              <LockIconButton id="statesNumber" />
            </td>
            <th>{statesNumberLabel}</th>
            <td colSpan={2}>
              <SliderInput
                min="0"
                max="100"
                value={options.statesNumber}
                onChange={v => updateOptionAndLock("statesNumber", Number(v))}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.sizeVarietyTip")}>
            <td>
              <LockIconButton id="sizeVariety" />
            </td>
            <th>{t("generation.sizeVariety")}</th>
            <td colSpan={2}>
              <SliderInput
                min="0"
                max="10"
                step="0.1"
                value={options.sizeVariety}
                onChange={v => updateOptionAndLock("sizeVariety", Number(v))}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.growthRateTip")}>
            <td>
              <LockIconButton id="growthRate" />
            </td>
            <th>{t("generation.growthRate")}</th>
            <td colSpan={2}>
              <SliderInput
                min="0.1"
                max="2"
                step="0.1"
                value={options.growthRate}
                onChange={v => updateOptionAndLock("growthRate", Number(v))}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.provincesRatioTip")}>
            <td>
              <LockIconButton id="provincesRatio" />
            </td>
            <th>{t("generation.provincesRatio")}</th>
            <td colSpan={2}>
              <SliderInput
                min="0"
                max="100"
                value={options.provincesRatio}
                onChange={v => updateOptionAndLock("provincesRatio", Number(v))}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.historyAttemptsTip")}>
            <td>
              <LockIconButton id="diplomacyHistoryAttempts" />
            </td>
            <th>{t("generation.historyAttempts")}</th>
            <td colSpan={2}>
              <SliderInput
                min="0"
                max="10"
                value={options.diplomacyHistoryAttempts}
                onChange={v => updateOptionAndLock("diplomacyHistoryAttempts", Number(v))}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.maxWarDisparityRatioEnabledTip")}>
            <td>
              <LockIconButton id="maxWarDisparityRatioEnabled" />
            </td>
            <th>
              <label htmlFor="maxWarDisparityRatioEnabled">{t("generation.maxWarDisparityRatioEnabled")}</label>
            </th>
            <td colSpan={2}>
              <input
                id="maxWarDisparityRatioEnabled"
                type="checkbox"
                checked={options.maxWarDisparityRatioEnabled}
                onChange={e => updateOptionAndLock("maxWarDisparityRatioEnabled", e.target.checked)}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.maxWarDisparityRatioTip")}>
            <td>
              <LockIconButton id="maxWarDisparityRatio" />
            </td>
            <th>{t("generation.maxWarDisparityRatio")}</th>
            <td colSpan={2}>
              <SliderInput
                min="1"
                max="20"
                step="0.5"
                value={options.maxWarDisparityRatio}
                disabled={!options.maxWarDisparityRatioEnabled}
                onChange={v => updateOptionAndLock("maxWarDisparityRatio", Number(v))}
              />
            </td>
          </tr>

          <tr data-tip={t("generation.religionsNumberTip")}>
            <td>
              <LockIconButton id="religionsNumber" />
            </td>
            <th>{t("generation.religionsNumber")}</th>
            <td colSpan={2}>
              <SliderInput
                id="religionsNumber"
                min="0"
                max="50"
                value={options.religionsNumber}
                onChange={v => updateOptionAndLock("religionsNumber", Number(v))}
              />
            </td>
          </tr>

          <tr>
            <th colSpan={4}>{t("generation.sectionFinish")}</th>
          </tr>
          <tr data-tip={t("generation.mapNameTip")}>
            <td>
              <LockIconButton id="mapName" value={mapNameValue} />
            </td>
            <th>{t("generation.mapName")}</th>
            <td>
              <input
                className="long"
                autoCorrect="off"
                spellCheck="false"
                type="text"
                value={mapNameValue}
                onChange={e => {
                  document.dispatchEvent(
                    new CustomEvent("react-change-map-name", { detail: { mapName: e.target.value } })
                  );
                }}
              />
            </td>
            <td>
              <i
                data-tip={t("generation.regenerateMapName")}
                className="icon-arrows-cw"
                onClick={() => {
                  if (!isMapGenerationInProgress) {
                    document.dispatchEvent(new CustomEvent("react-regenerate-map-name"));
                  }
                }}
              ></i>
            </td>
          </tr>

          <tr data-tip={t("generation.yearAndEraTip")}>
            <td>
              <LockIconButton id="year" value={String(yearValue)} />
            </td>
            <th>{t("generation.yearAndEra")}</th>
            <td>
              <input
                id="yearInput"
                type="number"
                step="1"
                className="paired"
                value={yearValue}
                onChange={e => {
                  document.dispatchEvent(
                    new CustomEvent("react-change-year", { detail: { year: Number(e.target.value) } })
                  );
                }}
              />
              <input
                autoCorrect="off"
                spellCheck="false"
                type="text"
                className="long"
                value={eraValue}
                onChange={e => {
                  document.dispatchEvent(new CustomEvent("react-change-era", { detail: { era: e.target.value } }));
                }}
              />
            </td>
            <td>
              <i
                data-tip={t("generation.regenerateEra")}
                className="icon-arrows-cw"
                onClick={() => {
                  if (!isMapGenerationInProgress) document.dispatchEvent(new CustomEvent("react-regenerate-era"));
                }}
              ></i>
            </td>
          </tr>

          <tr data-tip={t("generation.historicalPeriodTip")}>
            <td>
              <LockIconButton id="historicalPeriod" value={historicalPeriodValue} />
            </td>
            <th>{t("generation.historicalPeriod")}</th>
            <td>
              <select
                className="long"
                value={historicalPeriodValue}
                onChange={e => {
                  const period = e.target.value as HistoricalPeriod;
                  document.dispatchEvent(new CustomEvent("react-change-historical-period", { detail: { period } }));
                }}
              >
                <option value="classicalAntiquity">{t("generation.periods.classicalAntiquity")}</option>
                <option value="lateAntiquity">{t("generation.periods.lateAntiquity")}</option>
                <option value="earlyMedieval">{t("generation.periods.earlyMedieval")}</option>
                <option value="highMedieval">{t("generation.periods.highMedieval")}</option>
                <option value="lateMedieval">{t("generation.periods.lateMedieval")}</option>
                <option value="ageOfExploration">{t("generation.periods.ageOfExploration")}</option>
                {/* Era 3-8, matching the Technology Overview dialog's Era filter 1:1. */}
                <option value="maritimeEra">{t("generation.periods.maritimeEra")}</option>
                <option value="preIndustrialEra">{t("generation.periods.preIndustrialEra")}</option>
                <option value="steamEra">{t("generation.periods.steamEra")}</option>
                <option value="industrialChemistryEra">{t("generation.periods.industrialChemistryEra")}</option>
                <option value="petroleumEra">{t("generation.periods.petroleumEra")}</option>
                <option value="rocketryEra">{t("generation.periods.rocketryEra")}</option>
              </select>
            </td>
            <td></td>
          </tr>

          <tr data-tip={t("generation.forceIndustrialCulturesTip")}>
            <td>
              <LockIconButton id="forceIndustrialCultures" />
            </td>
            <th>
              <label htmlFor="forceIndustrialCultures">{t("generation.forceIndustrialCultures")}</label>
            </th>
            <td>
              <input
                id="forceIndustrialCultures"
                type="checkbox"
                checked={options.forceIndustrialCultures}
                onChange={event => updateOptionAndLock("forceIndustrialCultures", event.target.checked)}
              />
            </td>
            <td></td>
          </tr>

          <tr data-tip={t("generation.startFirearmsUnstockedTip")}>
            <td>
              <LockIconButton id="initialFirearmsUnstocked" />
            </td>
            <th>
              <label htmlFor="initialFirearmsUnstocked">{t("generation.startFirearmsUnstocked")}</label>
            </th>
            <td>
              <input
                id="initialFirearmsUnstocked"
                type="checkbox"
                checked={options.initialFirearmsUnstocked}
                onChange={event => updateOptionAndLock("initialFirearmsUnstocked", event.target.checked)}
              />
            </td>
            <td></td>
          </tr>

          <tr data-tip={t("generation.stateLabelsTip")}>
            <td>
              <LockIconButton id="stateLabelsMode" value={stateLabelsModeValue} />
            </td>
            <th>{t("generation.stateLabels")}</th>
            <td>
              <select
                value={stateLabelsModeValue}
                onChange={e => {
                  document.dispatchEvent(
                    new CustomEvent("react-change-state-labels-mode", { detail: { mode: e.target.value } })
                  );
                }}
              >
                <option value="auto">{t("generation.stateLabelsAuto")}</option>
                <option value="short">{t("generation.stateLabelsShort")}</option>
                <option value="full">{t("generation.stateLabelsFull")}</option>
              </select>
            </td>
            <td></td>
          </tr>

          <tr>
            <th colSpan={4}>{t("generation.sectionRural")}</th>
          </tr>
          <tr data-tip={t("generation.ironDepositsPerStateTip")}>
            <td>
              <LockIconButton id="ironDepositsPerState" />
            </td>
            <th>
              <label htmlFor="ironDepositsPerState">{t("generation.ironDepositsPerState")}</label>
            </th>
            <td colSpan={2}>
              <SliderInput
                id="ironDepositsPerState"
                min="0.3"
                max="0.8"
                step="0.05"
                value={options.ironDepositsPerState}
                onChange={value => updateOptionAndLock("ironDepositsPerState", Number(value))}
              />
            </td>
          </tr>
          <tr data-tip={t("generation.mineralDepositModeTip")}>
            <td>
              <LockIconButton id="mineralDepositMode" />
            </td>
            <th>
              <label htmlFor="mineralDepositMode">{t("generation.mineralDepositMode")}</label>
            </th>
            <td colSpan={2}>
              <select
                id="mineralDepositMode"
                name="mineralDepositMode"
                value={options.mineralDepositMode}
                onChange={e => {
                  options.setRequests({ mineralDepositMode: e.target.value as typeof options.mineralDepositMode });
                  lock("mineralDepositMode");
                }}
              >
                <option value="historical">{t("generation.mineralDepositModeHistorical")}</option>
                <option value="random">{t("generation.mineralDepositModeRandom")}</option>
              </select>
            </td>
          </tr>
          <tr data-tip={t("generation.faunaPopulationModelTip")}>
            <td>
              <LockIconButton id="ruralEcosystemDetail" />
            </td>
            <th>
              <label htmlFor="ruralEcosystemDetail">{t("generation.faunaPopulationModel")}</label>
            </th>
            <td colSpan={2}>
              <select
                id="ruralEcosystemDetail"
                name="ruralEcosystemDetail"
                value={options.ruralEcosystemDetail}
                onChange={e => {
                  options.setRequests({
                    ruralEcosystemDetail: e.target.value as typeof options.ruralEcosystemDetail
                  });
                  lock("ruralEcosystemDetail");
                }}
              >
                <option value="detailed">{t("generation.faunaDetailed")}</option>
                <option value="simplified">{t("generation.faunaSimplified")}</option>
              </select>
            </td>
          </tr>

          <tr data-tip={t("generation.winterSlaughterTip")}>
            <td>
              <LockIconButton id="winterLivestockSlaughter" />
            </td>
            <th>
              <label htmlFor="winterLivestockSlaughter">{t("generation.winterSlaughter")}</label>
            </th>
            <td colSpan={2}>
              <select
                id="winterLivestockSlaughter"
                name="winterLivestockSlaughter"
                value={options.winterLivestockSlaughter}
                onChange={e => {
                  options.setRequests({
                    winterLivestockSlaughter: e.target.value as typeof options.winterLivestockSlaughter
                  });
                  lock("winterLivestockSlaughter");
                }}
              >
                <option value="off">{t("generation.winterSlaughterOff")}</option>
                <option value="experimental-temperate">{t("generation.winterSlaughterExperimental")}</option>
              </select>
            </td>
          </tr>
          <tr>
            <th colSpan={4}>{t("generation.sectionRomanceDiversity")}</th>
          </tr>
          <tr data-tip={t("generation.romanceDiversityUpbringingTip")}>
            <td>
              <LockIconButton id="romanceDiversityUpbringing" />
            </td>
            <th>
              <label htmlFor="romanceDiversityUpbringing">{t("generation.romanceDiversityUpbringing")}</label>
            </th>
            <td colSpan={2}>
              <input
                type="checkbox"
                id="romanceDiversityUpbringing"
                checked={options.romanceDiversityUpbringing}
                onChange={e => updateOptionAndLock("romanceDiversityUpbringing", e.target.checked)}
              />
            </td>
          </tr>
          <tr data-tip={t("generation.romanceDiversityCommitmentTip")}>
            <td>
              <LockIconButton id="romanceDiversityCommitment" />
            </td>
            <th>
              <label htmlFor="romanceDiversityCommitment">{t("generation.romanceDiversityCommitment")}</label>
            </th>
            <td colSpan={2}>
              <input
                type="checkbox"
                id="romanceDiversityCommitment"
                checked={options.romanceDiversityCommitment}
                onChange={e => updateOptionAndLock("romanceDiversityCommitment", e.target.checked)}
              />
            </td>
          </tr>
          <tr data-tip={t("generation.romanceDiversitySkillsTip")}>
            <td>
              <LockIconButton id="romanceDiversitySkills" />
            </td>
            <th>
              <label htmlFor="romanceDiversitySkills">{t("generation.romanceDiversitySkills")}</label>
            </th>
            <td colSpan={2}>
              <input
                type="checkbox"
                id="romanceDiversitySkills"
                checked={options.romanceDiversitySkills}
                onChange={e => updateOptionAndLock("romanceDiversitySkills", e.target.checked)}
              />
            </td>
          </tr>
          <tr data-tip={t("generation.romanceDiversityUniqueOffsetTip")}>
            <td>
              <LockIconButton id="romanceDiversityUniqueOffset" />
            </td>
            <th>
              <label htmlFor="romanceDiversityUniqueOffset">{t("generation.romanceDiversityUniqueOffset")}</label>
            </th>
            <td colSpan={2}>
              <input
                type="checkbox"
                id="romanceDiversityUniqueOffset"
                checked={options.romanceDiversityUniqueOffset}
                onChange={e => updateOptionAndLock("romanceDiversityUniqueOffset", e.target.checked)}
              />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
};
