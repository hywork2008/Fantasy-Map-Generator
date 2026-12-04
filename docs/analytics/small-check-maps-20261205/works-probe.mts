// Burg works probe (docs/analytics/small-check-maps-20261205.md, T15): volcanic deliveries against the burg's
// current market, settlement report residuals and undeclared moves, and the quarry / volcanic / construction
// marketId drift right after each command. Run from the repository root:
//   npx tsx docs/analytics/small-check-maps-20261205/works-probe.mts <map.fmg> "3,markets,1,add:42,1,remove:4,1"
// Plan items: a number advances that many months; markets|minerals|economy regenerate that target;
// add:<burgId> and remove:<marketId> are the Markets dialog's commands.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const SRC = pathToFileURL(resolve("src")).href;
const { createNodeSimulationHost } = await import(`${SRC}/simulation/adapters/node.ts`);
const R = `${SRC}/extensions/economy/`;
const [file, plan = "3,markets,1,markets,1,markets,1,minerals,1,economy,1"] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(file);
await host.loadArchive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), { timeline: { mode: "continue" } });
(host.simulation as any).worldSettings = { ...(host.simulation.worldSettings ?? {}), "fmg-caravan-raids": "off" };
await host.prepare();

const ctx: any = await import(`${R}economyContext.ts`);
const { Markets } = await import(`${R}generators/markets-generator.ts`);
const { VolcanicOperations } = await import(`${R}generators/volcanicOperations.ts`);
const { startSettlementReports } = await import(`${R}generators/settlementReport.ts`);
const world = ctx.getWorldContext();
const VOLCANIC = new Set(["Volcanic Ash", "Sulfur", "Obsidian"]);

// Deliveries made by VolcanicOperations.produceMonth, with the burg's market at that moment.
const deliveries: { burgId: number; to: number; current: number; good: string; units: number }[] = [];
let current: any = null;
const produce = VolcanicOperations.produceMonth.bind(VolcanicOperations);
VolcanicOperations.produceMonth = () => {
  const ops = ctx.getVolcanicOperations();
  const realAdd = Markets.addMineSupply.bind(Markets);
  (Markets as any).addMineSupply = (marketId: number, goodId: number, amount: number, category?: any) => {
    const supplied = realAdd(marketId, goodId, amount, category);
    const op = current ?? ops.find((o: any) => o.marketId === marketId);
    const burg = world.pack.burgs[op?.burgId];
    deliveries.push({ burgId: op?.burgId, to: marketId, current: ctx.getMarketCellColumn()[burg?.cell] || burg?.market || 0, good: ctx.getGoods().find((g: any) => g.i === goodId)?.name, units: supplied });
    return supplied;
  };
  try { produce(); } finally { (Markets as any).addMineSupply = realAdd; }
};

const reports: any[] = [];
startSettlementReports(report => reports.push(report));

const drift = () => {
  const col = ctx.getMarketCellColumn();
  let off = 0;
  const rows: string[] = [];
  for (const [name, ops] of [["quarry", ctx.getQuarryOperations()], ["volcanic", ctx.getVolcanicOperations()], ["construction", ctx.getConstructionOperations()]] as const) {
    let n = 0;
    for (const o of ops as any[]) {
      const b = world.pack.burgs[o.burgId];
      if (b && !b.removed && o.marketId !== (col[b.cell] || b.market || 0)) n++;
    }
    off += n;
    rows.push(`${name}=${n}/${(ops as any[]).length}`);
  }
  return { off, text: rows.join(" ") };
};
const volcanicMarkets = () =>
  ctx.getVolcanicOperations().map((o: any) => `burg${o.burgId}:op${o.marketId}/now${ctx.getMarketCellColumn()[world.pack.burgs[o.burgId].cell]}${o.active ? "" : "(inactive)"} w=${o.volcanicWorkers}`).join(" ");
const date = () => `${host.simulation.currentYear}-${host.simulation.currentMonth}-${host.simulation.currentDay}`;

console.log(`start ${date()} markets=${ctx.getMarkets().map((m: any) => m.i).join(",")} ${volcanicMarkets()} drift: ${drift().text}`);
const steps = plan.split(",");
for (const step of steps) {
  if (/^\d+$/.test(step)) {
    for (let i = 0; i < Number(step); i++) {
      deliveries.length = 0;
      const before = reports.length;
      host.advance({ months: 1 });
      await new Promise(r => setImmediate(r));
      const wrong = deliveries.filter(d => d.to !== d.current);
      const byGood: Record<string, number> = {};
      for (const d of deliveries) byGood[d.good] = (byGood[d.good] ?? 0) + d.units;
      const rep = reports.slice(before);
      const r = rep.map(x => {
        const goods = x.goods.stocks.filter((g: any) => VOLCANIC.has(g.good)).map((g: any) => `${g.good}:posted=${g.posted.toFixed(2)},res=${g.residual.toExponential(0)}`).join(" ");
        const maxRes = Math.max(0, ...x.goods.stocks.map((g: any) => Math.abs(g.residual)), ...Object.values(x.money.residual).map((v: any) => Math.abs(v)));
        return `[${x.kind} money=${x.conservation.money.toExponential(1)} goods=${x.conservation.goods.toExponential(1)} maxRes=${maxRes.toExponential(1)} undeclared=${JSON.stringify(x.undeclaredMoves ?? [])} ${goods}]`;
      }).join(" ");
      console.log(`month -> ${date()} deliveries=${deliveries.length} wrongMarket=${wrong.length} ${JSON.stringify(Object.fromEntries(Object.entries(byGood).map(([k, v]) => [k, +v.toFixed(3)])))} drift: ${drift().text} ${r}`);
    }
  } else {
    const before = ctx.getVolcanicOperations().map((o: any) => `${o.burgId}:${o.marketId}`).join(" ");
    const [verb, arg] = step.split(":");
    const command =
      verb === "add" ? { name: "markets.add", payload: { burgId: Number(arg) } }
      : verb === "remove" ? { name: "markets.remove", payload: { marketId: Number(arg) } }
      : { name: "regenerate", payload: { target: step } };
    const commit = host.dispatch({ extensionId: "economy", ...command });
    await new Promise(r => setImmediate(r));
    const rp = (commit?.result as any)?.repartition;
    console.log(`${command.name} ${step} result=${JSON.stringify((commit?.result as any)?.marketId ?? null)} at ${date()} markets=${ctx.getMarkets().map((m: any) => `${m.i}@${m.centerBurgId}`).join(",")} absorbed=${JSON.stringify(rp?.absorbed ?? null)} volcanic before=[${before}] after=[${volcanicMarkets()}] drift: ${drift().text}`);
  }
}
host.dispose();
