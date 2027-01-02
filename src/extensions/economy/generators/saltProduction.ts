import {
  getEconomicMonth,
  getGoods,
  getMarkets,
  getSimulationYear,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { createCellClimateNormalsReader } from "@/extensions/hostCore";
import { getBasicWorkersByBurg, getChildLabourEquivalent, getCraftWorkforce } from "./craftWorkforce";
import type { Good } from "./goods-generator";
import { isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import type { Market } from "./marketTypes";
import {
  fuelPriceShares,
  getPeatGood,
  PEAT_HEAT_PER_BALE,
  SALT_BOILING_WOOD_KG_PER_KG,
  SALT_BOILING_WOOD_PILES_PER_BAG
} from "./peatFuel";
import { paySaltInputs, saltInvoice, saltOwnerCash } from "./saltFinance";
import type { Saltworks } from "./saltLogisticsTypes";
import { getSaltworksOperator } from "./saltOwnership";
import { readAgriculturalClimate } from "./seasonalCropClimate";
import { createSolarSaltYieldReader } from "./solarSaltWeather";
import { setStock } from "./stockMoves";
import { getSubsistenceWage } from "./subsistenceWage";

/** Explicit planning assumptions, not universal historical yields. See salt-logistics.md. */
export const SALT_PRODUCTION_POLICY = {
  hoursPerWorkerMonth: 160,
  solarHoursPerKg: 0.1,
  miningHoursPerKg: 0.5,
  // Medieval lead pans (docs/analytics/saltworks-boiling-labour-sources-20261031.md): shore works
  // gathering and washing salted sand for their brine about 0.2-0.4 h/kg; a strong brine spring
  // such as Lüneburg about 0.05-0.21 h/kg. The former 82 h / 34.5 kg was a prehistoric briquetage trial.
  boilingHoursPerKg: 0.3,
  brineBoilingHoursPerKg: 0.15,
  boilingWoodKgPerKg: SALT_BOILING_WOOD_KG_PER_KG
} as const;

/** Evaporation proxy; precipitation seasonality is the host's uniform assumption. */
export function saltSolarWeights(temperatures: ArrayLike<number>, rainMm: ArrayLike<number>): number[] {
  const potential = Array.from({ length: 12 }, (_, m) =>
    Math.max(0, ((temperatures[m] ?? 0) - 10) * 6 - (rainMm[m] ?? 0))
  );
  const total = potential.reduce((a, b) => a + b, 0);
  return potential.map(value => (total > 0 ? value / total : 0));
}

/** One cycle's common urban labor pool. Rural sites hire crews from their connected market.
 * Never claim unmeasured rural slack already allocated to crops, mines or household crafts.
 */
export function createSaltProductionBudget() {
  const world = getWorldContext();
  const basic = getBasicWorkersByBurg(world.pack.burgs);
  const childEquivalent = getChildLabourEquivalent();
  const remaining = new Map<number, number>();
  const charged = new Map<number, number>();
  for (const burg of world.pack.burgs) {
    if (!burg?.i || burg.removed || !burg.market) continue;
    remaining.set(burg.i ?? 0, getCraftWorkforce(burg, basic.get(burg.i) ?? 0, childEquivalent));
  }
  const rate = Math.max(1, world.populationRate ?? 1);
  const hostClimate =
    world.grid?.cells?.i?.length && world.grid.points?.length && world.graphHeight > 0
      ? createCellClimateNormalsReader(world, getSimulationYear() || 2001)
      : undefined;
  const weightsByCell = new Map<number, number[]>();
  const solarWeights = (cell: number) => {
    let weights = weightsByCell.get(cell);
    if (!weights) {
      const climate = hostClimate?.(world.pack.cells.g?.[cell] ?? cell);
      weights = saltSolarWeights(
        climate?.monthlyMeanTemperatureC ?? readAgriculturalClimate(world, cell).monthlyMeanTemperatureC,
        climate?.monthlyPrecipitationMm ?? new Float64Array(12)
      );
      weightsByCell.set(cell, weights);
    }
    return weights;
  };
  const inputs = (operation: Saltworks) => {
    const hoursPerKg =
      operation.productionMethod === "solar"
        ? SALT_PRODUCTION_POLICY.solarHoursPerKg
        : operation.productionMethod === "mining"
          ? SALT_PRODUCTION_POLICY.miningHoursPerKg
          : operation.kind === "brineWell"
            ? SALT_PRODUCTION_POLICY.brineBoilingHoursPerKg
            : SALT_PRODUCTION_POLICY.boilingHoursPerKg;
    const pointsPerBag = (60 * hoursPerKg) / SALT_PRODUCTION_POLICY.hoursPerWorkerMonth / rate;
    const market = getMarkets().find(m => m.i === operation.marketId);
    const boiling = operation.productionMethod === "boiling";
    // Boiling burns the cheaper of Wood and Peat for the heat first (saltworks-fuel-procurement.md §2).
    const fuels = boiling ? saltFuelOptions(market) : [];
    const fuelPerBag = boiling ? SALT_BOILING_WOOD_PILES_PER_BAG : 0;
    const wagesPerBag = ((pointsPerBag * rate) / 1000) * getSubsistenceWage(market);
    const fuelCostPerBag = (fuels.find(fuel => fuel.stock > 0) ?? fuels[0])?.costPerBag ?? 0;
    return { pointsPerBag, market, fuels, fuelPerBag, wagesPerBag, fuelCostPerBag };
  };
  const isSolar = (operation: Saltworks): boolean =>
    operation.kind === "saltPan" && solarWeights(operation.cellId).some(weight => weight > 0);
  const solarYield = createSolarSaltYieldReader();
  /**
   * Bags the works can make in the month `ahead` months from now, by its season, and a pan this month by the year's
   * weather; of the months to come the buyers know only the season.
   */
  const seasonCapacity = (operation: Saltworks, ahead: number): number => {
    const month = (Math.max(0, (getEconomicMonth() || 1) - 1) + ahead) % 12;
    return (
      Math.max(0, operation.annualCapacityBags) *
      (isSolar(operation) ? solarWeights(operation.cellId)[month] * (ahead ? 1 : solarYield(operation.cellId)) : 1 / 12)
    );
  };
  return {
    charged,
    seasonCapacity,
    unitCost(operation: Saltworks): number {
      const input = inputs(operation);
      return input.wagesPerBag + input.fuelCostPerBag;
    },
    capacity(operation: Saltworks): number {
      operation.productionMethod =
        operation.kind === "rockSaltMine" ? "mining" : isSolar(operation) ? "solar" : "boiling";
      operation.monthlyLaborHours = 0;
      operation.monthlyFuelWoodUnits = 0;
      operation.settlementOwner = { ...getSaltworksOperator(operation) };
      operation.monthlyWagesPaid = 0;
      operation.monthlyFuelPaid = 0;
      operation.monthlyWholesaleReceived = 0;
      operation.monthlyFreightPaid = 0;
      operation.monthlyCapacityBags = seasonCapacity(operation, 0);
      return operation.monthlyCapacityBags;
    },
    /**
     * `sale` is the fresh wholesale the bags go to: the owner advances the carrier's freight and receives
     * only the buyer's cash now (paySaltWholesale), so the bags are also limited to what the owner's cash
     * and the buyer's cash cover together; the owner's account never goes below zero.
     */
    produce(
      operation: Saltworks,
      requestedBags: number,
      sale?: { pricePerBag: number; freightPerBag: number; buyerCash: number }
    ): number {
      const crews = world.pack.burgs.filter(b => b?.i && !b.removed && b.market === operation.marketId);
      const availablePoints = crews.reduce((sum, b) => sum + (remaining.get(b.i ?? 0) ?? 0), 0);
      const { pointsPerBag, market, fuels, fuelPerBag, wagesPerBag, fuelCostPerBag } = inputs(operation);
      if (!market) return 0;
      // Fund at the dearest fuel in stock, since the cheaper may run out part-way.
      const fundedFuelPerBag = Math.max(
        fuelCostPerBag,
        ...fuels.filter(fuel => fuel.stock > 0).map(fuel => fuel.costPerBag)
      );
      const ownerCash = Math.max(0, saltOwnerCash(operation) - 0.02);
      const inputLimit = ownerCash / Math.max(1e-12, wagesPerBag + fundedFuelPerBag);
      // Bags the buyer pays in full now need no advance; beyond them the owner funds inputs and freight
      // out of its cash and the buyer's (0.02 more for the cents the four invoices round up).
      const freightLimit =
        sale && sale.freightPerBag > 0
          ? Math.max(
              Math.max(0, sale.buyerCash) / Math.max(1e-12, sale.pricePerBag + sale.freightPerBag),
              Math.max(0, ownerCash + Math.max(0, sale.buyerCash) - 0.02) /
                Math.max(1e-12, wagesPerBag + fundedFuelPerBag + sale.freightPerBag)
            )
          : Infinity;
      const cashLimit = Math.min(inputLimit, freightLimit);
      const labourLimit = availablePoints / pointsPerBag;
      const fuelLimit = fuelPerBag > 0 ? fuels.reduce((sum, fuel) => sum + fuel.stock / fuel.unitsPerBag, 0) : Infinity;
      const output = Math.max(0, Math.min(requestedBags, cashLimit, labourLimit, fuelLimit));
      const limits = operation.monthlyLimitBags;
      if (limits && requestedBags > 0) {
        const afterCash = Math.min(requestedBags, cashLimit);
        const afterLabour = Math.min(afterCash, labourLimit);
        limits.ownerCash += requestedBags - afterCash;
        limits.labour += afterCash - afterLabour;
        limits.fuel += afterLabour - Math.min(afterLabour, fuelLimit);
      }
      if (!(output > 0)) return 0;
      const wages = saltInvoice(output * wagesPerBag);
      // Each fuel its price share of the bags first (fuelChoice priceShare), then the cheaper fuel
      // for the rest, the dearer for what it cannot cover.
      let bagsLeft = fuelPerBag > 0 ? output : 0;
      let fuelBill = 0;
      const burnedUnits = fuels.map(() => 0);
      const burn = (index: number, bagsWanted: number) => {
        const fuel = fuels[index];
        const bags = Math.min(bagsLeft, bagsWanted, (fuel.stock - burnedUnits[index]) / fuel.unitsPerBag);
        if (!(bags > 0)) return;
        burnedUnits[index] += bags * fuel.unitsPerBag;
        fuelBill += bags * fuel.costPerBag;
        bagsLeft -= bags;
      };
      const shares =
        bagsLeft > 0
          ? fuelPriceShares(fuels.map(fuel => ({ costPerHeat: fuel.costPerBag, stock: fuel.stock })))
          : undefined;
      const bagsAsked = bagsLeft;
      if (shares) for (let index = 0; index < fuels.length; index++) burn(index, bagsAsked * shares[index]);
      for (let index = 0; index < fuels.length; index++) burn(index, Infinity);
      const burned = fuels.map((fuel, index) => ({ fuel, units: burnedUnits[index] })).filter(entry => entry.units > 0);
      const fuelCost = saltInvoice(fuelBill);
      paySaltInputs(
        operation,
        market,
        wages,
        fuelCost,
        crews.map(b => ({ burgId: b.i!, share: (remaining.get(b.i ?? 0) ?? 0) / availablePoints }))
      );
      const points = output * pointsPerBag;
      for (const burg of crews) {
        const available = remaining.get(burg.i ?? 0) ?? 0;
        const share = (points * available) / availablePoints;
        remaining.set(burg.i ?? 0, Math.max(0, available - share));
        charged.set(burg.i ?? 0, (charged.get(burg.i ?? 0) ?? 0) + share);
      }
      operation.monthlyLaborHours =
        (operation.monthlyLaborHours ?? 0) + points * rate * SALT_PRODUCTION_POLICY.hoursPerWorkerMonth;
      for (const { fuel, units } of burned) {
        setStock(fuel.row, fuel.goodId, Math.max(0, fuel.row.stock - units), "salt.fuel");
        // Fuel use stays counted in Wood piles of heat.
        operation.monthlyFuelWoodUnits = (operation.monthlyFuelWoodUnits ?? 0) + units * fuel.heatPerUnit;
        recordGoodFlow({
          direction: "sink",
          category: "recipeInput",
          goodId: fuel.goodId,
          units,
          marketId: operation.marketId
        });
      }
      return output;
    }
  };
}

interface SaltFuel {
  goodId: number;
  row: { stock: number; price: number };
  /** Wood piles of heat one unit gives. */
  heatPerUnit: number;
  unitsPerBag: number;
  costPerBag: number;
  stock: number;
}

/** The market's boiling fuels, cheapest for a bag's heat first. */
function saltFuelOptions(market: Market | undefined): SaltFuel[] {
  if (!market) return [];
  const options: SaltFuel[] = [];
  const add = (good: Good | undefined, heatPerUnit: number) => {
    if (!good) return;
    market.goods[good.i] ??= { stock: 0, price: good.value };
    const row = market.goods[good.i];
    const unitsPerBag = SALT_BOILING_WOOD_PILES_PER_BAG / heatPerUnit;
    options.push({
      goodId: good.i,
      row,
      heatPerUnit,
      unitsPerBag,
      costPerBag: unitsPerBag * Math.max(0, row.price ?? good.value),
      stock: Math.max(0, row.stock ?? 0)
    });
  };
  add(
    getGoods().find(g => g.name === "Wood" && isGoodEnabled(g)),
    1
  );
  add(getPeatGood(), PEAT_HEAT_PER_BALE);
  return options.sort((a, b) => a.costPerBag - b.costPerBag || a.goodId - b.goodId);
}
