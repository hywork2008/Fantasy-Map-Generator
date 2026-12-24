import { useTranslation } from "react-i18next";
import { setStoredMapSetting } from "@/controllers/simulationSettings";
import { useAppPreferences } from "@/store/appPreferencesState";
import { useMapSetting } from "@/store/mapOptionsState";
import { LockIconButton } from "@/ui/components/LockIconButton";
import { HeadingRow } from "./settingRows";

/** Switches of the simulation systems. */
export const SystemSettingsRows = () => {
  const { t } = useTranslation();
  // This browser's preferences (docs/plan/options-three-sections.md §3.1, K5c).
  const options = useAppPreferences();
  const updateOption = options.setPreference;
  const simDemographics = useMapSetting("simDemographics");
  const simManpower = useMapSetting("simManpower");
  const ruralUrbanMigration = useMapSetting("ruralUrbanMigration");
  const simMilitaryRecovery = useMapSetting("simMilitaryRecovery");
  const recruitQualityEnabled = useMapSetting("recruitQualityEnabled");
  const femaleLevyEnabled = useMapSetting("femaleLevyEnabled");
  return (
    <>
      <HeadingRow id="systemsHeading" />
      <tr data-tip={t("simulation.demographicsTip")}>
        <td>
          <LockIconButton id="simDemographics" value={String(simDemographics)} />
        </td>
        <td>
          <label htmlFor="simDemographics">{t("simulation.demographics")}</label>
        </td>
        <td colSpan={2}>
          <input
            id="simDemographics"
            type="checkbox"
            checked={simDemographics}
            onChange={e => setStoredMapSetting("simDemographics", e.target.checked)}
          />
        </td>
      </tr>
      <tr data-tip={t("simulation.dayRollbackTip")}>
        <td />
        <td>
          <label htmlFor="simDayRollback">{t("simulation.dayRollback")}</label>
        </td>
        <td colSpan={2}>
          <input
            id="simDayRollback"
            type="checkbox"
            checked={options.simDayRollback}
            onChange={e => updateOption("simDayRollback", e.target.checked)}
          />
        </td>
      </tr>
      <tr data-tip={t("simulation.manpowerLedgerTip")}>
        <td>
          <LockIconButton id="simManpower" value={String(simManpower)} />
        </td>
        <td>
          <label htmlFor="simManpower">{t("simulation.manpowerLedger")}</label>
        </td>
        <td colSpan={2}>
          <input
            id="simManpower"
            type="checkbox"
            checked={simManpower}
            onChange={e => setStoredMapSetting("simManpower", e.target.checked)}
          />
        </td>
      </tr>
      <tr data-tip={t("simulation.settlementGrowthTip")}>
        <td>
          <LockIconButton id="ruralUrbanMigration" value={String(ruralUrbanMigration)} />
        </td>
        <td>
          <label htmlFor="ruralUrbanMigration">{t("simulation.settlementGrowth")}</label>
        </td>
        <td colSpan={2}>
          <select
            id="ruralUrbanMigration"
            value={ruralUrbanMigration}
            onChange={e => setStoredMapSetting("ruralUrbanMigration", e.target.value as "independent" | "megacity")}
          >
            <option value="independent">{t("simulation.growthIndependent")}</option>
            <option value="megacity">{t("simulation.growthMegacity")}</option>
          </select>
        </td>
      </tr>
      <tr data-tip={t("simulation.militaryRecoveryTip")}>
        <td>
          <LockIconButton id="simMilitaryRecovery" value={String(simMilitaryRecovery)} />
        </td>
        <td>
          <label htmlFor="simMilitaryRecovery">{t("simulation.militaryRecovery")}</label>
        </td>
        <td colSpan={2}>
          <input
            id="simMilitaryRecovery"
            type="checkbox"
            checked={simMilitaryRecovery}
            onChange={e => setStoredMapSetting("simMilitaryRecovery", e.target.checked)}
          />
        </td>
      </tr>
      <tr data-tip={t("simulation.recruitQualityTip")}>
        <td>
          <LockIconButton id="recruitQualityEnabled" value={String(recruitQualityEnabled)} />
        </td>
        <td>
          <label htmlFor="recruitQualityEnabled">{t("simulation.recruitQuality")}</label>
        </td>
        <td colSpan={2}>
          <input
            id="recruitQualityEnabled"
            type="checkbox"
            checked={recruitQualityEnabled}
            onChange={e => setStoredMapSetting("recruitQualityEnabled", e.target.checked)}
          />
        </td>
      </tr>
      <tr data-tip={t("simulation.femaleLevyTip")}>
        <td>
          <LockIconButton id="femaleLevyEnabled" value={String(femaleLevyEnabled)} />
        </td>
        <td>
          <label htmlFor="femaleLevyEnabled">{t("simulation.femaleLevy")}</label>
        </td>
        <td colSpan={2}>
          <input
            id="femaleLevyEnabled"
            type="checkbox"
            checked={femaleLevyEnabled}
            onChange={e => setStoredMapSetting("femaleLevyEnabled", e.target.checked)}
          />
        </td>
      </tr>
    </>
  );
};
