/** Sea cargo that found no hull, kept until ships are ordered for it. */

import { getMerchantTransportLedgers, getWorldContext } from "@/extensions/economy/economyContext";
import { ensureLedger, findLedger } from "./ledgers";

export function recordSeaHullShortfall(marketId: number, cargoSlots: number, portBurgId?: number): void {
  if (!(cargoSlots > 0)) return;
  const ledger = ensureLedger(marketId);
  if (!ledger) return;
  ledger.seaShortfallSlots = (ledger.seaShortfallSlots ?? 0) + cargoSlots;
  if (portBurgId === undefined) return;
  ledger.seaShortfallByPort ??= {};
  ledger.seaShortfallByPort[portBurgId] = (ledger.seaShortfallByPort[portBurgId] ?? 0) + cargoSlots;
}

export function recordTownSeaHullWait(marketId: number, cargoSlots: number, portBurgId: number): void {
  if (!(cargoSlots > 0)) return;
  const ledger = ensureLedger(marketId);
  if (!ledger) return;
  ledger.townSeaWaitByPort ??= {};
  ledger.townSeaWaitByPort[portBurgId] = (ledger.townSeaWaitByPort[portBurgId] ?? 0) + cargoSlots;
}

export function peekSeaShortfallByPortMarket(): Map<number, number> {
  const burgs = getWorldContext().pack.burgs ?? [];
  const byMarket = new Map<number, number>();
  for (const entry of peekSeaShortfallEntries()) {
    const portMarket = entry.portBurgId === undefined ? undefined : burgs[entry.portBurgId]?.market;
    const marketId = typeof portMarket === "number" ? portMarket : entry.marketId;
    byMarket.set(marketId, (byMarket.get(marketId) ?? 0) + entry.slots);
  }
  return byMarket;
}

export function peekSeaShortfallEntries(): { marketId: number; portBurgId?: number; slots: number }[] {
  const entries: { marketId: number; portBurgId?: number; slots: number }[] = [];
  for (const ledger of getMerchantTransportLedgers()) {
    const total = ledger.seaShortfallSlots ?? 0;
    if (!(total > 0)) continue;
    let placed = 0;
    for (const [burgId, slots] of Object.entries(ledger.seaShortfallByPort ?? {})) {
      entries.push({ marketId: ledger.marketId, portBurgId: Number(burgId), slots });
      placed += slots;
    }
    if (total - placed > 0.000001) entries.push({ marketId: ledger.marketId, slots: total - placed });
  }
  return entries;
}

export function peekSeaShortfallPort(marketId: number): number | undefined {
  const ledger = findLedger(marketId);
  const byPort = new Map<number, number>();
  for (const table of [ledger?.seaShortfallByPort, ledger?.townSeaWaitByPort])
    for (const [burgId, slots] of Object.entries(table ?? {}))
      byPort.set(Number(burgId), (byPort.get(Number(burgId)) ?? 0) + slots);
  let best: { burgId: number; slots: number } | undefined;
  for (const [burgId, slots] of byPort) if (!best || slots > best.slots) best = { burgId, slots };
  return best?.burgId;
}

export function takeSeaHullShortfall(marketId: number): number {
  const ledger = findLedger(marketId);
  if (!ledger) return 0;
  const townWait = Object.values(ledger.townSeaWaitByPort ?? {}).reduce((sum, slots) => sum + slots, 0);
  const shortfall = (ledger.seaShortfallSlots ?? 0) + townWait;
  ledger.seaShortfallSlots = undefined;
  ledger.seaShortfallByPort = undefined;
  ledger.townSeaWaitByPort = undefined;
  return shortfall;
}
