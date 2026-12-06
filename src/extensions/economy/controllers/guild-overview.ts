import { getGuildChapters, getGuildKnowledgeStocks, getWorldContext } from "@/extensions/economy/economyContext";
import { collectGuildPractitioners, getGuildBonus } from "@/extensions/economy/generators/guildKnowledge";
import { type GuildOverviewRow, setGuildOverviewState } from "@/extensions/economy/store/guildOverviewState";
import { openDialog } from "@/extensions/hostUi";
import { rn } from "@/extensions/hostUtils";

/**
 * Debug/transparency view over every Burg-scoped craft guild's technique stock and private
 * treasury (GuildKnowledgeStock, docs/plan/knowledge-guild-system.md), in the same spirit as the
 * Employment Overview panel. Reads already-persisted state from the last annual settlement
 * (GuildKnowledge.settleAnnual / GuildTreasury.settleAnnual) — it does not recompute anything live.
 */
export function open(): void {
  openDialog("guildOverview");
  refreshGuildOverview();
}

export function refreshGuildOverview(): void {
  const world = getWorldContext();
  const burgs = world.pack.burgs;
  const states = world.pack.states ?? [];
  const chapters = new Set(getGuildChapters().map(chapter => `${chapter.burgId}:${chapter.domain}`));

  const workersByKey = collectGuildPractitioners();
  const rows: GuildOverviewRow[] = [];
  for (const entry of getGuildKnowledgeStocks()) {
    const burg = burgs[entry.burgId];
    if (!burg?.i || burg.removed) continue;
    const key = `${entry.burgId}:${entry.domain}`;

    rows.push({
      id: key,
      burgId: entry.burgId,
      burgName: burg.name || `Burg ${entry.burgId}`,
      stateId: burg.state ?? 0,
      stateName: (burg.state ? states[burg.state]?.name : undefined) ?? "—",
      domain: entry.domain,
      status: chapters.has(key) ? "chapter" : "informal",
      workers: rn(workersByKey.get(key)?.workers ?? 0, 1),
      stock: rn(entry.stock, 3),
      bonus: rn(getGuildBonus(entry.burgId, entry.domain), 3),
      treasury: rn(entry.treasury, 2)
    });
  }

  rows.sort((a, b) => b.stock - a.stock);
  setGuildOverviewState({ rows });
}
