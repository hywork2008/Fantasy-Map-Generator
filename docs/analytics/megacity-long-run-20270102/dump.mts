// Usage: dump.mts <map.fmg> <out.json>: what the market planning reads, for offline analysis.
import { readFileSync, writeFileSync } from "node:fs";
const R = "/home/projects/Fantasy-Map-Generator/src/", E = R + "extensions/economy/";
const { worldContext: w } = await import(R + "context/worldContext.ts");
const { createNodeSimulationHost, loadWorld } = await import(R + "simulation/adapters/node.ts");
const { getMarkets, getGoods } = await import(E + "context/trade.ts");
const { getMarketCellColumn, getGoodCellColumn } = await import(E + "context/cellTables.ts");
const host = createNodeSimulationHost(); await loadWorld(host, new Uint8Array(readFileSync(process.argv[2])));
const c: any = w.pack.cells, good = getGoodCellColumn();
writeFileSync(process.argv[3], JSON.stringify({ seed: w.seed, W: w.graphWidth, H: w.graphHeight, scale: w.distanceScale, unit: (w as any).distanceUnit, geo: w.options.earthRegion, mc: w.mapCoordinates, slots: w.pack.burgs.length,
  cells: { p: [...c.p].map((p: number[]) => p.map(x => +x.toFixed(2))), c: [...c.c], h: [...c.h], f: [...c.f], r: [...(c.r ?? [])], area: [...(c.area ?? [])], state: [...c.state], pop: [...c.pop].map(x => +x.toFixed(3)), g: [...c.g], forest: [...(c.forest ?? c.forestStock ?? [])], good: [...good], market: [...getMarketCellColumn()] }, keys: Object.keys(c),
  burgs: w.pack.burgs.map((b: any) => b.i ? { i: b.i, n: b.name, x: b.x, y: b.y, cell: b.cell, pop: b.population, port: b.port, capital: b.capital, state: b.state, market: b.market, removed: b.removed } : null),
  states: w.pack.states.map((s: any) => s.name), markets: (getMarkets() as any[]).map(m => [m.i, m.centerBurgId]), routes: (w.pack.routes ?? []).map((x: any) => [x.group, x.points.map((p: number[]) => p[2])]) }));
host.dispose(); process.exit(0);
