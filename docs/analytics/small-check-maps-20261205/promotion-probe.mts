// Promotion probe (docs/analytics/small-check-maps-20261205.md §7, T17): the quarry / volcanic / construction / mine
// marketId drift inside the economy's fmg:settlement-promoted handler — after Markets.addMarket, after the catchments
// are redrawn (Markets.expandTerritories) and after reanchorBurgWorks (logged as MineOperations.reanchorOperations is
// entered) — then after the handler, at the January hiring review and at each month's end. From the root:
//   npx tsx docs/analytics/small-check-maps-20261205/promotion-probe.mts <map.fmg> '<fmg-market-settings JSON or "">' <months>
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const SRC = pathToFileURL(resolve("src")).href;
const { createNodeSimulationHost } = await import(`${SRC}/simulation/adapters/node.ts`);
const R = `${SRC}/extensions/economy/`;
const [file, settings, months] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(file);
await host.loadArchive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), { timeline: { mode: "continue" } });
const ws: Record<string, string> = { ...(host.simulation.worldSettings ?? {}), "fmg-caravan-raids": "off" };
if (settings) ws["fmg-market-settings"] = settings;
(host.simulation as any).worldSettings = ws;
await host.prepare();
const ctx: any = await import(`${R}economyContext.ts`);
const world = ctx.getWorldContext();
const date = () => `${host.simulation.currentYear}-${host.simulation.currentMonth}-${host.simulation.currentDay}`;
const drift = () => {
  const col = ctx.getMarketCellColumn();
  const rows: string[] = [];
  for (const [name, ops] of [["quarry", ctx.getQuarryOperations()], ["volcanic", ctx.getVolcanicOperations()], ["construction", ctx.getConstructionOperations()]] as const) {
    const off: string[] = [];
    for (const o of ops as any[]) {
      const b = world.pack.burgs[o.burgId];
      if (b && !b.removed && o.marketId !== (col[b.cell] || b.market || 0)) off.push(`${o.burgId}:${o.marketId}->${col[b.cell] || b.market || 0}`);
    }
    rows.push(`${name}=${off.length}/${(ops as any[]).length}${off.length ? `[${off.join(" ")}]` : ""}`);
  }
  const deposits = new Map(ctx.getMineralDeposits().map((d: any) => [d.i, d]));
  const active = ctx.getMineOperations().filter((o: any) => o.active);
  const mines = active.filter((o: any) => { const d: any = deposits.get(o.depositId); return d && !d.exhausted && col[d.cell] && o.marketId !== col[d.cell]; }).length;
  rows.push(`mine=${mines}/${active.length}`);
  return rows.join(" ");
};
const { Markets } = await import(`${R}generators/markets-generator.ts`);
const { MineOperations } = await import(`${R}generators/mineOperations.ts`);
const { InnFacilities } = await import(`${R}generators/innFacilities.ts`);
const add = Markets.addMarket.bind(Markets);
(Markets as any).addMarket = (id: number, o: any) => { const m = add(id, o); console.log(`  addMarket(${id}) at ${date()} -> ${m ? m.i : null}; drift after add: ${drift()}`); return m; };
const exp = Markets.expandTerritories.bind(Markets);
(Markets as any).expandTerritories = (...a: any[]) => { const r = exp(...a); console.log(`  expandTerritories at ${date()}; drift: ${drift()}`); return r; };
const rea = MineOperations.reanchorOperations.bind(MineOperations);
(MineOperations as any).reanchorOperations = () => { console.log(`  reanchorOperations at ${date()}; drift before (after reanchorBurgWorks): ${drift()}`); return rea(); };
const settle = InnFacilities.settleAnnual.bind(InnFacilities);
InnFacilities.settleAnnual = () => { const d = drift(); const done = settle(); if (done) console.log(`  annual review at ${date()} drift: ${d}`); return done; };
const { simEvents } = await import(`${SRC}/simulation/events.ts`);
simEvents.addEventListener("fmg:settlement-promoted", (e: any) => console.log(`promoted ${JSON.stringify(e.detail)} at ${date()}; drift after handler: ${drift()} markets=${ctx.getMarkets().map((m: any) => `${m.i}@${m.centerBurgId}`)}`));
console.log(`start ${date()} burgs=${world.pack.burgs.length} markets=${ctx.getMarkets().map((m: any) => `${m.i}@${m.centerBurgId}`)} drift: ${drift()}`);
for (let i = 0; i < Number(months); i++) {
  host.advance({ months: 1 });
  await new Promise(r => setImmediate(r));
  console.log(`month -> ${date()} burgs=${world.pack.burgs.length} drift: ${drift()}`);
}
host.dispose();
