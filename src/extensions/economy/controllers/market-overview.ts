import {
  getAppServices,
  getExportStagingLots,
  getMarketCellColumn,
  getMerchantOrganizations,
  getMineOperations,
  getSaltworks,
  getStateSaltLedgers,
  getWorldContext
} from "@/extensions/economy/economyContext";
import {
  getBurgMarketLedger,
  getDominantMerchant,
  getMerchantName,
  syncBurgMarketLedgers
} from "@/extensions/economy/generators/burgMarketLedgers";
import { getFoodLedgerSummary } from "@/extensions/economy/generators/foodLedgerSummary";
import { Goods } from "@/extensions/economy/generators/goods-generator";
import { Markets } from "@/extensions/economy/generators/markets-generator";
import type { TransportAssetOrder } from "@/extensions/economy/generators/marketTypes";
import { getUncommittedTradeCapital, MerchantTradeCapital } from "@/extensions/economy/generators/merchantTradeCapital";
import { MerchantTransportAssets } from "@/extensions/economy/generators/merchantTransportAssets";
import {
  getMineOwner,
  getMineOwnerOptions,
  getMineStateId,
  getRightOwnerAccount,
  getRightOwnerOptions,
  getTownRightAccount,
  getTownRightOwner,
  setMineOwner,
  setTownRightOwner
} from "@/extensions/economy/generators/rightsOwnership";
import type { RightOwner } from "@/extensions/economy/generators/rightsOwnershipTypes";
import type { SaltworksOwner } from "@/extensions/economy/generators/saltLogisticsTypes";
import {
  getSaltOwnerAccount,
  getSaltworksOperator,
  getSaltworksOwner,
  getSaltworksOwnerOptions,
  setSaltworksOwner
} from "@/extensions/economy/generators/saltOwnership";
import { configureSaltPolicy, setSaltPolicyAutomatic } from "@/extensions/economy/generators/saltPolicy";
import { TradeLogisticsSettings } from "@/extensions/economy/generators/tradeLogisticsSettings";
import { TransportAssetOrders } from "@/extensions/economy/generators/transportAssetOrders";
import {
  type MarketOverviewBurgMerchantRow,
  type MarketOverviewRow,
  type MarketOverviewTransportAssetRow,
  type MarketOverviewTransportOrderRow,
  setMarketOverviewState
} from "@/extensions/economy/store/marketOverviewState";
import { tip } from "@/extensions/hostServices";
import type { Burg } from "@/extensions/hostTypes";
import { downloadFile, getFileName, openDialog } from "@/extensions/hostUi";
import { rn } from "@/extensions/hostUtils";
import i18n from "@/i18n";
import { open as openMarketDealsOverview } from "./market-deals-overview";
import { open as openMarketTradeOpportunities } from "./marketTradeOpportunities";

let activeMarketId = 0;

export function open(marketId: number): void {
  const market = Markets.get(marketId);
  if (!market) {
    tip(i18n.t("messages.marketOverview.invalidMarketSelectedMarket"), true, "error", 5000);
    return;
  }

  activeMarketId = marketId;
  openDialog("marketOverview", { marketId });
  refreshMarketOverview();
}

export function renameActiveMarket(name: string): void {
  const market = Markets.get(activeMarketId);
  if (!market) return;

  market.name = name.trim() || undefined;
  setMarketOverviewState({ name: market.name || "" });
}

export function resetActiveMarketName(): void {
  const market = Markets.get(activeMarketId);
  if (!market) return;

  market.name = undefined;
  setMarketOverviewState({ name: "" });
}

export function openActiveMarketDeals(): void {
  if (!activeMarketId) return;
  openMarketDealsOverview(activeMarketId);
}

export function openTradeOpportunities(): void {
  openMarketTradeOpportunities();
}

export function getTransportAssetOrderBlueprints() {
  return TransportAssetOrders.getBlueprints();
}

export function createPlayerTransportOrder({
  blueprintId,
  quantity,
  budgetLimit
}: {
  blueprintId: TransportAssetOrder["blueprintId"];
  quantity: number;
  budgetLimit: number;
}): boolean {
  const order = TransportAssetOrders.createOrder({
    marketId: activeMarketId,
    blueprintId,
    quantity,
    budgetLimit,
    requestedBy: "player"
  });
  if (!order) {
    tip(i18n.t("messages.marketOverview.enterPositiveWholeQuantity"), true, "error", 5000);
    return false;
  }
  refreshMarketOverview();
  return true;
}

export function cancelTransportAssetOrder(orderId: number): boolean {
  if (!TransportAssetOrders.cancel(orderId)) return false;
  refreshMarketOverview();
  return true;
}

