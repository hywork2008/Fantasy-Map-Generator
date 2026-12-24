import {
  getCaravans,
  getGoods,
  getMarkets,
  getMetallurgAssetLedgers,
  getMetallurgMaterialForecasts,
  getMetallurgNextWorkOrderId,
  getMetallurgToolsUnitScaleVersion,
  getMetallurgWorkOrders,
  getSettlementRunMonth,
  getWorldContext,
  setMetallurgAssetLedgers,
  setMetallurgMaterialForecasts,
  setMetallurgNextWorkOrderId,
  setMetallurgToolsUnitScaleVersion,
  setMetallurgWorkOrders
} from "@/extensions/economy/economyContext";
import { isManpowerSimEnabled, Military, removeCivilianMalePeople } from "@/extensions/hostCore";
import type { Burg, State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { isFirearmMilitaryUnitName } from "@/utils/gunpowderEra";
import {
  getArmsMonthlyBuildUpShare,
  getArmsMonthlyReplacementShare,
  getArmsSetsPerSoldier,
  getHarnessMonthlyReplacementShare
} from "./armsStockpile";
import { HARNESS_SETS_PER_LOT } from "./craftDemandCalibration";
import { type FirearmGoodName, getFirearmGoodName, getFirearmLotsPerPoint, isFirearmGood } from "./firearmSupply";
import { recordGoodFlow } from "./goodsBalanceLedger";
import type { Good } from "./goodsGeneratorTypes";
import { Markets } from "./markets-generator";
import type {
  MetallurgAssetLedger,
  MetallurgMaterialForecast,
  MetallurgOwnerKind,
  MetallurgWorkOrder,
  MetallurgWorkOrderKind
} from "./metallurgWorkTypes";
import { MilitaryResources } from "./militaryResources";
import { isAtPort } from "./seaRoutePorts";
import type { StockDrawPayer } from "./stockDrawPayment";
import { postStock, setStock } from "./stockMoves";

export interface MetallurgProductionDemand {
  goodId: number;
  outstandingUnits: number;
  /** Maintenance and military replenishment remain visible without monopolizing normal demand. */
  priorityCycles: number;
}

export type {
  MetallurgAssetLedger,
  MetallurgMaterialForecast,
  MetallurgMaterialRequirement,
  MetallurgOwnerKind,
  MetallurgWorkOrder,
  MetallurgWorkOrderKind,
  MetallurgWorkOrderStatus
} from "./metallurgWorkTypes";

const MONTHS_PER_YEAR = 12;
const HOUSEHOLD_PEOPLE = 4;
const TOOLS_PER_HOUSEHOLD = 0.25;
const DURABLE_MAINTENANCE_RATE = 0.006;
/** Monthly upkeep of the State's Muskets and Artillery, a share of the target (not yet checked, arms-stockpile.md §6). */
const MILITARY_MAINTENANCE_RATE = 0.008;
/** Share of an order's materials a repair takes; the stockpiled goods are replaced whole instead. */
const REPAIR_MATERIAL_MULTIPLIER = 0.18;
/**
 * Goods a State armoury keeps as a stockpile (docs/plan/arms-stockpile.md §4.1, §4.3): replaced whole over their
 * lifetime, and what the armoury lacks is ordered at the build-up pace rather than all at once.
 */
const STOCKPILED_GOODS: ReadonlySet<string> = new Set(["Arms", "Harnesses"]);

/** Share of the target the State replaces each month. */
function monthlyReplacementShare(goodName: string): number {
  if (goodName === "Arms") return getArmsMonthlyReplacementShare();
  if (goodName === "Harnesses") return getHarnessMonthlyReplacementShare();
  return MILITARY_MAINTENANCE_RATE;
}
const TOOLS_UNIT_SCALE_VERSION = 1;

type ProductPlan = {
  goodName: string;
  units: number;
  kind: MetallurgWorkOrderKind;
  workPerUnit: number;
  materialMultiplier: number;
};

function currentMonthIndex(): number {
  const { year, month } = getSettlementRunMonth();
  return year * MONTHS_PER_YEAR + month - 1;
}

function ownerKey(ownerKind: MetallurgOwnerKind, ownerId: number, productGoodId: number): string {
  return `${ownerKind}:${ownerId}:${productGoodId}`;
}

function orderKey(
  ownerKind: MetallurgOwnerKind,
  ownerId: number,
  productGoodId: number,
  kind: MetallurgWorkOrderKind
): string {
  return `${ownerKey(ownerKind, ownerId, productGoodId)}:${kind}`;
}

function economicUnitCount(rawCount: number): number {
  return rawCount / Math.max(1, getWorldContext().populationRate || 1);
}

function isFirearm(unitName: string): boolean {
  return isFirearmMilitaryUnitName(unitName);
}

function isArtillery(unitName: string): boolean {
  return unitName.toLowerCase() === "artillery";
}

function shouldSeedStateAsset(plan: Pick<ProductPlan, "goodName">): boolean {
  if (!getWorldContext().options.initialFirearmsUnstocked) return true;
  return !isFirearmGood(plan.goodName) && plan.goodName !== "Artillery";
}

function isMounted(unitName: string): boolean {
  const configured = getWorldContext().options.military?.find(unit => unit.name === unitName);
  return configured?.type === "mounted" || /cavalry|knight|horse/.test(unitName.toLowerCase());
}

function stateForcePlans(state: State): ProductPlan[] {
  /** Soldiers (people) the armoury keeps Arms for. */
  let troopsNeedingArms = 0;
  let riders = 0;
  let artillery = 0;
  let firearms = 0;

  for (const regiment of state.military || []) {
    for (const [unitName, rawCount] of Object.entries(regiment.u || {})) {
      const count = economicUnitCount(rawCount);
      if (isMounted(unitName)) riders += rawCount;
      if (isArtillery(unitName)) {
        artillery += Math.max(count, economicUnitCount(regiment.plannedU?.[unitName] ?? 0));
        troopsNeedingArms += rawCount;
      } else if (isFirearm(unitName)) {
        firearms += Math.max(count, economicUnitCount(regiment.plannedU?.[unitName] ?? 0));
      } else {
        troopsNeedingArms += rawCount;
      }
    }
    for (const [unitName, rawCount] of Object.entries(regiment.plannedU ?? {})) {
      if ((regiment.u[unitName] ?? 0) > 0) continue;
      const count = economicUnitCount(rawCount);
      if (isArtillery(unitName)) artillery += count;
      else if (isFirearm(unitName)) firearms += count;
    }
  }

  const plans: ProductPlan[] = [
    // Firearm establishments carry Muskets (below) instead of generic Arms. Dormant crews do
    // not draw Arms until the corresponding firearm or cannon has been delivered. Each soldier's
    // arms weigh `armsKgPerSoldier` of iron (docs/plan/arms-stockpile.md §4.1).
    {
      goodName: "Arms",
      units: troopsNeedingArms * getArmsSetsPerSoldier(),
      kind: "newBuild",
      workPerUnit: 1,
      materialMultiplier: 1
    },
    {
      goodName: getFirearmGoodName(),
      units: firearms * getFirearmLotsPerPoint(),
      kind: "newBuild",
      workPerUnit: 1.3,
      materialMultiplier: 1
    },
    {
      goodName: "Harnesses",
      units: riders / HARNESS_SETS_PER_LOT,
      kind: "newBuild",
      workPerUnit: 0.7,
      materialMultiplier: 1
    },
    { goodName: "Artillery", units: artillery, kind: "newBuild", workPerUnit: 8, materialMultiplier: 1 },
    {
      goodName: "Arrows",
      units: MilitaryResources.getConsumableStockpileGap(state.i, "arrows"),
      kind: "consumable",
      workPerUnit: 0.2,
      materialMultiplier: 1
    },
    {
      goodName: "Bullets",
      units: MilitaryResources.getConsumableStockpileGap(state.i, "bullets"),
      kind: "consumable",
      workPerUnit: 0.1,
      materialMultiplier: 1
    },
    {
      // Keep Gunpowder's order size aligned with MilitaryResources' technology and state-secret
      // modifiers instead of duplicating its demand formula here.
      goodName: "Gunpowder",
      units: MilitaryResources.getConsumableStockpileGap(state.i, "gunpowder"),
      kind: "consumable",
      workPerUnit: 0.3,
      materialMultiplier: 1
    }
  ];
  return plans.filter(plan => plan.units > 0);
}

function burgToolsPlan(burg: Burg): ProductPlan | null {
  if (!burg.i || burg.removed || !burg.market) return null;
  const people =
    Math.max(0, burg.population || 0) *
    Math.max(0, getWorldContext().populationRate || 0) *
    Math.max(0, getWorldContext().urbanization || 0);
  const units = (economicUnitCount(people) / HOUSEHOLD_PEOPLE) * TOOLS_PER_HOUSEHOLD;
  return units > 0 ? { goodName: "Tools", units, kind: "newBuild", workPerUnit: 0.8, materialMultiplier: 1 } : null;
}

function materialRequirements(good: Good, recipeIndex: number, units: number, multiplier: number) {
  const recipe = good.recipes?.[recipeIndex] ?? {};
  return Object.entries(recipe)
    .map(([goodId, amount]) => ({ goodId: Number(goodId), units: rn(amount * units * multiplier, 4) }))
    .filter(material => material.units > 0);
}

function syncOrderMaterials(order: MetallurgWorkOrder, good: Good, units: number, materialMultiplier: number): void {
  order.materials = materialRequirements(good, order.recipeIndex, units, materialMultiplier);
}

/**
 * Demand-planning phase of the Metallurg flow. It does not reserve raw materials itself: generic
 * production owns ingredient purchasing, while actual incoming merchant cargo is included in the
 * material forecast as an observable purchase/transport commitment.
 */
export class MetallurgWorkModule {
  generate(): void {
    // Generation can be requested directly by an extension command, without a preceding
    // MilitaryResources.generate call, so make the transition idempotent at this seam.
    MilitaryResources.unstockInitialFirearmForces();
    const goodsByName = new Map(getGoods().map(good => [good.name, good]));
    const assets: MetallurgAssetLedger[] = [];
    const month = currentMonthIndex();

    for (const state of getWorldContext().pack.states) {
      if (!state?.i || state.removed) continue;
      for (const plan of stateForcePlans(state)) {
        if (plan.kind === "consumable") continue;
        const good = goodsByName.get(plan.goodName);
        if (!good) continue;
        assets.push({
          ownerKind: "state",
          ownerId: state.i,
          productGoodId: good.i,
          targetUnits: rn(plan.units, 4),
          serviceableUnits: shouldSeedStateAsset(plan) ? rn(plan.units, 4) : 0,
          maintenanceBacklogWork: 0,
          lastSettledMonth: month - 1,
          ...(plan.goodName === "Harnesses" ? { harnessSetsPerLot: HARNESS_SETS_PER_LOT } : {})
        });
      }
    }

    for (const burg of getWorldContext().pack.burgs) {
      const plan = burgToolsPlan(burg);
      const good = plan && goodsByName.get(plan.goodName);
      if (!plan || !good || !burg.i) continue;
      assets.push({
        ownerKind: "burg",
        ownerId: burg.i,
        productGoodId: good.i,
        targetUnits: rn(plan.units, 4),
        serviceableUnits: rn(plan.units, 4),
        maintenanceBacklogWork: 0,
        lastSettledMonth: month - 1
      });
    }

    setMetallurgAssetLedgers(assets);
    setMetallurgWorkOrders([]);
    setMetallurgMaterialForecasts([]);
    setMetallurgNextWorkOrderId(1);
    setMetallurgToolsUnitScaleVersion(TOOLS_UNIT_SCALE_VERSION);
  }

  clear(): void {
    setMetallurgAssetLedgers([]);
    setMetallurgWorkOrders([]);
    setMetallurgMaterialForecasts([]);
    setMetallurgNextWorkOrderId(0);
    setMetallurgToolsUnitScaleVersion(TOOLS_UNIT_SCALE_VERSION);
  }

  /**
   * Removes the populationRate-inflated burg Tools backlog created by versions that counted
   * population in display people rather than economic units. Existing military work is retained.
   */
  migrateLegacyToolsUnitScale(): boolean {
    if (getMetallurgToolsUnitScaleVersion() >= TOOLS_UNIT_SCALE_VERSION) return false;

    const tools = getGoods().find(good => good.name === "Tools");
    if (!tools) {
      setMetallurgToolsUnitScaleVersion(TOOLS_UNIT_SCALE_VERSION);
      return false;
    }

    const month = currentMonthIndex();
    const oldAssets = getMetallurgAssetLedgers();
    const oldOrders = getMetallurgWorkOrders();
    const legacyAssets = new Map(
      oldAssets
        .filter(asset => asset.ownerKind === "burg" && asset.productGoodId === tools.i)
        .map(asset => [asset.ownerId, asset])
    );
    const nextAssets = oldAssets.filter(asset => !(asset.ownerKind === "burg" && asset.productGoodId === tools.i));
    let changed = legacyAssets.size > 0;
    const rebuiltBurgIds = new Set<number>();

    for (const burg of getWorldContext().pack.burgs) {
      const plan = burgToolsPlan(burg);
      if (!plan || !burg.i) continue;
      const previous = legacyAssets.get(burg.i);
      nextAssets.push({
        ownerKind: "burg",
        ownerId: burg.i,
        productGoodId: tools.i,
        targetUnits: rn(plan.units, 4),
        // The retired units were already treated as delivered, so retain only the valid amount.
        serviceableUnits: rn(Math.min(plan.units, previous?.serviceableUnits ?? plan.units), 4),
        maintenanceBacklogWork: 0,
        lastSettledMonth: month - 1
      });
      rebuiltBurgIds.add(burg.i);
      changed ||= previous !== undefined;
    }

    for (const previous of legacyAssets.values()) {
      if (rebuiltBurgIds.has(previous.ownerId)) continue;
      // Older archives can omit burg.population. Their existing target used the same erroneous
      // populationRate multiplier, so divide that persisted target to recover the valid scale.
      const targetUnits = rn(economicUnitCount(previous.targetUnits), 4);
      nextAssets.push({
        ...previous,
        targetUnits,
        serviceableUnits: rn(Math.min(targetUnits, economicUnitCount(previous.serviceableUnits)), 4),
        maintenanceBacklogWork: 0,
        lastSettledMonth: month - 1
      });
    }

    const nextOrders = oldOrders.filter(order => !(order.ownerKind === "burg" && order.productGoodId === tools.i));
    changed ||= nextOrders.length !== oldOrders.length;
    if (changed) {
      setMetallurgAssetLedgers(nextAssets);
      setMetallurgWorkOrders(nextOrders);
      const goodsById = new Map(getGoods().map(good => [good.i, good]));
      setMetallurgMaterialForecasts(this.buildMaterialForecasts(nextOrders, goodsById));
    }
    setMetallurgToolsUnitScaleVersion(TOOLS_UNIT_SCALE_VERSION);
    return changed;
  }

  /**
   * Rescales State Harnesses assets and their open orders saved at one lot per thousand riders
   * (economic units) to HARNESS_SETS_PER_LOT sets a lot, so a loaded save does not order the
   * difference anew. Returns whether anything changed.
   */
  migrateLegacyHarnessUnitScale(): boolean {
    const harnesses = getGoods().find(good => good.name === "Harnesses");
    if (!harnesses) return false;
    const factor = Math.max(1, getWorldContext().populationRate || 1) / HARNESS_SETS_PER_LOT;
    const migratedStates = new Set<number>();
    for (const asset of getMetallurgAssetLedgers()) {
      if (asset.ownerKind !== "state" || asset.productGoodId !== harnesses.i || asset.harnessSetsPerLot) continue;
      asset.targetUnits = rn(asset.targetUnits * factor, 4);
      asset.serviceableUnits = rn(asset.serviceableUnits * factor, 4);
      asset.maintenanceBacklogWork = rn(asset.maintenanceBacklogWork * factor, 4);
      asset.harnessSetsPerLot = HARNESS_SETS_PER_LOT;
      migratedStates.add(asset.ownerId);
    }
    if (!migratedStates.size) return false;
    const orders = getMetallurgWorkOrders();
    for (const order of orders) {
      if (order.ownerKind !== "state" || order.productGoodId !== harnesses.i || !migratedStates.has(order.ownerId))
        continue;
      order.requestedUnits = rn(order.requestedUnits * factor, 4);
      order.completedUnits = rn(order.completedUnits * factor, 4);
      order.plannedWork = rn(order.plannedWork * factor, 4);
      order.completedWork = rn(order.completedWork * factor, 4);
      for (const material of order.materials) material.units = rn(material.units * factor, 4);
    }
    setMetallurgAssetLedgers(getMetallurgAssetLedgers());
    setMetallurgWorkOrders(orders);
    const goodsById = new Map(getGoods().map(good => [good.i, good]));
    setMetallurgMaterialForecasts(this.buildMaterialForecasts(orders, goodsById));
    return true;
  }

  /**
   * Rescales State Arms assets and their orders saved at a set per thousand soldiers (economic units) to the
   * `armsKgPerSoldier` target (docs/plan/arms-stockpile.md §4.5). A full armoury stays full, so a loaded save does
   * not order the difference anew (§6 item 4). Returns whether anything changed.
   */
  migrateLegacyArmsStockpileScale(): boolean {
    const arms = getGoods().find(good => good.name === "Arms");
    if (!arms) return false;
    const factor = Math.max(1, getWorldContext().populationRate || 1) * getArmsSetsPerSoldier();
    const assets = getMetallurgAssetLedgers();
    const states = new Set<number>();
    for (const asset of assets) {
      if (asset.ownerKind !== "state" || asset.productGoodId !== arms.i) continue;
      asset.targetUnits = rn(asset.targetUnits * factor, 4);
      asset.serviceableUnits = rn(asset.serviceableUnits * factor, 4);
      asset.maintenanceBacklogWork = rn(asset.maintenanceBacklogWork * factor, 4);
      states.add(asset.ownerId);
    }
    if (!states.size) return false;
    const orders = getMetallurgWorkOrders();
    for (const order of orders) {
      if (order.ownerKind !== "state" || order.productGoodId !== arms.i || !states.has(order.ownerId)) continue;
      order.requestedUnits = rn(order.requestedUnits * factor, 4);
      order.completedUnits = rn(order.completedUnits * factor, 4);
      order.plannedWork = rn(order.plannedWork * factor, 4);
      order.completedWork = rn(order.completedWork * factor, 4);
      for (const material of order.materials) material.units = rn(material.units * factor, 4);
    }
    setMetallurgAssetLedgers(assets);
    setMetallurgWorkOrders(orders);
    const goodsById = new Map(getGoods().map(good => [good.i, good]));
    setMetallurgMaterialForecasts(this.buildMaterialForecasts(orders, goodsById));
    return true;
  }

  /**
   * Points orders at the market that serves their owner now: a State's supply market, a Burg's own market. A Burg's
   * completed order moves too, for next month's need reopens the same record. Returns whether any moved.
   */
  realignOrders(): boolean {
    const month = currentMonthIndex();
    const { burgs } = getWorldContext().pack;
    const existingOrders = getMetallurgWorkOrders();
    const alignedOrders = existingOrders.map(order => {
      if (order.ownerKind === "state" && order.status === "completed") return order;
      const marketId =
        order.ownerKind === "state" ? MilitaryResources.getSupplyMarketId(order.ownerId) : burgs[order.ownerId]?.market;
      if (!marketId || order.destinationMarketId === marketId) return order;
      return { ...order, destinationMarketId: marketId, updatedMonth: month };
    });
    const ordersRetargeted = alignedOrders.some((order, index) => order !== existingOrders[index]);
    if (ordersRetargeted) {
      setMetallurgWorkOrders(alignedOrders);
      const goodsById = new Map(getGoods().map(good => [good.i, good]));
      setMetallurgMaterialForecasts(this.buildMaterialForecasts(alignedOrders, goodsById));
    }
    return ordersRetargeted;
  }

  /** Reconciles one month of new demand and leaves fulfillment for Phase 2. */
  settleMonthly(): boolean {
    const month = currentMonthIndex();
    const assets = getMetallurgAssetLedgers();
    const ordersRetargeted = this.realignOrders();
    if (assets.length && assets.every(asset => asset.lastSettledMonth >= month)) return ordersRetargeted;

    const goodsByName = new Map(getGoods().map(good => [good.name, good]));
    const goodsById = new Map(getGoods().map(good => [good.i, good]));
    const marketByBurg = new Map(
      getWorldContext()
        .pack.burgs.filter(burg => burg?.i && burg.market)
        .map(burg => [burg.i!, burg.market!])
    );
    const assetByKey = new Map(
      assets.map(asset => [ownerKey(asset.ownerKind, asset.ownerId, asset.productGoodId), asset])
    );
    const nextAssets = [...assets];
    const orders = [...getMetallurgWorkOrders()];
    const ordersByKey = new Map(
      orders.map(order => [orderKey(order.ownerKind, order.ownerId, order.productGoodId, order.kind), order])
    );
    let nextOrderId = getMetallurgNextWorkOrderId();

    const appendOrder = (
      ownerKind: MetallurgOwnerKind,
      ownerId: number,
      destinationMarketId: number,
      plan: ProductPlan,
      units: number,
      materialMultiplier: number
    ) => {
      const good = goodsByName.get(plan.goodName);
      if (!good || units <= 0 || destinationMarketId <= 0) return;
      const key = orderKey(ownerKind, ownerId, good.i, plan.kind);
      const existing = ordersByKey.get(key);
      if (existing) {
        existing.requestedUnits = rn(existing.requestedUnits + units, 4);
        existing.plannedWork = rn(existing.plannedWork + units * plan.workPerUnit, 4);
        syncOrderMaterials(existing, good, existing.requestedUnits - existing.completedUnits, materialMultiplier);
        existing.updatedMonth = month;
        return;
      }
      const order: MetallurgWorkOrder = {
        id: nextOrderId++,
        ownerKind,
        ownerId,
        destinationMarketId,
        productGoodId: good.i,
        kind: plan.kind,
        recipeIndex: 0,
        requestedUnits: rn(units, 4),
        completedUnits: 0,
        plannedWork: rn(units * plan.workPerUnit, 4),
        completedWork: 0,
        materials: materialRequirements(good, 0, units, materialMultiplier),
        status: "queued",
        createdMonth: month,
        updatedMonth: month
      };
      orders.push(order);
      ordersByKey.set(key, order);
    };

    /** Keeps a consumable work order equal to the reserve gap instead of adding a new month forever. */
    const synchronizeConsumableOrder = (
      ownerId: number,
      destinationMarketId: number,
      plan: ProductPlan,
      units: number
    ) => {
      const good = goodsByName.get(plan.goodName);
      if (!good || destinationMarketId <= 0) return;
      const key = orderKey("state", ownerId, good.i, plan.kind);
      const existing = ordersByKey.get(key);
      if (!existing) {
        appendOrder("state", ownerId, destinationMarketId, plan, units, plan.materialMultiplier);
        return;
      }

      const outstandingUnits = Math.max(0, units);
      existing.requestedUnits = rn(existing.completedUnits + outstandingUnits, 4);
      existing.plannedWork = rn(existing.completedWork + outstandingUnits * plan.workPerUnit, 4);
      syncOrderMaterials(existing, good, outstandingUnits, plan.materialMultiplier);
      existing.updatedMonth = month;
    };

    for (const state of getWorldContext().pack.states) {
      if (!state?.i || state.removed) continue;
      const marketId = MilitaryResources.getSupplyMarketId(state.i);
      if (!marketId) continue;
      for (const plan of stateForcePlans(state)) {
        const good = goodsByName.get(plan.goodName);
        if (!good) continue;
        if (plan.kind === "consumable") {
          synchronizeConsumableOrder(state.i, marketId, plan, plan.units);
          continue;
        }

        const key = ownerKey("state", state.i, good.i);
        const asset = assetByKey.get(key);
        if (!asset) {
          const seeded: MetallurgAssetLedger = {
            ownerKind: "state",
            ownerId: state.i,
            productGoodId: good.i,
            targetUnits: 0,
            serviceableUnits: 0,
            maintenanceBacklogWork: 0,
            lastSettledMonth: month - 1,
            ...(plan.goodName === "Harnesses" ? { harnessSetsPerLot: HARNESS_SETS_PER_LOT } : {})
          };
          nextAssets.push(seeded);
          assetByKey.set(key, seeded);
        }
        const current = assetByKey.get(key)!;
        const outstanding = ordersByKey.get(orderKey("state", state.i, good.i, "newBuild"));
        const plannedUnits = outstanding ? Math.max(0, outstanding.requestedUnits - outstanding.completedUnits) : 0;
        const gap = Math.max(0, plan.units - current.serviceableUnits);
        const stockpiled = STOCKPILED_GOODS.has(plan.goodName);
        // A stockpile is made up a month's build-up at a time; the other goods are ordered whole.
        const addedUnits = stockpiled
          ? Math.max(0, Math.min(gap, plan.units * getArmsMonthlyBuildUpShare()) - plannedUnits)
          : Math.max(0, gap - plannedUnits);
        if (addedUnits > 0) appendOrder("state", state.i, marketId, plan, addedUnits, 1);
        current.targetUnits = rn(plan.units, 4);
        const maintenanceUnits = plan.units * monthlyReplacementShare(plan.goodName);
        current.maintenanceBacklogWork = rn(current.maintenanceBacklogWork + maintenanceUnits, 4);
        const materialMultiplier = stockpiled ? 1 : REPAIR_MATERIAL_MULTIPLIER;
        appendOrder("state", state.i, marketId, { ...plan, kind: "maintenance" }, maintenanceUnits, materialMultiplier);
        current.lastSettledMonth = month;
      }
    }

    for (const burg of getWorldContext().pack.burgs) {
      const plan = burgToolsPlan(burg);
      if (!plan || !burg.i) continue;
      const good = goodsByName.get(plan.goodName);
      const marketId = marketByBurg.get(burg.i);
      if (!good || !marketId) continue;
      const key = ownerKey("burg", burg.i, good.i);
      const asset = assetByKey.get(key);
      if (!asset) continue;
      const outstanding = ordersByKey.get(orderKey("burg", burg.i, good.i, "newBuild"));
      const plannedUnits = outstanding ? Math.max(0, outstanding.requestedUnits - outstanding.completedUnits) : 0;
      const addedUnits = Math.max(0, plan.units - asset.serviceableUnits - plannedUnits);
      if (addedUnits > 0) appendOrder("burg", burg.i, marketId, plan, addedUnits, 1);
      asset.targetUnits = rn(plan.units, 4);
      asset.maintenanceBacklogWork = rn(asset.maintenanceBacklogWork + plan.units * DURABLE_MAINTENANCE_RATE, 4);
      appendOrder(
        "burg",
        burg.i,
        marketId,
        { ...plan, kind: "maintenance" },
        plan.units * DURABLE_MAINTENANCE_RATE,
        0.15
      );
      asset.lastSettledMonth = month;
    }

    const forecasts = this.buildMaterialForecasts(orders, goodsById);
    const forecastByOrder = new Map<number, boolean>();
    for (const forecast of forecasts) {
      for (const orderId of forecast.workOrderIds) {
        if (forecast.projectedShortage > 0) forecastByOrder.set(orderId, true);
      }
    }
    for (const order of orders) {
      if (order.completedUnits >= order.requestedUnits) order.status = "completed";
      else order.status = forecastByOrder.get(order.id) ? "waitingMaterials" : "queued";
    }

    setMetallurgAssetLedgers(nextAssets);
    setMetallurgWorkOrders(orders);
    setMetallurgMaterialForecasts(forecasts);
    setMetallurgNextWorkOrderId(nextOrderId);
    return true;
  }

  getMaterialForecasts(): readonly MetallurgMaterialForecast[] {
    return getMetallurgMaterialForecasts();
  }

  /**
   * Forecasts only unfinished State military work. Local Burg tool maintenance remains visible in
   * the overview, but it must not create taxpayer-funded strategic procurement orders.
   */
  getStateMaterialForecasts(): readonly MetallurgMaterialForecast[] {
    const goodsById = new Map(getGoods().map(good => [good.i, good]));
    const stateOrders = getMetallurgWorkOrders().filter(
      order => order.ownerKind === "state" && order.status !== "completed"
    );
    return this.buildMaterialForecasts(stateOrders, goodsById);
  }

  /** Re-reads stock and live cargo without creating another month's worth of work. */
  refreshMaterialForecasts(): void {
    const goodsById = new Map(getGoods().map(good => [good.i, good]));
    setMetallurgMaterialForecasts(this.buildMaterialForecasts(getMetallurgWorkOrders(), goodsById));
  }

  /**
   * Moves a bounded share of domestic material stock to each State's arsenal market before
   * workshops choose their recipes. A military order represents a State program, so leaving
   * Iron Ingot at one domestic market and Charcoal at another must not permanently block it.
   * Ordinary Burg work remains strictly local.
   */
  stageStateMilitaryMaterials(): boolean {
    type MaterialDemand = { stateId: number; destinationMarketId: number; goodId: number; units: number };
    const demands = new Map<string, MaterialDemand>();
    for (const order of getMetallurgWorkOrders()) {
      if (order.ownerKind !== "state" || order.status === "completed") continue;
      const outstandingUnits = Math.max(0, order.requestedUnits - order.completedUnits);
      if (outstandingUnits <= 0.001) continue;
      for (const material of order.materials) {
        const key = `${order.ownerId}:${order.destinationMarketId}:${material.goodId}`;
        const units = material.units * (outstandingUnits / Math.max(0.001, order.requestedUnits));
        const existing = demands.get(key);
        if (existing) existing.units += units;
        else {
          demands.set(key, {
            stateId: order.ownerId,
            destinationMarketId: order.destinationMarketId,
            goodId: material.goodId,
            units
          });
        }
      }
    }

    const burgs = getWorldContext().pack.burgs;
    let changed = false;
    for (const demand of Array.from(demands.values()).toSorted(
      (left, right) =>
        left.stateId - right.stateId ||
        left.destinationMarketId - right.destinationMarketId ||
        left.goodId - right.goodId
    )) {
      // Economy state may be restored before Markets.sync() rebuilds its lookup cache.
      const destination = getMarkets().find(market => market.i === demand.destinationMarketId);
      if (!destination || burgs[destination.centerBurgId]?.state !== demand.stateId) continue;
      let remaining = Math.max(0, demand.units - (destination.goods[demand.goodId]?.stock ?? 0));
      if (remaining <= 0.001) continue;

      const sources = getMarkets()
        .filter(
          source =>
            source.i !== destination.i &&
            burgs[source.centerBurgId]?.state === demand.stateId &&
            (source.goods[demand.goodId]?.stock ?? 0) > 0.001
        )
        .toSorted(
          (left, right) =>
            (right.goods[demand.goodId]?.stock ?? 0) - (left.goods[demand.goodId]?.stock ?? 0) || left.i - right.i
        );
      for (const source of sources) {
        if (remaining <= 0.001) break;
        const sourceGood = source.goods[demand.goodId];
        if (!sourceGood) continue;
        const transferred = rn(Math.min(remaining, sourceGood.stock / 3), 4);
        if (transferred <= 0) continue;
        setStock(sourceGood, demand.goodId, rn(Math.max(0, sourceGood.stock - transferred), 4), "metallurg.transfer");
        const destinationGood = destination.goods[demand.goodId] ?? { stock: 0, price: sourceGood.price };
        postStock(destinationGood, demand.goodId, transferred, "metallurg.transfer", 4);
        destination.goods[demand.goodId] = destinationGood;
        recordGoodFlow({
          direction: "transfer",
          category: "military",
          goodId: demand.goodId,
          units: transferred,
          marketId: source.i
        });
        recordGoodFlow({
          direction: "transfer",
          category: "military",
          goodId: demand.goodId,
          units: transferred,
          marketId: destination.i
        });
        remaining -= transferred;
        changed = true;
      }
    }
    return changed;
  }

  /**
   * Converts unfinished local orders into the same demand signal used by strategic production.
   * This is deliberately a read-only adapter: generic production still owns worker allocation,
   * recipes, ingredient purchasing, and finished-Good market delivery.
   */
  getProductionDemandByGood(marketId: number): ReadonlyMap<number, MetallurgProductionDemand> {
    const demandByGood = new Map<number, MetallurgProductionDemand>();
    const materialNeeds = new Map<number, { units: number; priorityCycles: number }>();
    const addDemand = (goodId: number, units: number, priorityCycles: number): void => {
      if (units <= 0.001) return;
      const existing = demandByGood.get(goodId);
      if (existing) {
        existing.outstandingUnits += units;
        existing.priorityCycles = Math.max(existing.priorityCycles, priorityCycles);
        return;
      }
      demandByGood.set(goodId, { goodId, outstandingUnits: units, priorityCycles });
    };

    const market = getMarkets().find(candidate => candidate.i === marketId);
    const openOrders = getMetallurgWorkOrders().filter(
      order =>
        order.destinationMarketId === marketId &&
        order.status !== "completed" &&
        order.requestedUnits - order.completedUnits > 0.001
    );
    // Finished goods already in the market fill the orders after production (fulfillFromMarkets),
    // so only the rest is made. The gross backlog let a month's small maintenance order put the
    // supply market's strategic stage to work every month, heaping up unsold Arms
    // (port-freight-queue-and-warehouses.md §10.31).
    const grossByProduct = new Map<number, number>();
    for (const order of openOrders) {
      const outstandingUnits = order.requestedUnits - order.completedUnits;
      grossByProduct.set(order.productGoodId, (grossByProduct.get(order.productGoodId) ?? 0) + outstandingUnits);
    }
    const unmetShare = new Map<number, number>();
    for (const [goodId, gross] of grossByProduct) {
      const inStock = Math.max(0, market?.goods[goodId]?.stock ?? 0);
      unmetShare.set(goodId, Math.max(0, gross - inStock) / gross);
    }

    for (const order of openOrders) {
      const outstandingUnits =
        (order.requestedUnits - order.completedUnits) * (unmetShare.get(order.productGoodId) ?? 1);
      if (outstandingUnits <= 0.001) continue;
      const priorityCycles = order.kind === "maintenance" || order.ownerKind === "state" ? 2 : 1;
      addDemand(order.productGoodId, outstandingUnits, priorityCycles);
      const requestedUnits = Math.max(0.001, order.requestedUnits);
      for (const material of order.materials) {
        // Every forge order must also create its renewable recipe inputs (especially Charcoal),
        // rather than consuming an initial local stock and then leaving the order stalled. Only the
        // State's own orders did, so the town smiths' Tools orders found no Charcoal: the generic
        // demand signal never counts forge goods, which households do not buy at market
        // (docs/plan/farm-labour-calibration.md §17).
        const units = material.units * (outstandingUnits / requestedUnits);
        if (!(units > 0.001)) continue;
        const existing = materialNeeds.get(material.goodId);
        if (existing) {
          existing.units += units;
          existing.priorityCycles = Math.max(existing.priorityCycles, priorityCycles);
        } else materialNeeds.set(material.goodId, { units, priorityCycles });
      }
    }
    // Materials already in the market are not made again. An order stalled on its Iron Ingot kept
    // asking for its whole Charcoal every month, and the colliers heaped it up unsold.
    for (const [goodId, need] of materialNeeds) {
      const inStock = Math.max(0, market?.goods[goodId]?.stock ?? 0);
      addDemand(goodId, need.units - inStock, need.priorityCycles);
    }
    return demandByGood;
  }

  /**
   * Transfers finished market Goods into open orders after generic production has run. This is
   * the single completion path for Arms, Arrows, Gunpowder, Bullets, and Muskets; MilitaryResources therefore only
   * consumes their non-forge operational inputs and cannot double-consume finished equipment.
   */
  fulfillFromMarkets(): boolean {
    const orders = getMetallurgWorkOrders();
    const assets = getMetallurgAssetLedgers();
    const assetsByKey = new Map(
      assets.map(asset => [ownerKey(asset.ownerKind, asset.ownerId, asset.productGoodId), asset])
    );
    let changed = false;

    for (const order of orders.toSorted((left, right) => {
      const leftPriority = left.ownerKind === "state" ? 1 : 0;
      const rightPriority = right.ownerKind === "state" ? 1 : 0;
      return rightPriority - leftPriority || left.id - right.id;
    })) {
      if (order.status === "completed") continue;
      const outstandingUnits = Math.max(0, order.requestedUnits - order.completedUnits);
      if (outstandingUnits <= 0.001) continue;
      const delivered = this.consumeFinishedGoods(order, outstandingUnits);
      if (!(delivered > 0)) continue;

      const workPerUnit = order.requestedUnits > 0 ? order.plannedWork / order.requestedUnits : 0;
      order.completedUnits = rn(Math.min(order.requestedUnits, order.completedUnits + delivered), 4);
      order.completedWork = rn(Math.min(order.plannedWork, order.completedWork + delivered * workPerUnit), 4);
      order.status = order.completedUnits >= order.requestedUnits - 0.001 ? "completed" : "inProgress";
      order.updatedMonth = currentMonthIndex();

      const asset = assetsByKey.get(ownerKey(order.ownerKind, order.ownerId, order.productGoodId));
      if (asset) {
        if (order.kind === "newBuild" || order.kind === "replacement") {
          asset.serviceableUnits = rn(Math.min(asset.targetUnits, asset.serviceableUnits + delivered), 4);
        }
        if (order.kind === "maintenance") {
          asset.maintenanceBacklogWork = rn(Math.max(0, asset.maintenanceBacklogWork - delivered * workPerUnit), 4);
        }
      }
      if (order.ownerKind === "state") {
        const good = getGoods().find(candidate => candidate.i === order.productGoodId);
        if (good) MilitaryResources.recordFinishedGoodsDelivery(order.ownerId, good.name, delivered);
      }
      changed = true;
    }

    const goodsById = new Map(getGoods().map(good => [good.i, good]));
    for (const asset of assets) {
      if (asset.ownerKind !== "state") continue;
      const goodName = goodsById.get(asset.productGoodId)?.name;
      if (!isFirearmGood(goodName) && goodName !== "Artillery") continue;
      const activated = this.activateEquipmentGatedRegiments(asset.ownerId, goodName, asset.serviceableUnits);
      changed ||= activated;
    }

    if (changed) {
      setMetallurgWorkOrders(orders);
      setMetallurgAssetLedgers(assets);
    }
    return changed;
  }

  /**
   * Assigns State-owned firearms to the dormant regiment slots created by
   * `initialFirearmsUnstocked`. Equipment remains in the arsenal when no recruit can be drawn;
   * a later monthly fulfillment pass retries the same assignment without placing another order.
   */
  private activateEquipmentGatedRegiments(
    stateId: number,
    goodName: FirearmGoodName | "Artillery",
    serviceableUnits: number
  ): boolean {
    const world = getWorldContext();
    const state = world.pack.states[stateId];
    if (!state?.i || state.removed || !state.military?.length) return false;

    const unitMatchesGood = isFirearmGood(goodName) ? isFirearm : isArtillery;
    const peoplePerUnit =
      Math.max(1, world.populationRate || 1) / (isFirearmGood(goodName) ? getFirearmLotsPerPoint() : 1);
    let equippedPeople = 0;
    for (const regiment of state.military) {
      for (const [unitName, rawCount] of Object.entries(regiment.u)) {
        if (unitMatchesGood(unitName)) equippedPeople += rawCount;
      }
    }

    let availablePeople = Math.max(0, serviceableUnits * peoplePerUnit - equippedPeople);
    if (!(availablePeople > 0)) return false;

    let changed = false;
    for (const regiment of state.military) {
      for (const [unitName, targetPeople] of Object.entries(regiment.plannedU ?? {})) {
        if (!unitMatchesGood(unitName) || availablePeople <= 0) continue;
        const activePeople = regiment.u[unitName] ?? 0;
        const wantedPeople = Math.max(0, targetPeople - activePeople);
        if (!(wantedPeople > 0)) continue;

        const equipmentLimitedPeople = Math.min(wantedPeople, availablePeople);
        const hasManpowerLedger = Boolean(world.pack.cells?.i?.length);
        const recruitedPeople =
          isManpowerSimEnabled() && hasManpowerLedger
            ? removeCivilianMalePeople(world.pack, stateId, equipmentLimitedPeople, {
                preferredProvince: regiment.homeProvince
              })
            : equipmentLimitedPeople;
        if (!(recruitedPeople > 0)) continue;

        regiment.u[unitName] = activePeople + recruitedPeople;
        regiment.a += recruitedPeople;
        regiment.t += recruitedPeople;
        regiment.icon = Military.getEmblem(regiment);
        if (world.pack.cells?.province && world.pack.provinces) {
          regiment.name = Military.getName(regiment, state.military);
          Military.generateNote(regiment, state);
        }
        availablePeople -= recruitedPeople;
        changed = true;
      }
    }
    return changed;
  }

  /**
   * State armories first draw from their canonical supply market, then directly appropriate
   * the same finished Good from the State's other markets. This prevents a completed Musket
   * from becoming unusable solely because it was made in another city of its owner State.
   */
  private consumeFinishedGoods(order: MetallurgWorkOrder, requestedUnits: number): number {
    const category = order.ownerKind === "state" ? "military" : "burgDemand";
    // The order's owner buys the goods from the market (docs/plan/market-stock-draw-payments.md §3.3).
    const { pack } = getWorldContext();
    const ownerState = order.ownerKind === "state" ? pack.states?.[order.ownerId] : undefined;
    const payer: StockDrawPayer | undefined =
      order.ownerKind === "state"
        ? ownerState && !ownerState.removed
          ? { kind: "state", state: ownerState }
          : undefined
        : { kind: "burg", burgId: order.ownerId };
    if (!payer) return 0;
    let delivered = Markets.consumeForMetallurg(
      order.destinationMarketId,
      order.productGoodId,
      requestedUnits,
      category,
      payer
    );
    if (order.ownerKind !== "state" || delivered >= requestedUnits - 0.001) return delivered;

    const burgs = pack.burgs;
    const stateMarkets = getMarkets()
      .filter(market => market.i !== order.destinationMarketId && burgs[market.centerBurgId]?.state === order.ownerId)
      .toSorted((left, right) => left.i - right.i);
    for (const market of stateMarkets) {
      const remaining = requestedUnits - delivered;
      if (remaining <= 0.001) break;
      delivered += Markets.consumeForMetallurg(market.i, order.productGoodId, remaining, "military", payer);
    }
    return rn(delivered, 4);
  }

  private buildMaterialForecasts(
    orders: readonly MetallurgWorkOrder[],
    goodsById: ReadonlyMap<number, Good>
  ): MetallurgMaterialForecast[] {
    const forecasts = new Map<string, MetallurgMaterialForecast>();
    const marketById = new Map(getMarkets().map(market => [market.i, market]));
    const inboundByMarketAndGood = new Map<string, number>();
    for (const caravan of getCaravans()) {
      // Cargo lying in a port warehouse for its ship is on its way as well (§10.19).
      if ((caravan.state !== "transit" && !isAtPort(caravan)) || caravan.buyerType !== "market") continue;
      for (const payload of caravan.payload) {
        const key = `${caravan.buyer}:${payload.goodId}`;
        inboundByMarketAndGood.set(key, (inboundByMarketAndGood.get(key) ?? 0) + payload.units);
      }
    }
    for (const order of orders) {
      if (order.status === "completed") continue;
      for (const material of order.materials) {
        if (!goodsById.has(material.goodId)) continue;
        const key = `${order.destinationMarketId}:${material.goodId}`;
        const existing = forecasts.get(key);
        if (existing) {
          existing.requiredUnits = rn(existing.requiredUnits + material.units, 4);
          existing.workOrderIds.push(order.id);
          continue;
        }
        const market = marketById.get(order.destinationMarketId);
        const stock = market?.goods[material.goodId]?.stock ?? 0;
        forecasts.set(key, {
          marketId: order.destinationMarketId,
          goodId: material.goodId,
          requiredUnits: rn(material.units, 4),
          availableMarketStock: rn(stock, 4),
          inboundUnits: rn(inboundByMarketAndGood.get(key) ?? 0, 4),
          projectedShortage: 0,
          workOrderIds: [order.id]
        });
      }
    }
    for (const forecast of forecasts.values()) {
      forecast.projectedShortage = rn(
        Math.max(0, forecast.requiredUnits - forecast.availableMarketStock - forecast.inboundUnits),
        4
      );
    }
    return Array.from(forecasts.values()).toSorted(
      (left, right) => left.marketId - right.marketId || left.goodId - right.goodId
    );
  }
}

export const MetallurgWork = new MetallurgWorkModule();
