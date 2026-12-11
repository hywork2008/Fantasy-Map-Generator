import { getGoods, getMarketById } from "@/extensions/economy/economyContext";
import { SHIPBUILDING_MATERIAL_IDS, type ShipbuildingYardMaterialOutlook } from "@/extensions/hostTypes";
import { getFellableWood } from "./forestStock";

const EPSILON = 0.000001;

/**
 * Material demand of the shipyards' hulls the State does not own, by market
 * (docs/plan/merchant-yard-material-supply.md §4). Shipbuilding reports three months of each yard's
 * work once a calendar month; this keeps the total per market and Good: the market's stock is not
 * taken off, because the inter-market trade compares its own reserve with the stock. Wood is less
 * what the yards can fell in their own woodland, which they cut before buying (§4.3).
 * Not saved: after a load the demand is empty until the next month's outlook (§4.4).
 */
class MerchantYardMaterialsModule {
  private demandByMarket = new Map<number, Map<number, number>>();

  /** Replaces the demand with this month's outlook. */
  update(yards: readonly ShipbuildingYardMaterialOutlook[]): void {
    this.demandByMarket.clear();
    const goodIds = new Map(getGoods().map(good => [good.name, good.i]));
    // Yards sharing a woodland cell fell from what the previous ones left (§4.3).
    const fellableByCell = new Map<number, number>();
    for (const yard of yards) {
      const demand = this.demandByMarket.get(yard.marketId) ?? new Map<number, number>();
      for (const material of SHIPBUILDING_MATERIAL_IDS) {
        const goodId = goodIds.get(material);
        let units = yard.materials[material];
        if (goodId === undefined || !(units > EPSILON)) continue;
        if (material === "Wood" && yard.timberCellId !== undefined) {
          const cell = yard.timberCellId;
          const fellable = fellableByCell.get(cell) ?? getFellableWood(cell);
          const felled = Math.min(units, Math.max(0, fellable));
          fellableByCell.set(cell, fellable - felled);
          units -= felled;
        }
        if (units > EPSILON) demand.set(goodId, (demand.get(goodId) ?? 0) + units);
      }
      if (demand.size) this.demandByMarket.set(yard.marketId, demand);
    }
  }

  /** Total demand of the market's yards, by Good id (the stock not taken off). */
  getDemandByGood(marketId: number): ReadonlyMap<number, number> {
    return this.demandByMarket.get(marketId) ?? new Map();
  }

  /** The part of the demand the market's stock does not cover now, by Good id. */
  getShortfallByGood(marketId: number): ReadonlyMap<number, number> {
    const shortfall = new Map<number, number>();
    const demand = this.demandByMarket.get(marketId);
    const market = demand && getMarketById(marketId);
    if (!demand || !market) return shortfall;
    for (const [goodId, units] of demand) {
      const missing = units - Math.max(0, market.goods[goodId]?.stock ?? 0);
      if (missing > 0.001) shortfall.set(goodId, missing);
    }
    return shortfall;
  }

  /** Market ids with a demand. */
  getMarketIds(): number[] {
    return [...this.demandByMarket.keys()];
  }

  clear(): void {
    this.demandByMarket.clear();
  }
}

export const MerchantYardMaterials = new MerchantYardMaterialsModule();