function saltPolicyStateIds(): Set<number> {
  const { pack } = getWorldContext();
  const ids = new Set(pack.burgs.filter(b => b?.i && !b.removed && b.market === activeMarketId).map(b => b.state ?? 0));
  const column = getMarketCellColumn();
  for (const cell of pack.cells.i)
    if (column[cell] === activeMarketId && pack.cells.h[cell] >= 20) ids.add(pack.cells.state[cell]);
  for (const work of getSaltworks()) if (work.marketId === activeMarketId) ids.add(work.stateId);
  ids.delete(0);
  return ids;
}

export function proposeActiveSaltPolicy(
  stateId: number,
  mode: "open" | "monopoly",
  taxRate: number,
  compulsory: boolean
): boolean {
  if (!saltPolicyStateIds().has(stateId)) return false;
  const accepted = configureSaltPolicy(stateId, mode, taxRate, compulsory);
  if (!accepted) tip(i18n.t("messages.marketOverview.saltPolicyProposalWas"), true, "error", 5000);
  refreshMarketOverview();
  return accepted;
}
export function automateActiveSaltPolicy(stateId: number, automated: boolean): void {
  if (!saltPolicyStateIds().has(stateId)) return;
  setSaltPolicyAutomatic(stateId, automated);
  refreshMarketOverview();
}

export function assignSaltworksOwner(operationId: number, value: string): boolean {
  const match = /^(state|burg|church|private|holding|province):([1-9]\d*)$/.exec(value);
  const operation = getSaltworks().find(o => o.i === operationId && o.marketId === activeMarketId);
  if (!operation || !match) return false;
  if (!setSaltworksOwner(operationId, { kind: match[1] as SaltworksOwner["kind"], id: Number(match[2]) })) {
    tip(i18n.t("messages.marketOverview.selectedSaltOwnerUnavailable"), true, "error", 5000);
    refreshMarketOverview();
    return false;
  }
  refreshMarketOverview();
  return true;
}

export function assignMineOwner(operationId: number, value: string): boolean {
  const match = /^(state|church|burg|private|holding|province):([1-9]\d*)$/.exec(value);
  const operation = getMineOperations().find(o => o.i === operationId && o.marketId === activeMarketId);
  if (!operation || !match) return false;
  if (!setMineOwner(operationId, { kind: match[1] as RightOwner["kind"], id: Number(match[2]) })) {
    tip(i18n.t("messages.marketOverview.selectedMineOwnerUnavailable"), true, "error", 5000);
    refreshMarketOverview();
    return false;
  }
  refreshMarketOverview();
  return true;
}

export function assignTownRightOwner(kind: "mill" | "market", burgId: number, value: string): boolean {
  const match = /^(state|church|burg|private|holding|province):([1-9]\d*)$/.exec(value);
  const burg = getWorldContext().pack.burgs[burgId];
  if (!match || !burg?.i || burg.removed || burg.market !== activeMarketId) return false;
  if (!setTownRightOwner(kind, burgId, { kind: match[1] as RightOwner["kind"], id: Number(match[2]) })) {
    tip(i18n.t("messages.marketOverview.selectedOwnerUnavailableOwnership"), true, "error", 5000);
    refreshMarketOverview();
    return false;
  }
  refreshMarketOverview();
  return true;
}

