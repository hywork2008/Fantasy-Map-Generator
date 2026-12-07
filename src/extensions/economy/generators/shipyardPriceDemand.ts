import { getGoods } from "@/extensions/economy/economyContext";
import {
  SHIPBUILDING_MATERIAL_IDS,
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

  /** Replaces the draw with this month's outlook. */
  update(hulls: readonly ShipbuildingHullOutlook[], yards: readonly ShipbuildingYardMaterialOutlook[]): void {
    this.drawByMarket.clear();
    const goodIds = new Map(getGoods().map(good => [good.name, good.i]));
    const add = (marketId: number, materials: ShipbuildingMaterials, share: number): void => {
      if (!(share > EPSILON)) return;
      const draw = this.drawByMarket.get(marketId) ?? new Map<number, number>();
      for (const material of PRICED_MATERIALS) {
        const goodId = goodIds.get(material);
        const units = materials[material] * share;
        if (goodId === undefined || !(units > EPSILON)) continue;
        draw.set(goodId, (draw.get(goodId) ?? 0) + units);
      }
      if (draw.size) this.drawByMarket.set(marketId, draw);
    };
    // A State's hull: a month of its yard's work, or what the hull still needs if less.
    for (const hull of hulls) {
      if (!(hull.remainingWorkPoints > EPSILON)) continue;
      const month = hull.workPointsPerYear / MONTHS_PER_YEAR;
      add(hull.destinationMarketId, hull.remainingMaterials, Math.min(1, month / hull.remainingWorkPoints));
    }
    // Another owner's yard: a month of its three-month window (merchant-yard-material-supply.md §4.1).
    for (const yard of yards) {
      if (!(yard.workPoints > EPSILON)) continue;
      const month = (yard.workPointsPerYear ?? 0) / MONTHS_PER_YEAR;
      add(yard.marketId, yard.materials, month > EPSILON ? Math.min(1, month / yard.workPoints) : 0);
    }
  }

  /** The market's yards' draw in the coming month, by Good id. */
  getMonthlyDrawByGood(marketId: number): ReadonlyMap<number, number> {
    return this.drawByMarket.get(marketId) ?? new Map();
  }

  clear(): void {
    this.drawByMarket.clear();
  }
}

export const ShipyardPriceDemand = new ShipyardPriceDemandModule();
