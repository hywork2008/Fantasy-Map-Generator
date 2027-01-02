// Usage: territory.mts <dump.json>: re-plans the market network offline, outside the game code, to test the hypotheses.
import { readFileSync } from "node:fs";
import Alea from "alea"; import FlatQueue from "flatqueue";
const d = JSON.parse(readFileSync(process.argv[2], "utf8")), { cells: c, burgs, W, H } = d;
const live = burgs.filter((b: any) => b && !b.removed), by = (n: string) => live.find((b: any) => b.n === n);
const spacing = (n: number) => ((W + H) * 2) / n ** 0.6, dist = (a: any, b: any) => Math.hypot(a.x - b.x, a.y - b.y), km = (px: number) => px * d.scale * (/mi/.test(d.unit ?? "") ? 1.609 : 1);
console.log("canvas", W, H, "scale", d.scale, d.unit, "slots", d.slots, "live", live.length, "spacing px", spacing(d.slots).toFixed(1), "km", km(spacing(d.slots)).toFixed(0), "land cells", c.h.filter((h: number) => h >= 20).length);
type Opt = { rnd?: () => number; noise?: boolean; grow?: number; factor?: number; capital?: number };
export function plan(o: Opt = {}) { const rnd = o.rnd ?? Alea(d.seed), why: any = {};
  const s = burgs.map((b: any) => { let q = b?.pop || 0; if (b?.capital) q *= o.capital ?? 2.5; if (b?.port) q *= 1.2; const n = rnd(); q *= o.noise === false ? 1 : n * 2 + 0.5; return { b, q }; }).sort((x: any, y: any) => y.q - x.q);
  let min = (spacing(d.slots) * (o.factor ?? 1)) | 0; const out: any[] = [];
  for (const { b, q } of s) { if (!b || b.removed) continue; const near = out.filter(k => dist(k, b) < min).sort((x, y) => dist(x, b) - dist(y, b))[0]; if (near) why[b.n] ??= { by: near.n, d: Math.round(dist(near, b)), min, q: Math.round(q) }; else { out.push(b); min += o.grow ?? 1; } }
  return { centers: out.map(b => b.i), why, min }; }
type Cost = { state?: number; water?: number; non?: number; island?: number; max?: number };
export function flood(centers: number[], k: Cost = {}) { const S = k.state ?? 100, mk = new Uint16Array(c.h.length), cost: number[] = [], via = new Int32Array(c.h.length).fill(-1), q = new FlatQueue<any>();
  centers.forEach((i, n) => { const b = burgs[i]; mk[b.cell] = n + 1; cost[b.cell] = 1; q.push({ cell: b.cell, m: n + 1, b, pr: 0 }, 0); });
  while (q.length) { const e = q.pop()!; for (const n of c.c[e.cell]) { let x = 10; if (c.h[n] < 20) { x += k.water ?? 50; if (e.b.port !== c.f[n]) x += k.non ?? 50; } else { if (c.f[e.b.cell] !== c.f[n]) x += k.island ?? 100; if (c.state[n] && e.b.state !== c.state[n]) x += S; }
    const t = e.pr + x; if (k.max && t > k.max) continue; if (!cost[n] || t < cost[n]) { cost[n] = t; via[n] = e.cell; q.push({ cell: n, m: e.m, b: e.b, pr: t }, t); if (c.h[n] < 20 && !c.good[n]) continue; mk[n] = e.m; } } }
  return { mk, cost, via }; }