export function refreshMarketOverview(): void {
  const market = Markets.get(activeMarketId);
  if (!market) {
    tip(i18n.t("messages.marketOverview.invalidMarketSelectedMarket"), true, "error", 5000);
    return;
  }

  const centerBurg = getWorldContext().pack.burgs[market.centerBurgId] as Burg | undefined;
  if (!centerBurg || centerBurg.removed) {
    tip(i18n.t("messages.marketOverview.invalidMarketSelectedMarket2"), true, "error", 5000);
    return;
  }

  syncBurgMarketLedgers();

  const rows: MarketOverviewRow[] = [];
  for (const [goodId, marketGood] of Object.entries(market.goods)) {
    const good = Goods.get(Number(goodId));
    if (!good) continue;
    rows.push({
      goodId: good.i,
      goodName: good.name,
      goodColor: good.color,
      goodStroke: Goods.getStroke(good.color),
      goodIcon: good.icon,
      stock: rn(marketGood.stock, 2),
      price: rn(marketGood.price, 2)
    });
  }

  const center = getWorldContext().pack.burgs[market.centerBurgId];
  const state = getWorldContext().pack.states[center?.state || 0];
  const coaId = `stateCOA${state.i}`;
  const COArenderer = getAppServices().COArenderer;
  if (state && COArenderer) COArenderer.trigger(coaId, state.coa);

  const burgs = getWorldContext().pack.burgs.filter(b => !b.removed && b.market === market.i);
  const burgMerchantRows = getBurgMerchantRows(burgs);
  const totalUnits = Object.values(market.goods).reduce((sum, mg) => sum + mg.stock, 0);
  const transportAssetRows: MarketOverviewTransportAssetRow[] = MerchantTransportAssets.getAvailability(market.i);
  const transportOrderRows: MarketOverviewTransportOrderRow[] = TransportAssetOrders.getOrders(market.i).map(order => {
    const blueprint = TransportAssetOrders.getBlueprints().find(candidate => candidate.id === order.blueprintId);
    const materials = blueprint
      ? Object.entries(blueprint.materialNames).map(([name, units]) => ({
          name,
          units: units * order.quantity
        }))
      : [];
    const requiredWorkPoints = (blueprint?.requiredWorkPoints ?? 0) * order.quantity;
    return {
      id: order.id,
      requestedBy: order.requestedBy,
      blueprintName: blueprint ? formatTransportAssetName(blueprint.id) : order.blueprintId,
      quantity: order.quantity,
      completedQuantity: order.completedQuantity,
      workPoints: order.workPoints,
      requiredWorkPoints,
      progressPercent: requiredWorkPoints ? Math.min(100, rn((order.workPoints / requiredWorkPoints) * 100, 0)) : 0,
      materials,
      budgetLimit: order.budgetLimit,
      fundedAmount: order.fundedAmount,
      status: order.status,
      blockedReason: order.blockedReason
    };
  });
  const transportCargoCapacitySlots = transportAssetRows.reduce(
    (sum, row) => sum + row.total * row.cargoCapacitySlots,
    0
  );
  const transportReadyCapacitySlots = transportAssetRows.reduce(
    (sum, row) => sum + row.available * row.cargoCapacitySlots,
    0
  );
  const occupiedTransportSlots = transportAssetRows.reduce(
    (sum, row) => sum + (row.reserved + row.inTransit) * row.cargoCapacitySlots,
    0
  );

  MerchantTradeCapital.ensureTradeCapital(market);
  const tradeWorkingCapital = market.marketTreasury?.tradeWorkingCapital ?? 0;
  const tradeCapitalLocked = market.marketTreasury?.tradeCapitalLocked ?? 0;
  const tradeCapitalAvailable = getUncommittedTradeCapital(market.marketTreasury);

  const stagingLots = getExportStagingLots().filter(lot => lot.marketId === market.i && lot.units > 0);
  const exportStagingUnits = stagingLots.reduce((sum, lot) => sum + lot.units, 0);
  const exportStagingValue = stagingLots.reduce((sum, lot) => sum + lot.units * lot.unitCost, 0);
  const organization = getMerchantOrganizations().find(org => org.homeMarketId === market.i);
  const foodLedger = getFoodLedgerSummary(market.foodLedger);

  setMarketOverviewState({
    marketId: market.i,
    name: market.name || "",
    defaultName: centerBurg.name || `Market ${market.i}`,
    owner: state ? { coaId, name: state.fullName || state.name } : null,
    rows,
    saltworksRows: getSaltworks()
      .filter(o => o.marketId === market.i)
      .map(o => ({
        id: o.i,
        owner: { ...getSaltworksOwner(o) },
        settlementOwner: o.settlementOwner ? { ...o.settlementOwner } : undefined,
        cash: getSaltOwnerAccount(o, false)?.balance ?? null,
        operator: { ...getSaltworksOperator(o) },
        operatingCash: getSaltOwnerAccount(o)?.balance ?? null,
        output: o.monthlyOutputBags,
        receipts: o.monthlyWholesaleReceived ?? 0,
        expenses: (o.monthlyWagesPaid ?? 0) + (o.monthlyFuelPaid ?? 0) + (o.monthlyFreightPaid ?? 0),
        options: getSaltworksOwnerOptions(o)
      })),
    mineRows: getMineOperations()
      .filter(o => o.marketId === market.i)
      .map(o => {
        const owner = getMineOwner(o);
        return {
          id: o.i,
          owner: owner ? { ...owner } : null,
          cash: owner ? (getRightOwnerAccount(owner, getMineStateId(o))?.balance ?? null) : null,
          annualOutputTons: Object.values(o.annualOutputTons ?? {}).reduce((sum, tons) => sum + (tons ?? 0), 0),
          options: getMineOwnerOptions(o)
        };
      }),
    townRightRows: getWorldContext()
      .pack.burgs.filter(b => b?.i && !b.removed && b.market === market.i)
      .flatMap(b =>
        (["mill", "market"] as const).map(kind => {
          const owner = getTownRightOwner(kind, b.i!);
          return {
            kind,
            burgId: b.i!,
            burgName: b.name || `#${b.i}`,
            owner: owner ? { ...owner } : null,
            cash: getTownRightAccount(kind, b.i!)?.balance ?? null,
            options: getRightOwnerOptions(b.state ?? 0)
          };
        })
      ),
    saltPolicyRows: [...saltPolicyStateIds()].flatMap(id => {
      const country = getWorldContext().pack.states[id];
      if (!country?.i || country.removed) return [];
      const policy = country.saltPolicy;
      const ledger = getStateSaltLedgers().find(l => l.stateId === id);
      return [
        {
          stateId: id,
          name: country.name,
          mode: policy?.mode ?? "open",
          taxRate: policy?.taxRate ?? 0,
          automated: policy?.automated ?? true,
          compulsoryPurchase: policy?.compulsoryPurchase ?? false,
          unrest: policy?.unrest ?? 0,
          revolt: policy?.revolt ?? false,
          decision: policy?.lastDecision,
          taxPaid: ledger?.monthlySaltTaxPaid ?? 0,
          taxFarmPaid: ledger?.monthlySaltTaxFarmPaid ?? 0,
          smuggled: ledger?.monthlySmuggledBags ?? 0,
          unmetQuota: ledger?.monthlyUnmetQuotaBags ?? 0
        }
      ];
    }),
    burgMerchantRows,
    transportAssetRows,
    transportOrderRows,
    cellsCount: getMarketCellColumn().reduce((count, marketCellId) => count + (marketCellId === market.i ? 1 : 0), 0),
    burgsCount: burgs.length,
    totalStock: rn(totalUnits, 2),
    agTechStockPercent: rn((market.agTechStock ?? 0) * 100, 0),
    transportCargoCapacitySlots,
    transportReadyCapacitySlots,
    transportUtilizationPercent: transportCargoCapacitySlots
      ? rn((occupiedTransportSlots / transportCargoCapacitySlots) * 100, 0)
      : 0,
    tradeWorkingCapital: rn(tradeWorkingCapital, 2),
    tradeCapitalLocked: rn(tradeCapitalLocked, 2),
    tradeCapitalAvailable: rn(tradeCapitalAvailable, 2),
    exportStagingLotCount: stagingLots.length,
    exportStagingUnits: rn(exportStagingUnits, 2),
    exportStagingValue: rn(exportStagingValue, 2),
    merchantOrganizationName: organization?.name ?? "",
    sailScheduleLabel: `Days ${TradeLogisticsSettings.getOptions().sailDays.join(" / ")} each month`,
    foodLedger: foodLedger
      ? {
          localProduction: rn(foodLedger.localProduction, 2),
          quarterlyNeed: rn(foodLedger.quarterlyNeed, 2),
          importedFood: rn(foodLedger.importedFood, 2),
          importSharePercent: rn(foodLedger.importShare * 100, 1),
          reserveGap: rn(foodLedger.reserveGap, 2),
          stock: rn(foodLedger.stock, 2),
          stockMonths: rn(foodLedger.stockMonths, 1)
        }
      : null
  });
}

