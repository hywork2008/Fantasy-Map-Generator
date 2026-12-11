import {
  SHIPBUILDING_MATERIAL_IDS,
  type ShipbuildingProcurementStatus,
  type ShipbuildingProcurementStatusRequest
} from "@/extensions/hostTypes";
import { closeDialog, openDialog } from "@/extensions/hostUi";
import type { PortCapacity } from "@/extensions/shipbuilding/generators/portCapacity";
import { getShipClass, getShipSizeTier, type ShipSizeTier } from "@/extensions/shipbuilding/generators/shipClasses";
import type { ShipyardCandidate } from "@/extensions/shipbuilding/generators/shipyardCandidates";
import { getCompletedHulls, getHullsAtBurg, getQueueEntry } from "@/extensions/shipbuilding/generators/shipyardQueue";
import { getShipyardMaterialObservations } from "@/extensions/shipbuilding/generators/strategicMaterialObservations";
import { getWorldContext } from "@/extensions/shipbuilding/shipbuildingContext";
import {
  type ShipyardOverviewRow,
  setShipyardsOverviewState,
  useShipyardsOverviewState
} from "@/extensions/shipbuilding/store/shipyardsOverviewState";
import i18n from "@/i18n";

const SIZE_ORDER: ShipSizeTier[] = ["small", "medium", "large"];

/** A value of the Shipyards overview in the display language (`extensions.shipyards.values.*`). */
function valueText(key: string, values?: Record<string, string | number>): string {
  return i18n.t(`extensions.shipyards.values.${key}`, values ?? {});
}

/** A shipbuilding material (`ShipbuildingMaterialId`, the Good's English name) in the display language. */
function materialName(material: string): string {
  return i18n.t(`economy.goods.names.${material}`, { defaultValue: material });
}

// Economy's `goods`/`markets` no longer augment PackedGraph's type (see
// src/extensions/economy/types.ts); read them structurally like
// strategicMaterialObservations.ts already does, without importing Economy.
type EconomyGoodSnapshot = Readonly<{ i: number; name: string }>;
type EconomyMarketSnapshot = Readonly<{
  i: number;
  goods: Readonly<Record<number, Readonly<{ stock: number; price: number }> | undefined>>;
}>;

function getEconomyGoodsAndMarkets(pack: unknown): {
  goods: readonly EconomyGoodSnapshot[];
  markets: readonly EconomyMarketSnapshot[];
} {
  const record = pack as Record<string, unknown>;
  return {
    goods: Array.isArray(record.goods) ? (record.goods as EconomyGoodSnapshot[]) : [],
    markets: Array.isArray(record.markets) ? (record.markets as EconomyMarketSnapshot[]) : []
  };
}

function buildPortOccupancyLabel(
  burgId: number,
  portCapacity: ReadonlyMap<number, PortCapacity>
): {
  label: string;
  atSeaCount: number;
} {
  const hulls = getHullsAtBurg(burgId);
  const dockedBySize: Record<ShipSizeTier, number> = { small: 0, medium: 0, large: 0 };
  let atSeaCount = 0;

  for (const hull of hulls) {
    const shipClass = getShipClass(hull.shipClassId);
    if (!shipClass) continue;
    if (hull.status === "voyage") {
      atSeaCount++;
      continue;
    }
    dockedBySize[getShipSizeTier(shipClass)]++;
  }

  const capacity = portCapacity.get(burgId);
  const label = SIZE_ORDER.map(size =>
    valueText(`portSize.${size}`, { docked: dockedBySize[size], capacity: capacity?.[size] ?? 0 })
  ).join(", ");

  return { label, atSeaCount };
}

function getMaterialStatusLabel(burgId: number): string {
  const entry = getQueueEntry(burgId);
  if (!entry?.blockedReason) return valueText("supplied");
  if (entry.blockedReason === "economyUnavailable") return valueText("waitingEconomyDisabled");
  if (entry.blockedReason === "noMarket") return valueText("waitingNoMarket");
  if (entry.blockedReason === "missingGood") return valueText("waitingMissingGood");
  if (entry.blockedReason === "insufficientFunds") return valueText("waitingInsufficientFunds");

  const missing = SHIPBUILDING_MATERIAL_IDS.flatMap(material => {
    const amount = entry.missingMaterials?.[material] ?? 0;
    return amount > 0 ? [`${materialName(material)} ${amount.toFixed(2)}`] : [];
  });
  return missing.length ? valueText("waitingFor", { materials: missing.join(", ") }) : valueText("waitingMaterials");
}

function getProcurementStatuses(
  stateId: number | undefined,
  destinationMarketId: number | undefined
): ShipbuildingProcurementStatus[] {
  if (!stateId || !destinationMarketId) return [];
  const detail: ShipbuildingProcurementStatusRequest = { stateId, destinationMarketId };
  document.dispatchEvent(new CustomEvent("fmg:shipbuilding-strategic-procurement-status-request", { detail }));
  return detail.result ?? [];
}

