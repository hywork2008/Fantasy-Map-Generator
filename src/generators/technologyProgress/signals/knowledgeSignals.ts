import { asNumber, asStockArray } from "../sliceReaders";
import type { Pack, SignalMap } from "./signalTypes";

/** The best secret, guild and academy knowledge stocks of each state. */
export function applyKnowledgeStockSignals(map: SignalMap, pack: Pack, economy: Record<string, unknown>): void {
  for (const entry of asStockArray(economy.stateSecretStocks)) {
    if (entry.domain !== "pyrotechnics") continue;
    const stateId = asNumber(entry.stateId);
    const signals = map.get(stateId);
    if (signals) signals.pyrotechnics = Math.max(signals.pyrotechnics, asNumber(entry.stock));
  }

  const guildMax = new Map<string, number>();
  for (const entry of asStockArray(economy.guildKnowledgeStocks)) {
    const burgId = asNumber(entry.burgId);
    const domain = String(entry.domain ?? "");
    const stock = asNumber(entry.stock);
    const burg = pack.burgs?.[burgId];
    if (!burg?.state || !domain) continue;
    const key = `${burg.state}:${domain}`;
    guildMax.set(key, Math.max(guildMax.get(key) ?? 0, stock));
  }
  for (const [key, stock] of guildMax) {
    const [stateIdRaw, domain] = key.split(":");
    const stateId = Number(stateIdRaw);
    const signals = map.get(stateId);
    if (!signals) continue;
    if (domain === "metallurgy") signals.metallurgy = Math.max(signals.metallurgy, stock);
    if (domain === "woodworking") signals.woodworking = Math.max(signals.woodworking, stock);
    if (domain === "printing") signals.printing = Math.max(signals.printing, stock);
    if (domain === "masonry") signals.masonry = Math.max(signals.masonry, stock);
    if (domain === "instruments") signals.instruments = Math.max(signals.instruments, stock);
    if (domain === "glassware") signals.glassware = Math.max(signals.glassware, stock);
    if (domain === "textiles") signals.textiles = Math.max(signals.textiles, stock);
  }

  const academyMax = new Map<string, number>();
  for (const entry of asStockArray(economy.academyKnowledgeStocks)) {
    const domain = String(entry.domain ?? "");
    const burgId = asNumber(entry.burgId);
    const stock = asNumber(entry.stock);
    const burg = pack.burgs?.[burgId];
    if (!burg?.state || !domain) continue;
    const key = `${burg.state}:${domain}`;
    academyMax.set(key, Math.max(academyMax.get(key) ?? 0, stock));
  }
  for (const [key, stock] of academyMax) {
    const [stateIdRaw, domain] = key.split(":");
    const signals = map.get(Number(stateIdRaw));
    if (!signals) continue;
    if (domain === "administration") signals.administration = Math.max(signals.administration, stock);
    if (domain === "medicine") signals.medicine = Math.max(signals.medicine, stock);
    if (domain === "naturalPhilosophy") signals.naturalPhilosophy = Math.max(signals.naturalPhilosophy, stock);
  }
}
