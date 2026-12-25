import { useTranslation } from "react-i18next";
import { setStoredMapSetting } from "@/controllers/simulationSettings";
import { useMapSetting } from "@/store/mapOptionsState";
import { LockIconButton } from "@/ui/components/LockIconButton";
import { MIN_CURRENCY_EXCHANGE_RATE } from "@/utils/currency";
import { HeadingRow } from "./settingRows";

/** Exchange rates between the coins. */
export const CurrencySettingsRows = () => {
  const { t } = useTranslation();
  const goldToSilverRate = useMapSetting("goldToSilverRate");
  const silverToCopperRate = useMapSetting("silverToCopperRate");

  const updateCurrencyRate = (key: "goldToSilverRate" | "silverToCopperRate", value: string) => {
    const rate = Number(value);
    if (!Number.isInteger(rate) || rate < MIN_CURRENCY_EXCHANGE_RATE) return;
    setStoredMapSetting(key, rate, true);
  };
  return (
    <>
      <HeadingRow id="currencyHeading" />
      <tr data-tip={t("simulation.goldToSilverTip")}>
        <td>
          <LockIconButton id="goldToSilverRate" value={String(goldToSilverRate)} />
        </td>
        <td>
          <label htmlFor="goldToSilverRate">{t("simulation.oneGoldPiece")}</label>
        </td>
        <td>
          ={" "}
          <input
            id="goldToSilverRate"
            type="number"
            min={MIN_CURRENCY_EXCHANGE_RATE}
            step="1"
            value={goldToSilverRate}
            onChange={e => updateCurrencyRate("goldToSilverRate", e.target.value)}
          />
        </td>
        <td>{t("simulation.silverPieces")}</td>
      </tr>
      <tr data-tip={t("simulation.silverToCopperTip")}>
        <td>
          <LockIconButton id="silverToCopperRate" value={String(silverToCopperRate)} />
        </td>
        <td>
          <label htmlFor="silverToCopperRate">{t("simulation.oneSilverPiece")}</label>
        </td>
        <td>
          ={" "}
          <input
            id="silverToCopperRate"
            type="number"
            min={MIN_CURRENCY_EXCHANGE_RATE}
            step="1"
            value={silverToCopperRate}
            onChange={e => updateCurrencyRate("silverToCopperRate", e.target.value)}
          />
        </td>
        <td>{t("simulation.copperPieces")}</td>
      </tr>
    </>
  );
};