function getStrategicMaterialSummary(
  shipClassId: string,
  marketId: number | undefined,
  procurementStatuses: readonly ShipbuildingProcurementStatus[]
): string {
  const { pack } = getWorldContext();
  const shipClass = getShipClass(shipClassId);
  if (!shipClass) return valueText("unavailable");

  const { goods, markets } = getEconomyGoodsAndMarkets(pack);
  const market = marketId === undefined ? undefined : markets.find(candidate => candidate.i === marketId);
  return getShipyardMaterialObservations(shipClass, goods, market?.goods, procurementStatuses)
    .map(observation => {
      const stock = observation.stock === null ? "—" : observation.stock.toFixed(2);
      const source = observation.sourceStateId
        ? `→${pack.states[observation.sourceStateId]?.name ?? valueText("unknownState")}`
        : "";
      const inTransit =
        observation.inTransit > 0
          ? ` ${valueText("inTransitShort", { amount: observation.inTransit.toFixed(2) })}${source}`
          : "";
      return `${materialName(observation.material)} ${stock}/${observation.annualDemand.toFixed(2)}/${observation.targetReserve.toFixed(2)}${inTransit}`;
    })
    .join(" · ");
}

function getProcurementStatusLabel(
  owner: "state" | "market",
  procurementStatuses: readonly ShipbuildingProcurementStatus[]
): string {
  if (owner === "market") return valueText("merchantQueue");
  const transit = procurementStatuses
    .filter(status => status.inTransit > 0)
    .map(status =>
      valueText("inTransit", { material: materialName(status.material), amount: status.inTransit.toFixed(2) })
    );
  const blocked = procurementStatuses
    .filter(status => status.blockedReason)
    .map(status => `${materialName(status.material)}: ${valueText(`blockedReasons.${status.blockedReason}`)}`);
  if (transit.length) return transit.join(", ");
  if (blocked.length) return valueText("blocked", { reasons: blocked.join(", ") });
  return valueText("noActiveOrder");
}

function buildRows(
  candidates: readonly ShipyardCandidate[],
  portCapacity: ReadonlyMap<number, PortCapacity>
): ShipyardOverviewRow[] {
  const { pack } = getWorldContext();
  const rows: ShipyardOverviewRow[] = [];

  for (const { burgId } of candidates) {
    const burg = pack.burgs[burgId];
    if (!burg || burg.removed) continue;

    const entry = getQueueEntry(burgId);
    if (!entry) continue;

    const shipClass = getShipClass(entry.shipClassId);
    if (!shipClass) continue;

    const ownerId = entry.owner === "state" ? burg.state : burg.i;
    const ownerLabel =
      entry.owner === "state"
        ? (pack.states[ownerId!]?.name ?? valueText("unnamedState"))
        : valueText("merchantOwner", { burg: burg.name ?? "" });
    const procurementStatuses = getProcurementStatuses(entry.owner === "state" ? burg.state : undefined, burg.market);

    const { label: portOccupancyLabel, atSeaCount } = buildPortOccupancyLabel(burgId, portCapacity);

    rows.push({
      burgId,
      burgName: burg.name || valueText("burgId", { id: burgId }),
      x: burg.x,
      y: burg.y,
      owner: entry.owner,
      ownerLabel,
      shipClassName: shipClass.name,
      progressPct: Math.floor((entry.progress / shipClass.buildPointsRequired) * 100),
      completedHulls: getCompletedHulls(entry.owner, ownerId!, shipClass.id),
      materialStatus: getMaterialStatusLabel(burgId),
      strategicMaterialSummary: getStrategicMaterialSummary(shipClass.id, burg.market, procurementStatuses),
      procurementStatus: getProcurementStatusLabel(entry.owner, procurementStatuses),
      portOccupancyLabel,
      atSeaCount
    });
  }

  return rows;
}

export function openShipyardsOverview(
  candidates: readonly ShipyardCandidate[],
  portCapacity: ReadonlyMap<number, PortCapacity>,
  onZoom: (x: number, y: number) => void
): void {
  setShipyardsOverviewState({ isOpen: true, rows: buildRows(candidates, portCapacity), onZoom });
  openDialog("ShipyardsOverviewDialog");
}

/** Called after every simulation tick so an already-open dialog reflects live build progress. */
export function refreshShipyardsOverviewIfOpen(
  candidates: readonly ShipyardCandidate[],
  portCapacity: ReadonlyMap<number, PortCapacity>
): void {
  if (!useShipyardsOverviewState.getState().isOpen) return;
  setShipyardsOverviewState({ rows: buildRows(candidates, portCapacity) });
}

export function closeShipyardsOverview(): void {
  setShipyardsOverviewState({ isOpen: false });
  closeDialog("ShipyardsOverviewDialog");
}
