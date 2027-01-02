// Usage: run.mts <map.fmg> <geojson|none|raw> <months> <mode> <out prefix> [checkpoint every N months]
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const R = (process.env.SRC_ROOT ?? "/home/projects/Fantasy-Map-Generator") + "/src/", E = R + "extensions/economy/";
const { worldContext: w } = await import(R + "context/worldContext.ts");
const { simulationContext: sim } = await import(R + "context/simulationContext.ts");
const { planGeoJsonImport } = await import(R + "generators/geoJsonPlan.ts");
const { parseGeoJsonImport } = await import(R + "io/geoJsonImport.ts");
const { DEFAULT_GEO_JSON_APPLY_OPTIONS: options } = await import(R + "types/geoJsonApply.ts");
const { advanceWorld, createNodeSimulationHost, loadWorld } = await import(R + "simulation/adapters/node.ts");
const { simEvents } = await import(R + "simulation/events.ts");
const { importGeoJsonIntoWorld } = await import(R + "simulation/geoJsonImport.ts");
const { addTickStepObserver } = await import(R + "generators/tickProfiler.ts");
const { getMarkets, getGoods, getBurgMarketLedgers, getMarketById } = await import(E + "context/trade.ts");
const { getFoodImportAttempts, getFoodImportFlows } = await import(E + "generators/foodImportNetwork.ts");
const { getUrbanLaborIntakes, getMobileAdultCohorts } = await import(E + "context/population.ts");
const { getHouseholdWealth, setHouseholdWealthFlowObserver } = await import(E + "generators/burgMarketLedgers.ts");
const { getGrainArbitrageFlows } = await import(E + "generators/grainArbitrage.ts");
const { addStockLedger } = await import(E + "generators/stockMoves.ts");
const { mapSetting } = await import(R + "extensions/hostCore.ts");
const [map, file, months, mode, out, every = "12"] = process.argv.slice(2), t0 = Date.now(), log = out + ".jsonl";
const host = createNodeSimulationHost(); await loadWorld(host, new Uint8Array(readFileSync(map)));
if (file !== "none") {
  const p = parseGeoJsonImport([{ name: "f", text: readFileSync(file, "utf8") }]); if (!p.ok) throw new Error(p.error);
  const plan = planGeoJsonImport(p.document, { pack: w.pack, georef: w.options.earthRegion, graphWidth: w.graphWidth, graphHeight: w.graphHeight, mapCoordinates: w.mapCoordinates });
  await importGeoJsonIntoWorld({ request: { document: p.document, plan: plan!, options }, dispatch: (e: any) => simEvents.dispatchEvent(e) });
}
const before = mapSetting("ruralUrbanMigration"); if (mode !== "keep") (w.options as any).ruralUrbanMigration = mode;
const r = (x: any, d = 3) => typeof x === "number" && Number.isFinite(x) ? +x.toFixed(d) : x;
const live = (): any[] => w.pack.burgs.filter((b: any) => b.i && !b.removed);
const first = new Map<number, number>(live().map(b => [b.i, b.population]));
const TIERS = ["ge40", "p10_40", "p2_10", "lt2", "new"];
const tier = (i: number) => { const p = first.get(i); return p === undefined ? 4 : p >= 40 ? 0 : p >= 10 ? 1 : p >= 2 ? 2 : 3; };
const track = live().sort((a, b) => b.population - a.population).slice(0, 45).map(b => b.i), tracked = new Set(track);
writeFileSync(log, JSON.stringify({ meta: true, map, file, migrationBefore: before, mode: mapSetting("ruralUrbanMigration"), seed: w.seed, rate: w.populationRate, urbanization: w.urbanization, tiers: TIERS, first: [...first].map(([i, p]) => [i, w.pack.burgs[i].name, r(p, 2)]) }) + "\n");