const big = live.filter((b: any) => b.pop >= 40).sort((a: any, b: any) => b.pop - a.pop);
export function report(name: string, centers: number[], mk: Uint16Array, full = false) { const land = centers.map((_, n) => { let k = 0; for (let i = 0; i < mk.length; i++) if (mk[i] === n + 1 && c.h[i] >= 20) k++; return k; }), tot = land.reduce((a, b) => a + b, 0), sorted = [...land].sort((a, b) => b - a);
  const pops = centers.map((_, n) => live.filter((b: any) => mk[b.cell] === n + 1).reduce((t: number, b: any) => t + b.pop, 0));
  const extent = centers.map((i, n) => { const ds = live.filter((b: any) => mk[b.cell] === n + 1).map((b: any) => km(dist(b, burgs[i]))); return ds.length ? Math.max(...ds) : 0; });
  const share: any = {}; for (const b of big) (share[mk[b.cell]] ??= []).push(b.n);
  console.log(`\n## ${name}: ${centers.length} markets; land cells max ${sorted[0]} (${(100 * sorted[0] / tot).toFixed(0)}%) median ${sorted[sorted.length >> 1]}; town radius km max ${Math.max(...extent).toFixed(0)} median ${[...extent].sort((a, b) => a - b)[extent.length >> 1].toFixed(0)}; great towns sharing a market: ${Object.values(share).filter((x: any) => x.length > 1).map((x: any) => x.join("+")).join(" | ") || "none"}; great towns as centres ${big.filter((b: any) => centers.includes(b.i)).length}/${big.length}`);
  if (full) centers.forEach((i, n) => console.log(`  ${n + 1} ${burgs[i].n} pop ${burgs[i].pop.toFixed(1)} [${d.states[burgs[i].state]}] land ${land[n]} towns ${pops[n].toFixed(0)}k radius ${extent[n].toFixed(0)} km  ${(share[n + 1] ?? []).join(",")}`)); }
if (process.argv[1].endsWith("territory.mts")) {
  const real = d.markets.map((m: number[]) => m[1]), own = plan(), f = flood(real);
  console.log("centres reproduced:", JSON.stringify(own.centers) === JSON.stringify(real), "territories differing cells:", f.mk.reduce((t: number, m: number, i: number) => t + (m !== (c.market[i] ? d.markets.findIndex((x: number[]) => x[0] === c.market[i]) + 1 : 0) ? 1 : 0), 0));
  report("as in the map", real, f.mk, true);
  console.log("\nwhy great towns are not centres:"); for (const b of big) if (!own.centers.includes(b.i)) console.log(" ", b.n, JSON.stringify(own.why[b.n]), "to km", own.why[b.n] ? km(own.why[b.n].d).toFixed(0) : "");
  const pairs: any[] = []; for (const a of big) for (const b of big) if (a.i < b.i) pairs.push([a.n, b.n, Math.round(dist(a, b)), Math.round(km(dist(a, b)))]); console.log("closest great towns:", JSON.stringify(pairs.sort((x, y) => x[2] - y[2]).slice(0, 12)));
  report("border cost 0", real, flood(real, { state: 0 }).mk, true);
  report("border cost 30", real, flood(real, { state: 30 }).mk);
  // Chance a great town is a centre over other noise draws.
  const hit: any = {}; const N = 300; let n23 = 0; for (let k = 0; k < N; k++) { const p = plan({ rnd: Alea(`t${k}`) }); n23 += p.centers.length; for (const b of big) if (p.centers.includes(b.i)) hit[b.n] = (hit[b.n] ?? 0) + 1; } console.log("\nshare of draws as a centre:", big.map((b: any) => `${b.n} ${((hit[b.n] ?? 0) / N * 100).toFixed(0)}%`).join(", "), "mean centres", (n23 / N).toFixed(1));
  for (const [n, o, k] of [["no noise", { noise: false }, {}], ["no growing spacing", { grow: 0 }, {}], ["spacing x0.5, no growth", { grow: 0, factor: 0.5 }, {}], ["spacing x0.5, no growth, no noise, border 30", { grow: 0, factor: 0.5, noise: false }, { state: 30 }], ["spacing x0.35, no growth, no noise, border 30", { grow: 0, factor: 0.35, noise: false }, { state: 30 }]] as any) { const p = plan(o); report(n, p.centers, flood(p.centers, k).mk); }
}
