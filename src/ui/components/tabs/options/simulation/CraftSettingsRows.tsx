import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CONTAINER_REUSE_COST_LIMITS,
  getContainerReuseCost,
  setContainerReuseCost
} from "@/simulation/containerReuseSettings";
import {
  CRAFT_CREDIT_MONTHS_LIMITS,
  getCraftCreditMonths,
  setCraftCreditMonths
} from "@/simulation/craftCreditSettings";
import {
  CRAFT_EMPLOYMENT_SHARE_LIMITS,
  getCraftEmploymentShare,
  setCraftEmploymentShare
} from "@/simulation/craftSettings";
import {
  getHouseholdHoneyKilograms,
  HOUSEHOLD_HONEY_KG_LIMITS,
  setHouseholdHoneyKilograms
} from "@/simulation/householdHoneySettings";
import { TOWN_SURPLUS_SWEEP_MODES } from "@/simulation/marketSettings";
import {
  getRaisinStorageLoss,
  RAISIN_STORAGE_LOSS_LIMITS,
  setRaisinStorageLoss
} from "@/simulation/raisinStorageSettings";
import {
  getTownAlePoorLiters,
  getTownAleTaxedShare,
  getTreelessTownAleWoodland,
  setTownAlePoorLiters,
  setTownAleTaxedShare,
  setTreelessTownAleWoodland,
  TOWN_ALE_POOR_LITERS_LIMITS,
  TOWN_ALE_TAXED_SHARE_LIMITS,
  TREELESS_TOWN_ALE_WOODLAND_LIMITS
} from "@/simulation/townAleSettings";
import {
  CRAFT_SERVICE_RATIO_LIMITS,
  ECONOMY_SOURCE_ERAS,
  type EconomySourceEra,
  getCraftServiceRatio,
  getEconomySourceEra,
  setCraftServiceRatio,
  setEconomySourceEra
} from "@/simulation/townEmploymentSettings";
import { getTownMeadLiters, setTownMeadLiters, TOWN_MEAD_LITERS_LIMITS } from "@/simulation/townMeadSettings";
import { getTownSoapKilograms, setTownSoapKilograms, TOWN_SOAP_KG_LIMITS } from "@/simulation/townSoapSettings";
import { SliderInput } from "@/ui/components/SliderInput";
import { HeadingRow, MarketSelectRow, StoredSliderRow } from "./settingRows";

