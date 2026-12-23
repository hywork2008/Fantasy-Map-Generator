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
import { goodInRole } from "@/simulation/regionGoodRoles";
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

/**
 * Draws the queued funerals' materials. The cells of one payer (a town's own cell, or the rural cells of one
 * market) draw each good together, in one draw and one payment, instead of a draw per cell and good: the
 * flush ran every simulated day over every cell with a death, about 3 s a simulated year on a world map
 * (docs/analytics/advance-time-perf-20261222.md §5). The wood drawn is shared out over the payer's cells by their
 * need, and each cell fells what the market could not give in its own forest.
 */
export function consumeFuneralMaterialsFromPending(
  pending: Record<number, FuneralMaterialDemand> = takePendingFuneralMaterials()
): number {
  const marketColumn = getMarketCellColumn();
  if (!marketColumn?.length) return 0;
  const wood = goodByNames(WOOD_NAMES);
  const stone = goodByNames(STONE_NAMES);
  const linen = goodByNames(LINEN_NAMES.map(name => goodInRole(name)));
  const incense = goodByNames(INCENSE_NAMES);
  const { pack } = getWorldContext();

  interface PayerDraw {
    market: Market;
    payer: StockDrawPayer;
    wood: number;
    stone: number;
    linen: number;
    incense: number;
    woodCells: { cellId: number; wood: number }[];
  }
  const draws = new Map<string, PayerDraw>();
  for (const [rawCellId, need] of Object.entries(pending)) {
    const cellId = Number(rawCellId);
    if (!Number.isInteger(cellId) || cellId < 0) continue;
    const marketId = marketColumn[cellId];
    if (!marketId) continue;
    const market = getMarketById(marketId);
    if (!market) continue;
    const burgId = pack.cells.burg?.[cellId] ?? 0;
    const burg = burgId ? pack.burgs?.[burgId] : undefined;
    const ownTown = Boolean(burg?.i && !burg.removed && burg.market === market.i);
    const key = ownTown ? `b${burgId}` : `m${market.i}`;
    let draw = draws.get(key);
    if (!draw) {
      const payer: StockDrawPayer = ownTown ? { kind: "burg", burgId } : { kind: "rural", market };
      draw = { market, payer, wood: 0, stone: 0, linen: 0, incense: 0, woodCells: [] };
      draws.set(key, draw);
    }
    const woodNeed = finitePositive(need.wood);
    draw.wood += woodNeed;
    draw.stone += finitePositive(need.stone);
    draw.linen += finitePositive(need.linen);
    draw.incense += finitePositive(need.incense ?? 0);
    if (woodNeed > 0) draw.woodCells.push({ cellId, wood: woodNeed });
  }

  let consumed = 0;
  for (const draw of draws.values()) {
    const woodFromMarket = debitStock(draw.market, wood, draw.wood, draw.payer);
    consumed += woodFromMarket;
    const share = draw.wood > 0 ? woodFromMarket / draw.wood : 0;
    for (const cell of draw.woodCells) consumed += harvestWood(cell.cellId, Math.max(0, cell.wood * (1 - share)));
    consumed += debitStock(draw.market, stone, draw.stone, draw.payer);
    consumed += debitStock(draw.market, linen, draw.linen, draw.payer);
    consumed += debitStock(draw.market, incense, draw.incense, draw.payer);
  }
  return consumed;
}

function finitePositive(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}