function formatTransportAssetName(assetId: TransportAssetOrder["blueprintId"]): string {
  return assetId === "pack-train" ? "Pack train" : `${assetId[0].toUpperCase()}${assetId.slice(1)}`;
}

function getBurgMerchantRows(burgs: Burg[]): MarketOverviewBurgMerchantRow[] {
  return burgs
    .filter((burg): burg is Burg & { i: number } => Boolean(burg.i))
    .map(burg => {
      const ledger = getBurgMarketLedger(burg.i);
      const dominant = getDominantMerchant(ledger);
      const rivals =
        ledger?.merchants
          .filter(merchant => merchant.characterId !== dominant?.characterId)
          .sort((a, b) => b.share - a.share || b.revenue - a.revenue)
          .slice(0, 3)
          .map(merchant => `${getMerchantName(merchant.characterId)} ${merchant.share.toFixed(1)}%`)
          .join(", ") || "None";

      return {
        burgId: burg.i,
        burgName: burg.name || `Burg ${burg.i}`,
        topMerchantName: getMerchantName(dominant?.characterId),
        topMerchantId: dominant?.characterId,
        topShare: dominant?.share ?? 0,
        topRevenue: dominant?.revenue ?? 0,
        rivals
      };
    })
    .sort((a, b) => b.topRevenue - a.topRevenue || a.burgName.localeCompare(b.burgName));
}

export function downloadStockCsv(): void {
  const market = Markets.get(activeMarketId);
  if (!market) return;

  let csv = "Good,Stock,Buy Price,Sell Price\n";
  for (const [goodId, marketGood] of Object.entries(market.goods)) {
    const good = Goods.get(Number(goodId));
    if (!good) continue;
    const buyPrice = rn(Markets.customerBuyPrice(marketGood.price, market.centerBurgId, good.i), 2);
    const sellPrice = rn(Markets.customerSellPrice(marketGood.price, market.centerBurgId, good.i), 2);
    csv += `${[good.name, rn(marketGood.stock, 2), buyPrice, sellPrice].join(",")}\n`;
  }
  downloadFile(csv, `${getFileName("Market")}.csv`);
}
