// Market works probe (docs/analytics/small-check-maps-20261205.md §6, T16): the quarry / volcanic / construction / mine
// marketId drift after each month, each command and at the January hiring review, the dissolutions' unposted money,
// the markets winding down and the cargo that keeps them waiting, and the settlement report residuals. From the root:
//   npx tsx docs/analytics/small-check-maps-20261205/reanchor-probe.mts <map.fmg> '<fmg-market-settings JSON or "">' "<plan>"
// Plan items: N advances N months; dN advances N days; add:<burgId> and remove:<marketId> are the Markets dialog's
// commands; nodemo turns the demographics (and so the January town promotions) off.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const SRC = pathToFileURL(resolve("src")).href;
const { createNodeSimulationHost } = await import(`${SRC}/simulation/adapters/node.ts`);
const R = `${SRC}/extensions/economy/`;
const [file, settings, plan] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(file);
await host.loadArchive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), { timeline: { mode: "continue" } });
const ws: Record<string, string> = { ...(host.simulation.worldSettings ?? {}), "fmg-caravan-raids": "off" };
if (settings) ws["fmg-market-settings"] = settings;
(host.simulation as any).worldSettings = ws;
await host.prepare();

const ctx: any = await import(`${R}economyContext.ts`);
const { InnFacilities } = await import(`${R}generators/innFacilities.ts`);
const { startSettlementReports } = await import(`${R}generators/settlementReport.ts`);
const world = ctx.getWorldContext();
const date = () => `${host.simulation.currentYear}-${host.simulation.currentMonth}-${host.simulation.currentDay}`;

const drift = () => {
  const col = ctx.getMarketCellColumn();
  const rows: string[] = [];
  let off = 0;
  for (const [name, ops] of [["quarry", ctx.getQuarryOperations()], ["volcanic", ctx.getVolcanicOperations()], ["construction", ctx.getConstructionOperations()]] as const) {
    let n = 0;
    for (const o of ops as any[]) {
      const b = world.pack.burgs[o.burgId];
      if (b && !b.removed && o.marketId !== (col[b.cell] || b.market || 0)) n++;
    }
    off += n;
    rows.push(`${name}=${n}/${(ops as any[]).length}`);
  }
  const deposits = new Map(ctx.getMineralDeposits().map((d: any) => [d.i, d]));
  let mines = 0;
  const active = ctx.getMineOperations().filter((o: any) => o.active);
  for (const o of active) {
    const d: any = deposits.get(o.depositId);
    if (d && !d.exhausted && col[d.cell] && o.marketId !== col[d.cell]) mines++;
  }
  off += mines;
  rows.push(`mine=${mines}/${active.length}`);
  const by: Record<string, number> = {};
  for (const o of [...ctx.getQuarryOperations(), ...ctx.getVolcanicOperations(), ...ctx.getConstructionOperations(), ...active]) by[o.marketId] = (by[o.marketId] ?? 0) + 1;
  rows.push(`byMarket=${JSON.stringify(by)}`);
  return { off, text: rows.join(" ") };
};

const settle = InnFacilities.settleAnnual.bind(InnFacilities);
InnFacilities.settleAnnual = () => {
  const d = drift().text;
  if (d.includes("quarry=0/17 volcanic=0/1 construction=0/45")) {} else console.log(`  inn check at ${date()} drift ${d}`);
  const done = settle();
  if (done) console.log(`  annual (inn/employment) at ${date()} drift before: ${d}`);
  return done;
};

