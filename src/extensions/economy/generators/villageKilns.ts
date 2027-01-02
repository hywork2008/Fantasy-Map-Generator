/**
 * Village kilns (docs/analytics/village-pottery-20270102.md). Most medieval pottery was fired in the country, by
 * cottagers who also farmed. A market's farms with clay ground dig their own clay, fell their own firing wood and
 * fire the ware every farm family wears out, which never stands in the market: the potter and the buyer share the
 * market's one farm purse, so no money moves. They also fire most of what the towns buy, sold into the market. The
 * towns' own potters make the rest, and all of it where the market has no clay ground or the kilns fall short.
 */

import { getGoods, getMarketCellColumn, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { postMarketCash } from "./accounts";
import { CLAY_DIGGING_DAYS_PER_WAIN } from "./clayPits";
import {
  CRAFT_WORK_DAYS_PER_MONTH,
  calibratedReserveFactor,
  getCalibratedMonthlyLots,
  getGoodDemandCalibration
} from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { getFellableWood, harvestWood } from "./forestStock";
import { WAIN_KG } from "./goodMeasureCatalog";
import { type Good, isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import type { Market } from "./marketTypes";
import { creditRuralHouseholdWealth } from "./ruralHouseholdWealth";
import { postStock } from "./stockMoves";

/** Share of a forest cell's fellable wood the kilns may cut in one month, as for rural Wood and the glasshouses. */
const KILN_MONTHLY_FELLING_SHARE = 0.01;

/** A market's village kilns this month, in wains of ware. */
export interface VillageKilnLedger {
  /** Ware the farm families got. */
  farmLots: number;
  /** Ware they wanted and the kilns could not fire. */
  farmShortLots: number;
  /** Ware sold into the market for the towns. */
  townLots: number;
  /** Share of the towns' month of ware the kilns made; the town potters make the rest. */
  townShare: number;
  /** Most ware the spare hands of the clay ground and the wood could have made. */
  capacityLots: number;
  /** Wood felled, Wood units. */
  woodFelled: number;
  /** Person-days of digging, throwing and firing. */
  personDays: number;
}

/** Splits what the kilns can make: the farms' own ware first, then the towns', as far as the market can pay. */
export function splitKilnWare(args: {
  capacityLots: number;
  farmWanted: number;
  townWanted: number;
  treasury: number;
  price: number;
}): { farm: number; town: number } {
  const farm = Math.max(0, Math.min(args.farmWanted, args.capacityLots));
  const payable = args.price > 0 ? Math.max(0, args.treasury) / args.price : 0;
  return { farm, town: Math.max(0, Math.min(args.townWanted, args.capacityLots - farm, payable)) };
}

/** The town potters' share of their market's month of ware. */
export function getTownPotterShare(market: Pick<Market, "villageKilns"> | undefined): number {
  return 1 - (market?.villageKilns?.townShare ?? 0);
}

/** Person-days one wain of ware takes a village potter: the town potter's work, and digging the clay. */
function getKilnDaysPerLot(clayPerLot: number): number {
  const points = getGoodDemandCalibration("Ceramics")?.laborPointsPerLotAtDefaultRate ?? 0;
  return points * 1000 * CRAFT_WORK_DAYS_PER_MONTH + clayPerLot * CLAY_DIGGING_DAYS_PER_WAIN;
}

/** Monthly firing of every market, after the month's prices are set and before the town workshops plan. */
export function settleVillageKilns(): void {
  const markets = getMarkets();
  for (const market of markets) delete market.villageKilns;
  const settings = getMarketSettings();
  const goods = getGoods();
  const find = (name: string): Good | undefined => goods.find(good => good.name === name && isGoodEnabled(good));
  const ware = find("Ceramics");
  const clay = find("Clay");
  const wood = find("Wood");
  const world = getWorldContext();
  const cells = world.pack.cells;
  if (!ware || !clay || !wood || !cells?.i?.length || !getEconomyCalibrationState().applyCalibration) return;
  const clayPerLot = ware.recipes?.[0]?.[clay.i] ?? 0;
  const woodPerLot = ware.recipes?.[0]?.[wood.i] ?? 0;
  const daysPerLot = getKilnDaysPerLot(clayPerLot);
  if (!(clayPerLot > 0) || !(daysPerLot > 0)) return;

  const rate = Math.max(1, world.populationRate ?? 1);
  const column = getMarketCellColumn();
  const farmPeople = new Map<number, number>();
  const forests = new Map<number, { cellId: number; fellable: number }[]>();
  for (const cellId of cells.i) {
    const marketId = column[cellId];
    if (!marketId || cells.h[cellId] < 20) continue;
    farmPeople.set(marketId, (farmPeople.get(marketId) ?? 0) + Math.max(0, cells.pop[cellId] ?? 0) * rate);
    const fellable = getFellableWood(cellId) * KILN_MONTHLY_FELLING_SHARE;
    if (!(fellable > 0)) continue;
    const forest = forests.get(marketId) ?? [];
    forest.push({ cellId, fellable });
    forests.set(marketId, forest);
  }
  const townPoints = new Map<number, number>();
  for (const burg of world.pack.burgs) {
    if (!burg?.i || burg.removed || !burg.market) continue;
    townPoints.set(burg.market, (townPoints.get(burg.market) ?? 0) + Math.max(0, burg.population ?? 0));
  }

  for (const market of markets) {
    const farmWanted = ((farmPeople.get(market.i) ?? 0) * settings.ruralPotteryKgPerPerson) / 12 / WAIN_KG;
    const row = market.goods[ware.i] ?? { stock: 0, price: ware.value };
    const townNeed = getCalibratedMonthlyLots({
      goodName: ware.name,
      laborPeopleBurg: laborPeople(townPoints.get(market.i) ?? 0, rate),
      port: false,
      market
    });
    const townTarget = townNeed * calibratedReserveFactor(row.stock, townNeed);
    const pits = market.clayPits;
    const spareDays = pits ? Math.max(0, pits.capacityLots * CLAY_DIGGING_DAYS_PER_WAIN - pits.personDays) : 0;
    const forest = forests.get(market.i) ?? [];
    const fellable = forest.reduce((sum, cell) => sum + cell.fellable, 0);
    const capacityLots = Math.min(spareDays / daysPerLot, woodPerLot > 0 ? fellable / woodPerLot : Infinity);
    const price = Math.max(0, row.price ?? ware.value);
    const treasury = market.foodLedger ? market.marketTreasury : undefined;
    const made = splitKilnWare({
      capacityLots,
      farmWanted,
      townWanted: townTarget * settings.villageKilnTownShare,
      treasury: treasury?.balance ?? 0,
      price
    });
    const total = made.farm + made.town;
    let felled = 0;
    // Fell the wood from the market's forest cells in proportion to what each can give.
    if (total > 0 && fellable > 0)
      for (const cell of forest) felled += harvestWood(cell.cellId, (total * woodPerLot * cell.fellable) / fellable);
    const fired = total > 0 && woodPerLot > 0 ? Math.min(1, felled / (total * woodPerLot)) : 1;
    const farmLots = rn(made.farm * fired, 4);
    const townLots = rn(made.town * fired, 4);
    market.villageKilns = {
      farmLots,
      farmShortLots: rn(Math.max(0, farmWanted - farmLots), 4),
      townLots,
      townShare: townTarget > 0 ? rn(Math.min(1, townLots / townTarget), 4) : 0,
      capacityLots: rn(capacityLots, 4),
      woodFelled: rn(felled, 4),
      personDays: rn((farmLots + townLots) * daysPerLot, 2)
    };
    if (!(farmLots + townLots > 0)) continue;

    // The kiln's own clay never stands in the market.
    const clayFlow = { goodId: clay.i, units: (farmLots + townLots) * clayPerLot, marketId: market.i } as const;
    recordGoodFlow({ ...clayFlow, direction: "source", category: "ruralHarvest", offMarket: true });
    recordGoodFlow({
      ...clayFlow,
      direction: "sink",
      category: "recipeInput",
      relatedGoodId: ware.i,
      offMarket: true
    });
    const farmFlow = { goodId: ware.i, units: farmLots, marketId: market.i, offMarket: true } as const;
    recordGoodFlow({ ...farmFlow, direction: "source", category: "ruralCraft" });
    recordGoodFlow({ ...farmFlow, direction: "sink", category: "farmRetention" });
    if (!(townLots > 0) || !treasury) continue;
    postStock(row, ware.i, townLots, "villageKilns.output", 4);
    market.goods[ware.i] = row;
    recordGoodFlow({
      direction: "source",
      category: "ruralCraft",
      goodId: ware.i,
      units: townLots,
      marketId: market.i
    });
    const paid = rn(Math.min(treasury.balance, townLots * price), 2);
    postMarketCash(treasury, -paid, "villageKilns.ware");
    creditRuralHouseholdWealth(market, paid, "pottery.sales");
  }
}
