/**
 * Debit Wood / Stone / Linen (Cloth fallback) from the local market for queued funerals.
 * Core funeral processing writes pending demand; this module is the Economy-side sink. Pyre and
 * coffin wood the market lacks is felled in the cell's own forest (docs/plan/farm-labour-calibration.md §23).
 * The households of the cell pay the market's buying price for what is drawn, and only what they can
 * afford is drawn: a town's households in its own cell, the market's rural households elsewhere
 * (docs/plan/market-stock-draw-payments.md §3.2).
 */

import { getGoods, getMarketById, getMarketCellColumn, getWorldContext } from "@/extensions/economy/economyContext";
import type { FuneralMaterialDemand } from "@/extensions/hostCore";
import { takePendingFuneralMaterials } from "@/extensions/hostCore";
import { harvestWood } from "./forestStock";
import { recordGoodFlow } from "./goodsBalanceLedger";
import type { Market } from "./marketTypes";
import { payForStockDraw, type StockDrawPayer } from "./stockDrawPayment";
import { setStock } from "./stockMoves";

const WOOD_NAMES = ["Wood"];
const STONE_NAMES = ["Stone"];
const LINEN_NAMES = ["Linen", "Cloth"];
const INCENSE_NAMES = ["Spices", "Resin"];

function goodByNames(names: readonly string[]): { i: number; name: string } | undefined {
  const goods = getGoods();
  for (const name of names) {
    const good = goods.find(candidate => candidate.name === name);
    if (good) return good;
  }
  return undefined;
}

function debitStock(
  market: Market,
  good: { i: number; name: string } | undefined,
  amount: number,
  payer: StockDrawPayer
): number {
  if (!good?.i || !(amount > 0) || !Number.isFinite(amount)) return 0;
  const goodId = good.i;
  const slot = market.goods[goodId];
  if (!slot) return 0;
  const taken = payForStockDraw(market, good, Math.min(Math.max(0, slot.stock), amount), payer, "funeral.goods");
  if (taken <= 0) return 0;
  setStock(slot, goodId, Math.max(0, slot.stock - taken), "funeral.goods");
  recordGoodFlow({ direction: "sink", category: "funeral", goodId, units: taken, marketId: market.i });
  return taken;
}

export function consumeFuneralMaterialsFromPending(
  pending: Record<number, FuneralMaterialDemand> = takePendingFuneralMaterials()
): number {
  const marketColumn = getMarketCellColumn();
  if (!marketColumn?.length) return 0;
  const wood = goodByNames(WOOD_NAMES);
  const stone = goodByNames(STONE_NAMES);
  const linen = goodByNames(LINEN_NAMES);
  const incense = goodByNames(INCENSE_NAMES);
  const { pack } = getWorldContext();
  let consumed = 0;

  for (const [rawCellId, need] of Object.entries(pending)) {
    const cellId = Number(rawCellId);
    if (!Number.isInteger(cellId) || cellId < 0) continue;
    const marketId = marketColumn[cellId];
    if (!marketId) continue;
    const market = getMarketById(marketId);
    if (!market) continue;
    const burgId = pack.cells.burg?.[cellId] ?? 0;
    const burg = burgId ? pack.burgs?.[burgId] : undefined;
    const payer: StockDrawPayer =
      burg?.i && !burg.removed && burg.market === market.i
        ? { kind: "burg", burgId: burg.i }
        : { kind: "rural", market };
    const woodFromMarket = debitStock(market, wood, need.wood, payer);
    consumed += woodFromMarket + harvestWood(cellId, Math.max(0, need.wood - woodFromMarket));
    consumed += debitStock(market, stone, need.stone, payer);
    consumed += debitStock(market, linen, need.linen, payer);
    consumed += debitStock(market, incense, need.incense ?? 0, payer);
  }
  return consumed;
}
