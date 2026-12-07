import {
  getCaravans,
  getGoodCellColumn,
  getMarketById,
  getViewApi,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { Goods } from "@/extensions/economy/generators/goods-generator";
import i18n from "@/i18n";
import type { ExtensionMapPickHandler } from "@/types/extension-api";

const GOODS_CELL_ID = /^economy-goods-cell-(\d+)-(\d+)$/;
const GOODS_SOURCE_ID = /^economy-goods-source-(\d+)$/;
const MARKET_ID = /^economy-market-(?:area|center)-(\d+)(?:-\d+)?$/;
const CARAVAN_ID = /^economy-caravan-(\d+)(?:-.*)?$/;

export const economyMapPickHandler: ExtensionMapPickHandler = {
  formatPick(detail) {
    const caravanIdMatch = CARAVAN_ID.exec(detail.id);
    if (caravanIdMatch) {
      const caravanId = Number(caravanIdMatch[1]);
      const caravan = getCaravans().find(c => c.i === caravanId);
      if (caravan) {
        const fromMarket = caravan.sellerType === "market" ? getMarketById(caravan.seller) : undefined;
        const toMarket = caravan.buyerType === "market" ? getMarketById(caravan.buyer) : undefined;

        let fromName = i18n.t("extensions.economyPick.marketId", { id: caravan.seller });
        if (caravan.sellerType === "market" && fromMarket) {
          fromName = fromMarket.name ?? getWorldContext().pack.burgs[fromMarket.centerBurgId]?.name ?? fromName;
        } else if (caravan.sellerType === "burg") {
          fromName =
            getWorldContext().pack.burgs[caravan.seller]?.name ??
            i18n.t("extensions.economyPick.burgId", { id: caravan.seller });
        }

        let toName = i18n.t("extensions.economyPick.marketId", { id: caravan.buyer });
        if (caravan.buyerType === "market" && toMarket) {
          toName = toMarket.name ?? getWorldContext().pack.burgs[toMarket.centerBurgId]?.name ?? toName;
        } else if (caravan.buyerType === "burg") {
          toName =
            getWorldContext().pack.burgs[caravan.buyer]?.name ??
            i18n.t("extensions.economyPick.burgId", { id: caravan.buyer });
        }

        return i18n.t("extensions.economyPick.caravan", { from: fromName, to: toName });
      }
      return i18n.t("extensions.economyPick.tradeCaravan");
    }

    const goodsCell = GOODS_CELL_ID.exec(detail.id);
    if (goodsCell) return i18n.t("extensions.economyPick.good", { name: getGoodName(Number(goodsCell[2])) });

    const goodsSource = GOODS_SOURCE_ID.exec(detail.id);
    if (goodsSource) {
      const goodId = getGoodCellColumn()[Number(goodsSource[1])] ?? 0;
      return i18n.t("extensions.economyPick.good", { name: getGoodName(goodId) });
    }

    const marketId = getMarketId(detail.id);
    if (marketId !== null) return i18n.t("extensions.economyPick.market", { name: getMarketName(marketId) });
    return i18n.t("extensions.economyPick.economyObject");
  },

  selectPick(detail) {
    const caravanIdMatch = CARAVAN_ID.exec(detail.id);
    if (caravanIdMatch) {
      const caravanId = Number(caravanIdMatch[1]);
      const caravan = getCaravans().find(c => c.i === caravanId);
      if (caravan) {
        document.dispatchEvent(new CustomEvent("trade:showDetails", { detail: { caravan } }));
      }
      return;
    }

    if (GOODS_CELL_ID.test(detail.id) || GOODS_SOURCE_ID.test(detail.id)) {
      getViewApi().openDialog("goodsEditor");
      return;
    }

    const marketId = getMarketId(detail.id);
    if (marketId !== null) getViewApi().openDialog("marketOverview", { marketId });
  },

  getEntityKey(detail) {
    const marketId = getMarketId(detail.id);
    if (marketId !== null) return `market-${marketId}`;
    return detail.id;
  }
};

function getGoodName(goodId: number): string {
  return Goods.get(goodId)?.name ?? `Good ${goodId}`;
}

function getMarketId(id: string): number | null {
  const match = MARKET_ID.exec(id);
  return match ? Number(match[1]) : null;
}

function getMarketName(marketId: number): string {
  const market = getMarketById(marketId);
  if (!market) return `Market ${marketId}`;
  return market.name ?? getWorldContext().pack.burgs[market.centerBurgId]?.name ?? `Market ${marketId}`;
}
