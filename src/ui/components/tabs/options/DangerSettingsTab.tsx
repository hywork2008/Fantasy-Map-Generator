import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { setRequestedMapSetting } from "@/controllers/simulationSettings";
import { useAppPreferences } from "@/store/appPreferencesState";
import { useGenerationRequest } from "@/store/generationRequestState";
import { useMapSetting } from "@/store/mapOptionsState";
import { LockIconButton } from "@/ui/components/LockIconButton";

type RarityGroup = {
  headingKey: "rarity5" | "rarity4" | "rarity3" | "rarity12";
  rarityLabelKey: "rarityLabel5" | "rarityLabel4" | "rarityLabel3" | "rarityLabel12";
  minKey: "dangerRarity5Min" | "dangerRarity4Min" | "dangerRarity3Min" | "dangerRarity1Min";
  maxKey: "dangerRarity5Max" | "dangerRarity4Max" | "dangerRarity3Max" | "dangerRarity1Max";
  powerKey: "dangerRarity5Power" | "dangerRarity4Power" | "dangerRarity3Power" | "dangerRarity1Power";
  typeKey: "dangerRarity5Type" | "dangerRarity4Type" | "dangerRarity3Type" | "dangerRarity1Type";
  spawnMax: number;
};

const RARITY_GROUPS: RarityGroup[] = [
  {
    headingKey: "rarity5",
    rarityLabelKey: "rarityLabel5",
    minKey: "dangerRarity5Min",
    maxKey: "dangerRarity5Max",
    powerKey: "dangerRarity5Power",
    typeKey: "dangerRarity5Type",
    spawnMax: 100
  },
  {
    headingKey: "rarity4",
    rarityLabelKey: "rarityLabel4",
    minKey: "dangerRarity4Min",
    maxKey: "dangerRarity4Max",
    powerKey: "dangerRarity4Power",
    typeKey: "dangerRarity4Type",
    spawnMax: 100
  },
  {
    headingKey: "rarity3",
    rarityLabelKey: "rarityLabel3",
    minKey: "dangerRarity3Min",
    maxKey: "dangerRarity3Max",
    powerKey: "dangerRarity3Power",
    typeKey: "dangerRarity3Type",
    spawnMax: 100
  },
  {
    headingKey: "rarity12",
    rarityLabelKey: "rarityLabel12",
    minKey: "dangerRarity1Min",
    maxKey: "dangerRarity1Max",
    powerKey: "dangerRarity1Power",
    typeKey: "dangerRarity1Type",
    spawnMax: 1000
  }
];

export const DangerSettingsTab = () => {
  const { t } = useTranslation();
  const options = useGenerationRequest();
  const updateOption = options.setRequest;
  const dangerRenderingMode = useAppPreferences(state => state.dangerRenderingMode);
  const setPreference = useAppPreferences(state => state.setPreference);

  // The current map's switch (docs/plan/options-three-sections.md K3); changing it locks it, and the
  // request follows the lock (§6 2.).
  const dangerEnabled = useMapSetting("dangerEnabled");

  return (
    <div>
      <p data-tip={t("dangerSettings.headingTip")}>{t("dangerSettings.heading")}</p>
      <table>
        <tbody>
          <tr data-tip={t("dangerSettings.enableTip")}>
            <td>
              <LockIconButton id="dangerEnabled" />
            </td>
            <td>
              <label htmlFor="dangerEnabled">{t("dangerSettings.enable")}</label>
            </td>
            <td colSpan={2}>
              <input
                id="dangerEnabled"
                type="checkbox"
                checked={dangerEnabled}
                onChange={e => setRequestedMapSetting("dangerEnabled", e.target.checked, true)}
              />
            </td>
          </tr>
          <tr data-tip={t("dangerSettings.renderingTip")}>
            <td></td>
            <td>{t("dangerSettings.rendering")}</td>
            <td>
              <select
                id="dangerRenderingMode"
                value={dangerRenderingMode}
                onChange={e => {
                  const mode = e.target.value as "contour" | "choropleth";
                  setPreference("dangerRenderingMode", mode);
                  document.dispatchEvent(new CustomEvent("react-change-danger-rendering-mode"));
                }}
              >
                <option value="contour">{t("dangerSettings.renderingContour")}</option>
                <option value="choropleth">{t("dangerSettings.renderingHeatmap")}</option>
              </select>
            </td>
            <td></td>
          </tr>

          {RARITY_GROUPS.map(group => {
            const rarity = t(`dangerSettings.${group.rarityLabelKey}`);
            return (
              <Fragment key={group.headingKey}>
                <tr>
                  <td colSpan={4} style={{ fontWeight: "bold", paddingTop: "10px" }}>
                    {t(`dangerSettings.${group.headingKey}`)}
                  </td>
                </tr>
                <tr data-tip={t("dangerSettings.spawnCountTip", { rarity })}>
                  <td></td>
                  <td>{t("dangerSettings.spawnCount")}</td>
                  <td>
                    <span data-tip={t("dangerSettings.minSpawn")}>{t("common.min")}</span>
                    <input
                      className="paired"
                      type="number"
                      min="0"
                      max={group.spawnMax}
                      value={options[group.minKey]}
                      onChange={e => updateOption(group.minKey, Number(e.target.value))}
                    />
                    <span data-tip={t("dangerSettings.maxSpawn")}>{t("common.max")}</span>
                    <input
                      className="paired"
                      type="number"
                      min="0"
                      max={group.spawnMax}
                      value={options[group.maxKey]}
                      onChange={e => updateOption(group.maxKey, Number(e.target.value))}
                    />
                  </td>
                  <td></td>
                </tr>
                <tr data-tip={t("dangerSettings.powerTip", { rarity })}>
                  <td></td>
                  <td>{t("dangerSettings.power")}</td>
                  <td>
                    <input
                      type="number"
                      min="1"
                      max="1000"
                      value={options[group.powerKey]}
                      onChange={e => updateOption(group.powerKey, Number(e.target.value))}
                    />
                  </td>
                  <td></td>
                </tr>
                <tr data-tip={t("dangerSettings.typeNameTip", { rarity })}>
                  <td></td>
                  <td>{t("dangerSettings.typeName")}</td>
                  <td>
                    <input
                      type="text"
                      value={options[group.typeKey]}
                      onChange={e => updateOption(group.typeKey, e.target.value)}
                    />
                  </td>
                  <td></td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
