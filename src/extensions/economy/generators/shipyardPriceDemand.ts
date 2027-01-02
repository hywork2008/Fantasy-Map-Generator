import { getGoods } from "@/extensions/economy/economyContext";
import {
  SHIPBUILDING_MATERIAL_IDS,
  SHIPYARD_MATERIAL_DRAW_WORK_POINTS,
  type ShipbuildingHullOutlook,
  type ShipbuildingMaterialId,
  type ShipbuildingMaterials,
  type ShipbuildingYardMaterialOutlook
} from "@/extensions/hostTypes";

const EPSILON = 0.000001;
const MONTHS_PER_YEAR = 12;

/**
 * Wood is priced from the draw the woodcutters cut to (firewood-pricing.md), which already holds
 * what the yards fell and buy; only the materials the towns make are added here.
 */
const PRICED_MATERIALS: readonly ShipbuildingMaterialId[] = SHIPBUILDING_MATERIAL_IDS.filter(
  material => material !== "Wood"
);

/**
 * What every shipyard will draw in the coming month, by market and Good, for the market's price
 * (docs/plan/shipyard-material-pricing.md). The yards' materials have no household demand, so the
 * price saw none of it and stayed at its cost however empty the stock: a yard's ropes cost the
 * towns more to make than they sold for (yard-price-20261207.md §1). Both the State's hulls and the
 * others' count. Not saved: after a load it is empty until the next month's outlook, like
 * MerchantYardMaterials (merchant-yard-material-supply.md §4.4).
 */
class ShipyardPriceDemandModule {
  private drawByMarket = new Map<number, Map<number, number>>();
  /** The yards' next draws, by market and Good: a month of work, and at least one whole draw (shipyard-nails-supply.md §12). */
  private nextDrawByMarket = new Map<number, Map<number, number>>();

  /** Replaces the draw with this month's outlook. */
  update(hulls: readonly ShipbuildingHullOutlook[], yards: readonly ShipbuildingYardMaterialOutlook[]): void {
    this.drawByMarket.clear();
    this.nextDrawByMarket.clear();
    const goodIds = new Map(getGoods().map(good => [good.name, good.i]));
    const addTo = (
      byMarket: Map<number, Map<number, number>>,
      marketId: number,
      materials: ShipbuildingMaterials,
      share: number
    ): void => {
      if (!(share > EPSILON)) return;
      const draw = byMarket.get(marketId) ?? new Map<number, number>();
      for (const material of PRICED_MATERIALS) {
        const goodId = goodIds.get(material);
        const units = materials[material] * share;
        if (goodId === undefined || !(units > EPSILON)) continue;
        draw.set(goodId, (draw.get(goodId) ?? 0) + units);
      }
      if (draw.size) byMarket.set(marketId, draw);
    };
    // A yard's work of `points` out of the `windowPoints` its materials are for: the month's for the price, and at
    // least one whole draw for the stock kept from the town (a yard draws a chunk's materials all at once).
    const add = (
      marketId: number,
      materials: ShipbuildingMaterials,
      points: number,
      windowPoints: number,
      /** The part of the window the price counts, where it is not all of it. */
      priced = { materials, windowPoints }
    ): void => {
      if (!(windowPoints > EPSILON)) return;
      if (priced.windowPoints > EPSILON)
        addTo(this.drawByMarket, marketId, priced.materials, Math.min(1, points / priced.windowPoints));
      addTo(
        this.nextDrawByMarket,
        marketId,
        materials,
        Math.min(1, Math.max(points, SHIPYARD_MATERIAL_DRAW_WORK_POINTS) / windowPoints)
      );
    };
    // A State's hull: a month of its yard's work, or what the hull still needs if less.
    for (const hull of hulls) {
      if (!(hull.remainingWorkPoints > EPSILON)) continue;
      add(
        hull.destinationMarketId,
        hull.remainingMaterials,
        hull.workPointsPerYear / MONTHS_PER_YEAR,
        hull.remainingWorkPoints
      );
    }
    // Another owner's yard: a month of its three-month window (merchant-yard-material-supply.md §4.1).
    for (const yard of yards) {
      if (!(yard.workPoints > EPSILON)) continue;
      // A keel not yet weighed asks for no material in the price; its Nails are still kept from the town.
      add(yard.marketId, yard.materials, (yard.workPointsPerYear ?? 0) / MONTHS_PER_YEAR, yard.workPoints, {
        materials: yard.settledMaterials ?? yard.materials,
        windowPoints: yard.settledWorkPoints ?? yard.workPoints
      });
    }
  }

  /** The market's yards' draw in the coming month, by Good id. */
  getMonthlyDrawByGood(marketId: number): ReadonlyMap<number, number> {
    return this.drawByMarket.get(marketId) ?? new Map();
  }

  /**
   * The market's yards' next draws, by Good id: the coming month's, and at least each yard's next whole draw. The
   * town keeps this much of the market's Nails for the yards (ironwareBuyers.ts, shipyard-nails-supply.md §12).
   */
  getNextDrawByGood(marketId: number): ReadonlyMap<number, number> {
    return this.nextDrawByMarket.get(marketId) ?? new Map();
  }

  clear(): void {
    this.drawByMarket.clear();
    this.nextDrawByMarket.clear();
  }
}

export const ShipyardPriceDemand = new ShipyardPriceDemandModule();
