/**
 * Forest tar kilns (docs/plan/forest-tar-kilns.md). Pine tar was burned by peasants in the pine
 * forest, not by town workshops: Finnish tar was a peasant industry, a farm burning a few dozen
 * barrels a year at most. The market's rural people living in pine forest fell the wood on their
 * own land, burn it and sell the tar into the market, only as far as the market's stock wants and
 * the rope makers, shipwrights and cartwrights draw. Where a market has kilns, its towns do not make
 * Tar; elsewhere they keep making it from Wood or Resin.
 */

import { getStrategicProcurementOrders } from "@/extensions/economy/context/trade";
import { getGoods, getMarketCellColumn, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { canopyForKey } from "@/generators/biomeAttributes";
import { getMarketSettings } from "@/simulation/marketSettings";
import { canopyKey } from "@/types/biomeAttributes";
import type { PackedGraph } from "@/types/PackedGraph";
import type { BiomesData } from "@/types/WorldState";
import { postMarketCash } from "./accounts";
import { getCalibratedMonthlyLots } from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { getFellableWood, harvestWood } from "./forestStock";
import { isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { creditRuralHouseholdWealth } from "./householdWealth";
import type { Market } from "./marketTypes";
import { MerchantYardMaterials } from "./merchantYardMaterials";
import { postStock } from "./stockMoves";
import { getStrategicProductionDemandByGood } from "./strategicProductionDemand";
import { TransportAssetOrders } from "./transportAssetOrders";
import { TAR_WOOD_PER_LOT } from "./woodRecipeContracts";

/**
 * People of one farm household burning tar. Kept apart from the bedding household size
 * (textileHouseholdPolicy.ts) so a change there does not move the kilns' cap.
 */
export const TAR_KILN_HOUSEHOLD_SIZE = 5;
/** Share of a forest cell's fellable wood the kilns may cut in one month, as for rural Wood and the glasshouses. */
const TAR_KILN_MONTHLY_FELLING_SHARE = 0.01;
const TAR_DRAW_SMOOTHING = 0.5;
/** Pine share of a forest canopy: conifer stands are pine, mixed stands half. */
const PINE_SHARE_BY_CANOPY: Readonly<Record<string, number>> = { conifer: 1, mixed: 0.5 };

export interface ForestTarKilnLedger {
  /** Tar drawn from the market since the last settlement. */
  drawThisMonth: number;
  /** Running monthly Tar draw. */
  monthlyDraw: number;
  /** Most tar the market's pine-forest farms could burn in a month. */
  capacityLots: number;
  /** Tar burned at the last settlement, barrels. */
  lots: number;
  /** Wood felled at the last settlement, Wood units. */
  woodFelled: number;
  cumulativeLots: number;
  cumulativeWoodFelled: number;
}

function ledgerOf(market: Market): ForestTarKilnLedger {
  market.forestTarKilns ??= {
    drawThisMonth: 0,
    monthlyDraw: 0,
    capacityLots: 0,
    lots: 0,
    woodFelled: 0,
    cumulativeLots: 0,
    cumulativeWoodFelled: 0
  };
  return market.forestTarKilns;
}

/** Whether this market's own tar kilns supply its Tar, so its towns do not make it. */
export function hasForestTarKilns(market: Market | undefined): boolean {
  return (market?.forestTarKilns?.capacityLots ?? 0) > 0 && getMarketSettings().forestTarKilns === "on";
}

/** Counts Tar drawn from the market for ropes, ships, river craft and trade; called from the goods-flow ledger. */
export function recordTarDraw(market: Market, units: number): void {
  if (!(units > 0)) return;
  const ledger = ledgerOf(market);
  ledger.drawThisMonth = rn(ledger.drawThisMonth + units, 4);
}

/**
 * Pine share of a cell's forest, from its canopy; a saved map without the canopy layer reads it
 * from the biome key. Broadleaf forest and land without forest burn no tar.
 */
export function getPineShare(
  cells: Pick<PackedGraph["cells"], "canopy" | "biomeCode">,
  biomesData: Pick<BiomesData, "keys" | "tags">,
  cellId: number
): number {
  if (cells.canopy) return PINE_SHARE_BY_CANOPY[canopyKey(cells.canopy[cellId])] ?? 0;
  const code = cells.biomeCode[cellId];
  if (!biomesData.tags?.[code]?.includes("forest")) return 0;
  return PINE_SHARE_BY_CANOPY[canopyForKey(biomesData.keys?.[code])] ?? 0;
}

/** Barrels the pine-forest farms can burn in a month: their households' yearly tar, and the wood they may fell. */
export function getTarKilnCapacity(pinePeople: number, barrelsPerHousehold: number, fellableWood: number): number {
  const households = Math.max(0, pinePeople) / TAR_KILN_HOUSEHOLD_SIZE;
  return Math.max(0, Math.min((households * Math.max(0, barrelsPerHousehold)) / 12, fellableWood / TAR_WOOD_PER_LOT));
}

/**
 * Barrels the kilns burn: up to the stock target, plus the river craft's shortfall (already net of
 * the stock), within the kilns' capacity and what the market's treasury can pay.
 */
export function getForestTarLots(args: {
  capacityLots: number;
  targetStock: number;
  stock: number;
  transportShortfall: number;
  treasury: number;
  tarPrice: number;
}): number {
  if (!(args.tarPrice > 0)) return 0;
  const wanted = Math.max(0, args.targetStock - Math.max(0, args.stock)) + Math.max(0, args.transportShortfall);
  return Math.max(0, Math.min(args.capacityLots, wanted, Math.max(0, args.treasury) / args.tarPrice));
}

/** Monthly tar burning of every market. */
export function settleForestTarKilns(): void {
  const world = getWorldContext();
  const cells = world.pack.cells;
  const tar = getGoods().find(good => good.name === "Tar" && isGoodEnabled(good));
  const markets = getMarkets();
  const settings = getMarketSettings();
  for (const market of markets) {
    const ledger = market.forestTarKilns;
    if (!ledger) continue;
    ledger.monthlyDraw = rn(
      ledger.monthlyDraw * (1 - TAR_DRAW_SMOOTHING) + ledger.drawThisMonth * TAR_DRAW_SMOOTHING,
      4
    );
    ledger.drawThisMonth = 0;
    ledger.lots = 0;
    ledger.woodFelled = 0;
    ledger.capacityLots = 0;
  }
  if (settings.forestTarKilns !== "on" || !tar || !cells?.i?.length) return;

  const rate = Math.max(1, world.populationRate ?? 1);
  const column = getMarketCellColumn();
  const pineCellsByMarket = new Map<number, { cellId: number; fellable: number }[]>();
  const pinePeopleByMarket = new Map<number, number>();
  for (const cellId of cells.i) {
    if (cells.h[cellId] < 20) continue;
    const pine = getPineShare(cells, world.biomesData, cellId);
    if (!(pine > 0)) continue;
    const people = Math.max(0, cells.pop[cellId] ?? 0) * rate * pine;
    const fellable = getFellableWood(cellId) * TAR_KILN_MONTHLY_FELLING_SHARE * pine;
    if (!(people > 0) || !(fellable > 0)) continue;
    const marketId = column[cellId];
    pinePeopleByMarket.set(marketId, (pinePeopleByMarket.get(marketId) ?? 0) + people);
    const list = pineCellsByMarket.get(marketId) ?? [];
    list.push({ cellId, fellable });
    pineCellsByMarket.set(marketId, list);
  }
  const townPoints = new Map<number, number>();
  for (const burg of world.pack.burgs) {
    if (!burg?.i || burg.removed || !burg.market) continue;
    townPoints.set(burg.market, (townPoints.get(burg.market) ?? 0) + Math.max(0, burg.population ?? 0));
  }
  const procurementOrders = getStrategicProcurementOrders();

  for (const market of markets) {
    const forest = pineCellsByMarket.get(market.i);
    const treasury = market.marketTreasury;
    // The tar is paid to the farm households; a market without them has no kilns.
    if (!forest?.length || !treasury || !market.foodLedger) continue;
    const ledger = ledgerOf(market);
    const fellable = forest.reduce((sum, cell) => sum + cell.fellable, 0);
    ledger.capacityLots = rn(
      getTarKilnCapacity(pinePeopleByMarket.get(market.i) ?? 0, settings.tarKilnBarrelsPerHousehold, fellable),
      4
    );
    if (!(ledger.capacityLots > 0)) continue;

    const row = market.goods[tar.i] ?? { stock: 0, price: tar.value };
    const tarPrice = Math.max(0, row.price ?? tar.value);
    const floor = getCalibratedMonthlyLots({
      goodName: tar.name,
      laborPeopleBurg: laborPeople(townPoints.get(market.i) ?? 0, rate),
      port: false
    });
    // Shipyard orders are net of what has arrived, not of the market's stock, so they join the target.
    // The merchants' yards' Tar is added to them, not compared with them: a State's and a merchant's
    // yard may share one market (merchant-yard-material-supply.md §4). The kiln takes the stock off
    // the target, so the yards' demand is read in total.
    const ordered =
      (getStrategicProductionDemandByGood(procurementOrders, market.i).get(tar.i)?.outstandingUnits ?? 0) +
      (MerchantYardMaterials.getDemandByGood(market.i).get(tar.i) ?? 0);
    let lots = getForestTarLots({
      capacityLots: ledger.capacityLots,
      targetStock: Math.max(floor, ledger.monthlyDraw * settings.tarKilnReserveMonths, ordered),
      stock: row.stock,
      transportShortfall: TransportAssetOrders.getMaterialDemandByGood(market.i).get(tar.i) ?? 0,
      treasury: treasury.balance,
      tarPrice
    });
    if (!(lots > 1e-4)) continue;

    // Fell the pine from the market's forest cells in proportion to what each can give.
    const wanted = lots * TAR_WOOD_PER_LOT;
    let felled = 0;
    for (const cell of forest) felled += harvestWood(cell.cellId, (wanted * cell.fellable) / fellable);
    lots = rn(Math.min(lots, felled / TAR_WOOD_PER_LOT), 4);
    ledger.woodFelled = rn(felled, 4);
    ledger.cumulativeWoodFelled = rn(ledger.cumulativeWoodFelled + felled, 4);
    if (!(lots > 0)) continue;

    postStock(row, tar.i, lots, "forestTar.output", 4);
    market.goods[tar.i] = row;
    recordGoodFlow({ direction: "source", category: "forestTar", goodId: tar.i, units: lots, marketId: market.i });
    const paid = rn(Math.min(treasury.balance, lots * tarPrice), 2);
    postMarketCash(treasury, -paid, "forestTar.tar");
    creditRuralHouseholdWealth(market, paid, "tar.sales");
    ledger.lots = lots;
    ledger.cumulativeLots = rn(ledger.cumulativeLots + lots, 4);
  }
}
