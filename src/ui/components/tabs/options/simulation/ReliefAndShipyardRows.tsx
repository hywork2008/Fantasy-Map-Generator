import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  FAMINE_RELIEF_BASE_COVER_LIMITS,
  getFamineReliefBaseCover,
  isBurgDefectionEnabled,
  isBurgUprisingsEnabled,
  isCrossBorderMigrationEnabled,
  setBurgDefectionEnabled,
  setBurgUprisingsEnabled,
  setCrossBorderMigrationEnabled,
  setFamineReliefBaseCover
} from "@/simulation/famineReliefSettings";
import {
  getShipwrightWageMultiple,
  getShipyardBuildPointsPerYear,
  getShipyardPaybackYears,
  isShipyardMaterialReachCheckEnabled,
  isShipyardNailsFirstEnabled,
  isShipyardViabilityCheckEnabled,
  SHIPWRIGHT_WAGE_MULTIPLE_LIMITS,
  SHIPYARD_BUILD_POINTS_LIMITS,
  SHIPYARD_PAYBACK_YEARS_LIMITS,
  setShipwrightWageMultiple,
  setShipyardBuildPointsPerYear,
  setShipyardMaterialReachCheckEnabled,
  setShipyardNailsFirstEnabled,
  setShipyardPaybackYears,
  setShipyardViabilityCheckEnabled
} from "@/simulation/shipyardBuildSettings";
import {
  getWarGoalPatience,
  getWarRearBurden,
  setWarGoalPatience,
  setWarRearBurden,
  WAR_GOAL_PATIENCE_LIMITS,
  WAR_REAR_BURDEN_LIMITS
} from "@/simulation/warStatusSettings";
import { StoredCheckboxRow, StoredSliderRow } from "./settingRows";

/** Famine relief, unrest, war burden and shipyards. */
export const ReliefAndShipyardRows = () => {
  const { t } = useTranslation();
  const [burgUprisings, setBurgUprisingsState] = useState(isBurgUprisingsEnabled);
  const [burgDefection, setBurgDefectionState] = useState(isBurgDefectionEnabled);
  return (
    <>
      <StoredSliderRow
        id="famineReliefBaseCover"
        limits={FAMINE_RELIEF_BASE_COVER_LIMITS}
        read={getFamineReliefBaseCover}
        write={setFamineReliefBaseCover}
      />
      <StoredCheckboxRow
        id="crossBorderMigration"
        read={isCrossBorderMigrationEnabled}
        write={setCrossBorderMigrationEnabled}
      />
      <tr data-tip={t("simulation.burgUprisingsTip")}>
        <td />
        <td>
          <label htmlFor="burgUprisings">{t("simulation.burgUprisings")}</label>
        </td>
        <td colSpan={2}>
          <input
            id="burgUprisings"
            type="checkbox"
            checked={burgUprisings}
            onChange={e => setBurgUprisingsState(setBurgUprisingsEnabled(e.target.checked))}
          />
        </td>
      </tr>
      <tr data-tip={t("simulation.burgDefectionTip")}>
        <td />
        <td>
          <label htmlFor="burgDefection">{t("simulation.burgDefection")}</label>
        </td>
        <td colSpan={2}>
          <input
            id="burgDefection"
            type="checkbox"
            checked={burgDefection}
            disabled={!burgUprisings}
            onChange={e => setBurgDefectionState(setBurgDefectionEnabled(e.target.checked))}
          />
        </td>
      </tr>
      <StoredSliderRow
        id="warGoalPatience"
        limits={WAR_GOAL_PATIENCE_LIMITS}
        read={getWarGoalPatience}
        write={setWarGoalPatience}
      />
      <StoredSliderRow
        id="warRearBurden"
        limits={WAR_REAR_BURDEN_LIMITS}
        read={getWarRearBurden}
        write={setWarRearBurden}
      />
      <StoredSliderRow
        id="shipyardBuildPointsPerYear"
        limits={SHIPYARD_BUILD_POINTS_LIMITS}
        read={getShipyardBuildPointsPerYear}
        write={setShipyardBuildPointsPerYear}
      />
      <StoredCheckboxRow
        id="shipyardViabilityCheck"
        read={isShipyardViabilityCheckEnabled}
        write={setShipyardViabilityCheckEnabled}
      />
      <StoredCheckboxRow
        id="shipyardMaterialReachCheck"
        read={isShipyardMaterialReachCheckEnabled}
        write={setShipyardMaterialReachCheckEnabled}
      />
      <StoredCheckboxRow
        id="shipyardNailsFirst"
        read={isShipyardNailsFirstEnabled}
        write={setShipyardNailsFirstEnabled}
      />
      <StoredSliderRow
        id="shipyardPaybackYears"
        limits={SHIPYARD_PAYBACK_YEARS_LIMITS}
        read={getShipyardPaybackYears}
        write={setShipyardPaybackYears}
      />
      <StoredSliderRow
        id="shipwrightWageMultiple"
        limits={SHIPWRIGHT_WAGE_MULTIPLE_LIMITS}
        read={getShipwrightWageMultiple}
        write={setShipwrightWageMultiple}
      />
    </>
  );
};