/** Town crafts, drinks and consumables. */
export const CraftSettingsRows = () => {
  const { t } = useTranslation();
  const [craftEmploymentShare, setCraftEmploymentShareState] = useState(getCraftEmploymentShare);
  const [economySourceEra, setEconomySourceEraState] = useState(getEconomySourceEra);
  const [treelessTownAleWoodland, setTreelessTownAleWoodlandState] = useState(getTreelessTownAleWoodland);
  const [townAleTaxedShare, setTownAleTaxedShareState] = useState(getTownAleTaxedShare);
  const [raisinStorageLoss, setRaisinStorageLossState] = useState(getRaisinStorageLoss);
  const [containerReuseCost, setContainerReuseCostState] = useState(getContainerReuseCost);
  return (
    <>
      <HeadingRow id="craftsHeading" />
      <tr data-tip={t("simulation.craftEmploymentShareTip")}>
        <td />
        <td>{t("simulation.craftEmploymentShare")}</td>
        <td colSpan={2}>
          <SliderInput
            id="craftEmploymentShare"
            min={CRAFT_EMPLOYMENT_SHARE_LIMITS.min * 100}
            max={CRAFT_EMPLOYMENT_SHARE_LIMITS.max * 100}
            step={CRAFT_EMPLOYMENT_SHARE_LIMITS.step * 100}
            value={Math.round(craftEmploymentShare * 100)}
            onChange={v => {
              const share = Number(v) / 100;
              if (Number.isFinite(share)) setCraftEmploymentShareState(setCraftEmploymentShare(share));
            }}
          />
        </td>
      </tr>
      <StoredSliderRow
        id="craftServiceRatio"
        limits={CRAFT_SERVICE_RATIO_LIMITS}
        read={getCraftServiceRatio}
        write={setCraftServiceRatio}
      />
      <tr data-tip={t("simulation.economySourceEraTip")}>
        <td />
        <td>
          <label htmlFor="economySourceEra">{t("simulation.economySourceEra")}</label>
        </td>
        <td colSpan={2}>
          <select
            id="economySourceEra"
            value={economySourceEra}
            onChange={e => setEconomySourceEraState(setEconomySourceEra(e.target.value as EconomySourceEra))}
          >
            {ECONOMY_SOURCE_ERAS.map(era => (
              <option key={era} value={era}>
                {t(`simulation.economySourceEra_${era}`)}
              </option>
            ))}
          </select>
        </td>
      </tr>
      <tr data-tip={t("simulation.treelessTownAleWoodlandTip")}>
        <td />
        <td>{t("simulation.treelessTownAleWoodland")}</td>
        <td colSpan={2}>
          <SliderInput
            id="treelessTownAleWoodland"
            min={TREELESS_TOWN_ALE_WOODLAND_LIMITS.min * 100}
            max={TREELESS_TOWN_ALE_WOODLAND_LIMITS.max * 100}
            step={TREELESS_TOWN_ALE_WOODLAND_LIMITS.step * 100}
            value={Math.round(treelessTownAleWoodland * 100)}
            onChange={v => {
              const share = Number(v) / 100;
              if (Number.isFinite(share)) setTreelessTownAleWoodlandState(setTreelessTownAleWoodland(share));
            }}
          />
        </td>
      </tr>
      <tr data-tip={t("simulation.townAleTaxedShareTip")}>
        <td />
        <td>{t("simulation.townAleTaxedShare")}</td>
        <td colSpan={2}>
          <SliderInput
            id="townAleTaxedShare"
            min={TOWN_ALE_TAXED_SHARE_LIMITS.min * 100}
            max={TOWN_ALE_TAXED_SHARE_LIMITS.max * 100}
            step={TOWN_ALE_TAXED_SHARE_LIMITS.step * 100}
            value={Math.round(townAleTaxedShare * 100)}
            onChange={v => {
              const share = Number(v) / 100;
              if (Number.isFinite(share)) setTownAleTaxedShareState(setTownAleTaxedShare(share));
            }}
          />
        </td>
      </tr>
      <StoredSliderRow
        id="townAlePoorLiters"
        limits={TOWN_ALE_POOR_LITERS_LIMITS}
        read={getTownAlePoorLiters}
        write={setTownAlePoorLiters}
      />
      <StoredSliderRow
        id="householdHoneyKilograms"
        limits={HOUSEHOLD_HONEY_KG_LIMITS}
        read={getHouseholdHoneyKilograms}
        write={setHouseholdHoneyKilograms}
      />
      <StoredSliderRow
        id="townMeadLiters"
        limits={TOWN_MEAD_LITERS_LIMITS}
        read={getTownMeadLiters}
        write={setTownMeadLiters}
      />
      <StoredSliderRow
        id="townSoapKilograms"
        limits={TOWN_SOAP_KG_LIMITS}
        read={getTownSoapKilograms}
        write={setTownSoapKilograms}
      />
      <StoredSliderRow
        id="craftCreditMonths"
        limits={CRAFT_CREDIT_MONTHS_LIMITS}
        read={getCraftCreditMonths}
        write={setCraftCreditMonths}
      />
      <MarketSelectRow setting="townSurplusSweep" modes={TOWN_SURPLUS_SWEEP_MODES} />
      <tr data-tip={t("simulation.raisinStorageLossTip")}>
        <td />
        <td>{t("simulation.raisinStorageLoss")}</td>
        <td colSpan={2}>
          <SliderInput
            id="raisinStorageLoss"
            min={RAISIN_STORAGE_LOSS_LIMITS.min * 100}
            max={RAISIN_STORAGE_LOSS_LIMITS.max * 100}
            step={RAISIN_STORAGE_LOSS_LIMITS.step * 100}
            value={Math.round(raisinStorageLoss * 1000) / 10}
            onChange={v => {
              const percent = Number(v);
              if (Number.isFinite(percent)) setRaisinStorageLossState(setRaisinStorageLoss(percent / 100));
            }}
          />
        </td>
      </tr>
      <tr data-tip={t("simulation.containerReuseCostTip")}>
        <td />
        <td>{t("simulation.containerReuseCost")}</td>
        <td colSpan={2}>
          <SliderInput
            id="containerReuseCost"
            min={CONTAINER_REUSE_COST_LIMITS.min * 100}
            max={CONTAINER_REUSE_COST_LIMITS.max * 100}
            step={CONTAINER_REUSE_COST_LIMITS.step * 100}
            value={Math.round(containerReuseCost * 100)}
            onChange={v => {
              const share = Number(v) / 100;
              if (Number.isFinite(share)) setContainerReuseCostState(setContainerReuseCost(share));
            }}
          />
        </td>
      </tr>
    </>
  );
};
