import { readFileSync } from "node:fs"; import Alea from "alea";
const { plan, flood } = await import("./territory.mts");
const d = JSON.parse(readFileSync(process.argv[2], "utf8")), { cells: c, burgs } = d, real = d.markets.map((m: number[]) => m[1]), name = (i: number) => burgs[i]?.n;
const own = plan().centers; console.log("first difference", own.findIndex((x: number, i: number) => x !== real[i]), "\nown ", own.map(name).join(","), "\nreal", real.map(name).join(","));
for (const o of [{ skip0: true }]) { /* the same draw without the empty slot 0 is not possible: map() visits it */ }
const f = flood(real), id = (n: string) => burgs.findIndex((b: any) => b?.n === n);
for (const n of ["London", "Milan", "Florence", "Genoa", "Cologne", "Ghent"]) { const b = burgs[id(n)]; const rows: string[] = [];
  for (const k of ["Berere", "Paris", "Venice", "Montpellier"]) { const g = flood([id(k)]); let at = b.cell, land = 0, water = 0, foreign = 0; const ck = burgs[id(k)]; while (at >= 0 && at !== ck.cell) { if (c.h[at] < 20) water++; else { land++; if (c.state[at] && c.state[at] !== ck.state) foreign++; } at = g.via[at]; } rows.push(`${k}: cost ${g.cost[b.cell] - 0} (land ${land}, of it foreign ${foreign}, water ${water}, ${Math.round(Math.hypot(b.x - ck.x, b.y - ck.y) * d.scale)} km)`); }
  console.log(n, "[" + d.states[b.state] + "]", "market", name(real[f.mk[b.cell] - 1]), "|", rows.join("; ")); }
const B = burgs[id("Berere")]; const m = d.mc; console.log("Berere", B, "lon", (d.geo.west + B.x / d.W * (d.geo.east - d.geo.west)).toFixed(1), "lat", (d.geo.north - B.y / d.H * (d.geo.north - d.geo.south)).toFixed(1));
const st = new Map<number, number>(); c.state.forEach((s: number, i: number) => { if (c.h[i] >= 20) st.set(s, (st.get(s) ?? 0) + 1); }); console.log([...st].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([s, n]) => `${d.states[s]} ${n}`).join(", "));
