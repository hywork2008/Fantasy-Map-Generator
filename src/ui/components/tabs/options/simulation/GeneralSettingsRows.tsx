import { useState } from "react";
import { useTranslation } from "react-i18next";
import { setConflictAutonomy, setRequestedMapSetting, setStoredMapSetting } from "@/controllers/simulationSettings";
import {
  clampTechnologyDevelopmentSpeed,
  MAX_TECHNOLOGY_DEVELOPMENT_SPEED,
  MIN_TECHNOLOGY_DEVELOPMENT_SPEED
} from "@/generators/technologyDevelopmentSpeed";
import {
  clampTechnologyRequirementEase,
  MAX_TECHNOLOGY_REQUIREMENT_EASE,
  MIN_TECHNOLOGY_REQUIREMENT_EASE
} from "@/generators/technologyRequirementEase";
import {
  applyEconomyPreset,
  detectEconomyPreset,
  type EconomyPresetId,
  getEconomyPresetIds
} from "@/simulation/economyPresets";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import {
  ERRONEOUS_ABANDONMENT_RATE_LIMITS,
  getErroneousAbandonmentRate,
  isErroneousKnowledgeEnabled,
  setErroneousAbandonmentRate,
  setErroneousKnowledgeEnabled
} from "@/simulation/erroneousKnowledgeSettings";
import {
  SETTLEMENT_REBUILD_PEOPLE_MODES,
  SETTLEMENT_REBUILD_SHIPS_MODES,
  type SettlementRebuildPeopleMode,
  type SettlementRebuildShipsMode
} from "@/simulation/settlementRebuild";
import {
  areTechnologyArrivalsEnabled,
  getTechnologyArrivalYears,
  setTechnologyArrivalsEnabled,
  setTechnologyArrivalYears,
  TECHNOLOGY_ARRIVAL_YEARS_LIMITS
} from "@/simulation/technologyArrivalSettings";
import { useAppPreferences } from "@/store/appPreferencesState";
import { useGenerationRequest } from "@/store/generationRequestState";
import { useMapSetting, useMapValue } from "@/store/mapOptionsState";
import { LockIconButton } from "@/ui/components/LockIconButton";
import { SliderInput } from "@/ui/components/SliderInput";
import { lock } from "@/ui/helpers/domUtils";
import { normalizeConflictAutonomy } from "@/utils/conflictAutonomy";
import { useMarketSettings } from "./marketSettingsContext";
import { StoredCheckboxRow, StoredSliderRow } from "./settingRows";