// Population change by the step it happened in, towns' household money by step, goods by channel.
let popBy: Record<string, number[]> = {}, cash: Record<string, Record<number, number>> = {}, moves: Record<string, number> = {}, fuel: any = {};
const stack: string[] = []; let last = [0, 0, 0, 0, 0];
const totals = () => { const t = [0, 0, 0, 0, 0]; for (const b of w.pack.burgs as any[]) if (b.i && !b.removed) t[tier(b.i)] += b.population; return t; };
const mark = () => { const now = totals(), k = stack.at(-1) ?? "-"; for (let i = 0; i < 5; i++) { const d = now[i] - last[i]; if (d) (popBy[k] ??= [0, 0, 0, 0, 0])[i] += d; } last = now; };
const wood = () => getGoods().find((g: any) => g.name === "Wood")?.i, coal = () => getGoods().find((g: any) => g.name === "Coal")?.i, peat = () => getGoods().find((g: any) => g.name === "Peat")?.i;
const fuelStock = (m: any) => [wood(), peat(), coal()].map(g => r(m.goods[g!]?.stock, 1)), fuelPrice = (m: any) => [wood(), peat(), coal()].map(g => r(m.goods[g!]?.price, 2));
addTickStepObserver({
  enter(l: string) { mark(); stack.push(l); if (l === "production:householdHeating") { fuel = { before: Object.fromEntries((getMarkets() as any[]).map(m => [m.i, [fuelStock(m), fuelPrice(m)]])), purse: Object.fromEntries(live().map(b => [b.i, r(getHouseholdWealth(b.i), 1)])) }; } },
  exit(l: string) { mark(); stack.pop(); if (l === "production:householdHeating") { fuel.after = Object.fromEntries((getMarkets() as any[]).map(m => [m.i, fuelStock(m)])); fuel.left = Object.fromEntries(live().map(b => [b.i, r(getHouseholdWealth(b.i), 1)])); } }
});
setHouseholdWealthFlowObserver((b: number, a: number) => { if (!tracked.has(b)) return; const k = stack.join(">") || "-"; const o = cash[k] ??= {}; o[b] = (o[b] ?? 0) + a; });
addStockLedger({ post(g: number, c: string, d: number, s: string) { const n = getGoods()[g - 1]?.i === g ? getGoods()[g - 1] : getGoods().find((x: any) => x.i === g); if (!n) return; const staple = n.tags.includes("stapleCrop") || n.tags.includes("stapleFood"); if (!staple && !["Wood", "Peat", "Coal"].includes(n.name)) return; const k = `${staple ? "staple" : n.name}|${s}|${c}`; moves[k] = (moves[k] ?? 0) + d; } });
const show = () => {
  const l = live(), m: any[] = getMarkets(), intake = new Map((getUrbanLaborIntakes() as any[]).map(x => [x.burgId, x]));
  const groups = TIERS.map((name, k) => { const g = l.filter(b => tier(b.i) === k), sum = (f: (b: any) => number) => g.reduce((t, b) => t + (f(b) || 0), 0), pop = sum(b => b.population), start = k < 4 ? [...first].filter(([i]) => tier(i) === k).reduce((t, [, p]) => t + p, 0) : 0;
    return { name, n: g.length, pop: r(pop, 1), ch: start ? r(pop / start, 4) : null, cap: r(sum(b => b.demographics?.capacity), 1), eff: r(sum(b => b.demographics?.effectiveCapacity ?? b.demographics?.capacity), 1), cold: r(sum(b => b.population * (b.coldExposure ?? 0)) / (pop || 1)), coldN: g.filter(b => b.coldExposure >= 0.3).length, food: r(sum(b => b.population * (b.foodSecurity ?? 1)) / (pop || 1), 4), hungry: g.filter(b => b.foodSecurity < 0.95).length, over: g.filter(b => b.demographics && b.population > (b.demographics.effectiveCapacity ?? b.demographics.capacity)).length, offered: r(g.reduce((t, b) => t + (intake.get(b.i)?.offeredAdults ?? 0), 0)), settled: r(g.reduce((t, b) => { const k = intake.get(b.i); return t + (k ? k.offeredAdults - k.remainingAdults : 0); }, 0)) }; });
  const why: any = {}; for (const a of getFoodImportAttempts()) why[a.outcome] = (why[a.outcome] ?? 0) + 1;
  const townPop = new Map<number, number>(); for (const b of l) townPop.set(b.market, (townPop.get(b.market) ?? 0) + b.population);
  appendFileSync(log, JSON.stringify({ t: Math.round((Date.now() - t0) / 1000), rss: Math.round(process.memoryUsage().rss / 1e6), date: `${sim.currentYear}-${sim.currentMonth}-${sim.currentDay}`,
    urban: r(l.reduce((t, b) => t + b.population, 0), 1), rural: r([...w.pack.cells.pop].reduce((a: number, b: number) => a + b, 0), 1), mobile: r((getMobileAdultCohorts() as any[]).reduce((t, c) => t + c.maleAdults + c.femaleAdults, 0)), groups,
    popBy: Object.fromEntries(Object.entries(popBy).filter(([, v]) => v.some(x => Math.abs(x) > 0.005)).map(([k, v]) => [k, v.map(x => r(x))])),
    cash: Object.fromEntries(Object.entries(cash).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([b, a]) => [b, r(a, 0)]))])),
    moves: Object.fromEntries(Object.entries(moves).map(([k, v]) => [k, r(v, 1)])), arbitrage: getGrainArbitrageFlows().map((f: any) => [f.fromMarketId, f.toMarketId, r(f.loaded, 0), r(f.exporterPrice, 2), r(f.importerPrice, 2), r(f.costPerUnit, 2)]), imports: { why, volume: r(getFoodImportFlows().reduce((t: number, f: any) => t + f.volume, 0), 0), flows: getFoodImportFlows().map((f: any) => [f.fromMarketId, f.toMarketId, r(f.volume, 0), r(f.travelDays, 1)]) },
    markets: m.map(x => { const L = x.foodLedger ?? {}, h = x.heatingLedger ?? {}, W = x.woodSupply ?? {}; return { i: x.i, c: w.pack.burgs[x.centerBurgId]?.name, town: r(townPop.get(x.i) ?? 0, 1), cash: r(x.marketTreasury?.balance, 0), need: r(L.importNeed, 0), got: r(L.satisfiedImport, 0), exp: r(L.exportable, 0), stock: r((L.foodStockAge0 ?? 0) + (L.foodStockAge1 ?? 0) + (L.foodStockAge2 ?? 0) + (L.foodStockAge3 ?? 0), 0), target: r(L.targetStock, 0), urbanNeed: r(L.urbanNeed, 0), eat: L.monthlyConsumption ? [L.monthlyConsumption.urbanNeed, L.monthlyConsumption.urbanSupplied, L.monthlyConsumption.urbanBudgetGap, L.monthlyConsumption.urbanStockGap].map((v: any) => r(v, 1)) : null, heat: [h.heatingDemand, h.woodConsumption, h.coalConsumption, h.unmetHeating, h.selfSuppliedWood, h.effectiveTemperature].map((v: any) => r(v, 1)), wood: [W.ruralFuelDemand, W.ruralFuelWood, W.marketWood, W.stockAfterSupply, W.smoothedDraw].map((v: any) => r(v, 1)), fb: fuel.before?.[x.i], fa: fuel.after?.[x.i] }; }),
    big: track.map(i => w.pack.burgs[i]).filter((b: any) => b && !b.removed).map((b: any) => { const d = b.demographics ?? {}, k: any = intake.get(b.i); return { i: b.i, n: b.name, p: r(b.population, 2), ch: r(b.population / first.get(b.i)!, 4), cap: r(d.capacity, 1), eff: r(d.effectiveCapacity, 1), age: [d.children, d.maleAdults, d.femaleAdults, d.elders].map(x => r(x, 1)), food: r(b.foodSecurity), cold: r(b.coldExposure), water: r(b.waterSecurity), jobs: k ? [r(k.offeredAdults), r(k.offeredAdults - k.remainingAdults)] : null, mk: b.market, purse: [fuel.purse?.[b.i], fuel.left?.[b.i]] }; }),
    coldTowns: l.filter(b => b.coldExposure > 0.05).map(b => [b.i, r(b.population, 2), r(b.coldExposure, 2), b.market, fuel.purse?.[b.i], fuel.left?.[b.i]]) }) + "\n");
  popBy = {}; cash = {}; moves = {};
};
last = totals(); show();
const save = async (n: number) => writeFileSync(`${out}-m${n}.fmg`, await host.saveArchive());
await save(0);
for (let i = 1; i <= Number(months); i++) { await advanceWorld(host, { months: 1 }); show(); if (i % Number(every) === 0) await save(i); }
host.dispose(); process.exit(0);