const { Markets } = await import(`${R}generators/markets-generator.ts`);
const { startMoneyFlowTotals } = await import(`${R}generators/accounts.ts`);
const { readMoneyBalances } = await import(`${R}generators/moneyBalances.ts`);
const dissolve = Markets.dissolveUnviableMarkets.bind(Markets);
(Markets as any).dissolveUnviableMarkets = () => {
  console.log(`  settlement dissolution step at ${date()}`);
  const wealth = () => Object.fromEntries(ctx.getMarkets().map((m: any) => [m.i, m.foodLedger?.ruralHouseholdWealth]));
  const before = { b: readMoneyBalances(), w: wealth() };
  const flows = startMoneyFlowTotals();
  let out: number[] = [];
  try { out = dissolve(); } finally { flows.stop(); }
  if (out.length) {
    const posted: Record<string, number> = {};
    for (const ch of flows.totals.byStep.values()) for (const kinds of ch.values()) for (const [k, d] of kinds) posted[k] = (posted[k] ?? 0) + d;
    const after = readMoneyBalances();
    const un = Object.keys(after).map(k => [k, after[k] - before.b[k] - (posted[k] ?? 0)]).filter(([, v]: any) => Math.abs(v) > 1e-9);
    console.log(`  dissolved ${out} at ${date()} rural before=${JSON.stringify(before.w)} after=${JSON.stringify(wealth())} unposted=${JSON.stringify(un)}`);
  }
  return out;
};
const reports: any[] = [];
startSettlementReports(r => { reports.push(r); console.log(`  report ${r.kind} closed at ${date()} drift: ${drift().text}`); });
const { marketTrafficInFlight } = await import(`${R}generators/marketDissolution.ts`);
const markets = () => ctx.getMarkets().map((m: any) => `${m.i}@${m.centerBurgId}${m.dissolving ? `(dissolving:${marketTrafficInFlight(m)},low=${m.lowRuralWealthMonths})` : ""}`).join(",");
console.log(`start ${date()} markets=${markets()} drift: ${drift().text}`);
for (const step of plan.split(",")) {
  if (/^d\d+$/.test(step)) {
    host.advance({ days: Number(step.slice(1)) });
    await new Promise(r => setImmediate(r));
    console.log(`  burgs=${world.pack.burgs.length}`);
    console.log(`days -> ${date()} drift: ${drift().text}`);
  } else if (/^\d+$/.test(step)) {
    for (let i = 0; i < Number(step); i++) {
      const before = reports.length;
      host.advance({ months: 1 });
      await new Promise(r => setImmediate(r));
      const r = reports.slice(before).map(x => {
        const maxRes = Math.max(0, ...x.goods.stocks.map((g: any) => Math.abs(g.residual)), ...Object.values(x.money.residual).map((v: any) => Math.abs(v)));
        return `[money=${x.conservation.money.toExponential(1)} goods=${x.conservation.goods.toExponential(1)} maxRes=${maxRes.toExponential(1)} undeclared=${JSON.stringify(x.undeclaredMoves ?? [])}]`;
      }).join(" ");
      for (const x of reports.slice(before)) {
        const big = Object.entries(x.money.residual).filter(([, v]: any) => Math.abs(v) > 1e-6);
        if (big.length) console.log(`  money residual ${JSON.stringify(big)}`);
      }
      for (const m of ctx.getMarkets().filter((m: any) => m.dissolving)) {
        const cs = ctx.getCaravans().filter((c: any) => c.state !== "arrived" && c.state !== "lost" && ((c.sellerType === "market" && c.seller === m.i) || (c.buyerType === "market" && c.buyer === m.i) || c.transportDispatcherMarketId === m.i));
        if (cs.length) console.log(`  market ${m.i} caravans ${JSON.stringify(cs.map((c: any) => ({ id: c.id ?? c.i, state: c.state, s: `${c.sellerType}${c.seller}`, b: `${c.buyerType}${c.buyer}`, d: c.transportDispatcherMarketId, dep: c.departureDate ?? c.departedAt ?? c.startTick, eta: c.arrivalDate ?? c.eta ?? c.arrivalTick, good: c.goodId })))}`);
      }
      console.log(`month -> ${date()} markets=${markets()} drift: ${drift().text} ${r}`);
    }
  } else {
    if (step === "nodemo") { const { optionsStore } = await import(`${SRC}/extensions/hostCore.ts`); optionsStore.setState({ simDemographics: false }); console.log(`simDemographics off`); continue; }
    console.log(`  burgs=${world.pack.burgs.length}`);
    const [verb, arg] = step.split(":");
    const command = verb === "add" ? { name: "markets.add", payload: { burgId: Number(arg) } } : { name: "markets.remove", payload: { marketId: Number(arg) } };
    const commit = host.dispatch({ extensionId: "economy", ...command });
    await new Promise(r => setImmediate(r));
    console.log(`${step} at ${date()} result=${JSON.stringify((commit?.result as any)?.marketId ?? null)} markets=${markets()} drift: ${drift().text}`);
  }
}
host.dispose();
