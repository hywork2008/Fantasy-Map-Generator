import type React from "react";
import { useTranslation } from "react-i18next";
import { ByproductTradeRows } from "./simulation/ByproductTradeRows";
import { CraftLaborAndByproductRows } from "./simulation/CraftLaborAndByproductRows";
import { CraftSettingsRows } from "./simulation/CraftSettingsRows";
import { CurrencySettingsRows } from "./simulation/CurrencySettingsRows";
import { FuelAndDairyRows } from "./simulation/FuelAndDairyRows";
import { GeneralSettingsRows } from "./simulation/GeneralSettingsRows";
import { GrainTradeAndHiringRows } from "./simulation/GrainTradeAndHiringRows";
import { HouseholdGoodsRows } from "./simulation/HouseholdGoodsRows";
import { MerchantAndGuildRows } from "./simulation/MerchantAndGuildRows";
import { MillAndMerchantOrderRows } from "./simulation/MillAndMerchantOrderRows";
import { MarketSettingsProvider } from "./simulation/marketSettingsContext";
import { ReliefAndShipyardRows } from "./simulation/ReliefAndShipyardRows";
import { SaltAndFeedRows } from "./simulation/SaltAndFeedRows";
import { StapleGuildAndCandleRows } from "./simulation/StapleGuildAndCandleRows";
import { SystemSettingsRows } from "./simulation/SystemSettingsRows";
import { TextileAndLivestockRows } from "./simulation/TextileAndLivestockRows";

export const SimulationSettingsTab: React.FC = () => {
  const { t } = useTranslation();
  return (
    <div>
      <p data-tip={t("simulation.headingTip")}>{t("simulation.heading")}</p>
      <MarketSettingsProvider>
        <table>
          <tbody>
            <GeneralSettingsRows />
            <CurrencySettingsRows />
            <MerchantAndGuildRows />
            <GrainTradeAndHiringRows />
            <HouseholdGoodsRows />
            <SaltAndFeedRows />
            <CraftLaborAndByproductRows />
            <ReliefAndShipyardRows />
            <ByproductTradeRows />
            <MillAndMerchantOrderRows />
            <FuelAndDairyRows />
            <TextileAndLivestockRows />
            <StapleGuildAndCandleRows />
            <CraftSettingsRows />
            <SystemSettingsRows />
          </tbody>
        </table>
      </MarketSettingsProvider>
    </div>
  );
};