/** Economy region and preset, population, wars and technology. */
export const GeneralSettingsRows = () => {
  const { t } = useTranslation();
  const { marketSettings, setMarketSettingsState } = useMarketSettings();
  // This browser's preferences (docs/plan/options-three-sections.md §3.1, K5c).
  const options = useAppPreferences();
  const requestedConflictAutonomy = useGenerationRequest(state => state.conflictAutonomy);
  const conflictAutonomy = normalizeConflictAutonomy(
    useMapValue(world => world.options?.conflictAutonomy) ?? requestedConflictAutonomy
  );
  const updateOption = options.setPreference;
  // Map values the time progression reads (docs/plan/options-three-sections.md K3): the fields show the map.
  const demographicBirthRate = useMapSetting("demographicBirthRate");
  const demographicChildMortalityRate = useMapSetting("demographicChildMortalityRate");
  const warFrequency = useMapSetting("warFrequency");
  const technologyDevelopmentSpeed = useMapSetting("technologyDevelopmentSpeed");
  const technologyRequirementEase = useMapSetting("technologyRequirementEase");

  const updateOptionAndLock = <K extends keyof Omit<typeof options, "setPreference" | "setPreferences">>(
    key: K,
    value: (typeof options)[K]
  ) => {
    updateOption(key, value);
    lock(key as string);
  };
  const economyRegionProfile = useMapValue(getEconomyRegionProfile);
  const activeEconomyPreset = detectEconomyPreset(marketSettings, economyRegionProfile);
  const [erroneousAbandonmentRate, setErroneousAbandonmentRateState] = useState(getErroneousAbandonmentRate);
  return (
    <>
      <tr data-tip={t("simulation.economyRegionTip")}>
        <td />
        <td>{t("generation.economyRegion")}</td>
        <td colSpan={2}>{t(`generation.economyRegions.${economyRegionProfile}`)}</td>
      </tr>
      <tr data-tip={t("simulation.economyPresetTip")}>
        <td />
        <td>
          <label htmlFor="economyPreset">{t("simulation.economyPreset")}</label>
        </td>
        <td colSpan={2}>
          <select
            id="economyPreset"
            value={activeEconomyPreset}
            onChange={e => {
              const id = e.target.value;
              if (id !== "custom") setMarketSettingsState(applyEconomyPreset(id as EconomyPresetId));
            }}
          >
            {getEconomyPresetIds(economyRegionProfile).map(id => (
              <option key={id} value={id}>
                {t(`simulation.economyPreset_${id}`)}
              </option>
            ))}
            {activeEconomyPreset === "custom" && <option value="custom">{t("simulation.economyPreset_custom")}</option>}
          </select>
        </td>
      </tr>
      <tr data-tip={t("simulation.baseBirthRateTip")}>
        <td>
          <LockIconButton id="demographicBirthRate" value={String(demographicBirthRate)} />
        </td>
        <td>{t("simulation.baseBirthRate")}</td>
        <td colSpan={2}>
          <SliderInput
            min="0.05"
            max="1.0"
            step="0.025"
            value={demographicBirthRate}
            onChange={v => setStoredMapSetting("demographicBirthRate", Number(v), true)}
          />
        </td>
      </tr>
      <tr data-tip={t("simulation.childMortalityTip")}>
        <td>
          <LockIconButton id="demographicChildMortalityRate" value={String(demographicChildMortalityRate)} />
        </td>
        <td>{t("simulation.childMortality")}</td>
        <td colSpan={2}>
          <SliderInput
            min="0"
            max="90"
            step="1"
            value={Math.round(demographicChildMortalityRate * 100)}
            onChange={v => setStoredMapSetting("demographicChildMortalityRate", Number(v) / 100, true)}
          />
        </td>
      </tr>
      <tr data-tip={t("simulation.conflictAutonomyTip")}>
        <td />
        <td>{t("simulation.conflictAutonomy")}</td>
        <td colSpan={2}>
          <label>
            <input
              type="radio"
              name="conflictAutonomy"
              value="autonomous"
              checked={conflictAutonomy === "autonomous"}
              onChange={e => setConflictAutonomy(e.target.value)}
            />{" "}
            {t("simulation.autonomous")}
          </label>{" "}
          <label>
            <input
              type="radio"
              name="conflictAutonomy"
              value="playerDirected"
              checked={conflictAutonomy === "playerDirected"}
              onChange={e => setConflictAutonomy(e.target.value)}
            />{" "}
            {t("simulation.playerDirected")}
          </label>{" "}
          <label>
            <input
              type="radio"
              name="conflictAutonomy"
              value="peace"
              checked={conflictAutonomy === "peace"}
              onChange={e => setConflictAutonomy(e.target.value)}
            />{" "}
            {t("simulation.peace")}
          </label>
        </td>
      </tr>
      <tr data-tip={t("simulation.settlementRebuildPeopleTip")}>
        <td>
          <LockIconButton id="settlementRebuildPeople" />
        </td>
        <td>
          <label htmlFor="settlementRebuildPeople">{t("simulation.settlementRebuildPeople")}</label>
        </td>
        <td colSpan={2}>
          <select
            id="settlementRebuildPeople"
            value={options.settlementRebuildPeople}
            onChange={e =>
              updateOptionAndLock("settlementRebuildPeople", e.target.value as SettlementRebuildPeopleMode)
            }
          >
            {SETTLEMENT_REBUILD_PEOPLE_MODES.map(mode => (
              <option key={mode} value={mode}>
                {t(`simulation.settlementRebuildPeople_${mode}`)}
              </option>
            ))}
          </select>
        </td>
      </tr>
      <tr data-tip={t("simulation.settlementRebuildShipsTip")}>
        <td>
          <LockIconButton id="settlementRebuildShips" />
        </td>
        <td>
          <label htmlFor="settlementRebuildShips">{t("simulation.settlementRebuildShips")}</label>
        </td>
        <td colSpan={2}>
          <select
            id="settlementRebuildShips"
            value={options.settlementRebuildShips}
            onChange={e => updateOptionAndLock("settlementRebuildShips", e.target.value as SettlementRebuildShipsMode)}
          >
            {SETTLEMENT_REBUILD_SHIPS_MODES.map(mode => (
              <option key={mode} value={mode}>
                {t(`simulation.settlementRebuildShips_${mode}`)}
              </option>
            ))}
          </select>
        </td>
      </tr>
      <tr data-tip={t("simulation.warFrequencyTip")}>
        <td>
          <LockIconButton id="warFrequency" />
        </td>
        <td>{t("simulation.warFrequency")}</td>
        <td colSpan={2}>
          <SliderInput
            min="0"
            max="3"
            step="0.1"
            value={warFrequency}
            onChange={v => setRequestedMapSetting("warFrequency", Number(v), true)}
          />
        </td>
      </tr>
      <tr data-tip={t("simulation.technologyDevelopmentSpeedTip")}>
        <td>
          <LockIconButton id="technologyDevelopmentSpeed" value={String(technologyDevelopmentSpeed)} />
        </td>
        <td>{t("simulation.technologyDevelopmentSpeed")}</td>
        <td colSpan={2}>
          <SliderInput
            min={MIN_TECHNOLOGY_DEVELOPMENT_SPEED}
            max={MAX_TECHNOLOGY_DEVELOPMENT_SPEED}
            step="1"
            value={technologyDevelopmentSpeed}
            onChange={v => setStoredMapSetting("technologyDevelopmentSpeed", clampTechnologyDevelopmentSpeed(v), true)}
          />
        </td>
      </tr>
      <tr data-tip={t("simulation.technologyRequirementEaseTip")}>
        <td>
          <LockIconButton id="technologyRequirementEase" value={String(technologyRequirementEase)} />
        </td>
        <td>{t("simulation.technologyRequirementEase")}</td>
        <td colSpan={2}>
          <SliderInput
            id="technologyRequirementEase"
            min={MIN_TECHNOLOGY_REQUIREMENT_EASE}
            max={MAX_TECHNOLOGY_REQUIREMENT_EASE}
            step="1"
            value={technologyRequirementEase}
            onChange={v => setStoredMapSetting("technologyRequirementEase", clampTechnologyRequirementEase(v), true)}
          />
        </td>
      </tr>
      <StoredCheckboxRow
        id="technologyArrivals"
        read={areTechnologyArrivalsEnabled}
        write={setTechnologyArrivalsEnabled}
      />
      <StoredSliderRow
        id="technologyArrivalYears"
        limits={TECHNOLOGY_ARRIVAL_YEARS_LIMITS}
        read={getTechnologyArrivalYears}
        write={setTechnologyArrivalYears}
      />
      <StoredCheckboxRow
        id="erroneousKnowledge"
        read={isErroneousKnowledgeEnabled}
        write={setErroneousKnowledgeEnabled}
      />
      <tr data-tip={t("simulation.erroneousAbandonmentRateTip")}>
        <td />
        <td>{t("simulation.erroneousAbandonmentRate")}</td>
        <td colSpan={2}>
          <SliderInput
            id="erroneousAbandonmentRate"
            min={ERRONEOUS_ABANDONMENT_RATE_LIMITS.min * 100}
            max={ERRONEOUS_ABANDONMENT_RATE_LIMITS.max * 100}
            step={ERRONEOUS_ABANDONMENT_RATE_LIMITS.step * 100}
            value={Math.round(erroneousAbandonmentRate * 100)}
            onChange={v => {
              const rate = Number(v) / 100;
              if (Number.isFinite(rate)) setErroneousAbandonmentRateState(setErroneousAbandonmentRate(rate));
            }}
          />
        </td>
      </tr>
    </>
  );
};
