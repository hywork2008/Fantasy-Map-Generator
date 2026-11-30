import { readFileSync } from "node:fs";
const P = "/Users/h-yamaguchi/Projects/fmg-2/src";
import { getWorldContext } from "/Users/h-yamaguchi/Projects/fmg-2/src/extensions/economy/context/economyApi";
import { getCultivatedArea, getFarmLaborRequired, getYieldPerArea, getCropLaborCoverage } from "/Users/h-yamaguchi/Projects/fmg-2/src/extensions/economy/context/agriculture";
import { createNodeSimulationHost } from "/Users/h-yamaguchi/Projects/fmg-2/src/simulation/adapters/node";
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(process.argv[2])));
await host.prepare();
const { pack, populationRate = 1000 } = getWorldContext();
const c = pack.cells, ha = getCultivatedArea(), lab = getFarmLaborRequired(), y = getYieldPerArea(), cov = getCropLaborCoverage();
const bands: Record<string, { ha: number; days: number; people: number; adults: number; yieldHa: number; cells: number; covHa: number }> = {};
let pop = 0, adults = 0;
for (const i of c.i) {
  if (c.h[i] < 20) continue;
  const p = (c.pop[i] ?? 0) * populationRate; const a = ((c.maleAdults?.[i] ?? 0) + (c.femaleAdults?.[i] ?? 0)) * populationRate;
  pop += p; adults += a;
  if (!(ha[i] > 0)) continue;
  const dph = (lab[i] * populationRate * 140) / ha[i];
  const yb = y[i] < 250 ? "low" : "high"; const k0 = dph < 25 ? "<25" : dph < 30 ? "25-30" : dph < 35 ? "30-35" : dph < 45 ? "35-45" : dph < 60 ? "45-60" : ">=60";
  const prec = getWorldContext().grid?.cells.prec?.[c.g?.[i] ?? i] ?? 0; const k = yb + ":" + (getWorldContext().biomesData.name[c.biomeCode[i]] ?? c.biomeCode[i]) + (yb === "low" ? "" : ""); const b = (bands[k] ??= { ha: 0, days: 0, people: 0, adults: 0, yieldHa: 0, cells: 0, covHa: 0 });
  b.ha += ha[i]; b.days += lab[i] * populationRate * 140; b.people += p; b.adults += a; b.yieldHa += y[i] * ha[i]; b.cells++; b.covHa += (cov[i] ?? 1) * ha[i]; (b as any).prec = ((b as any).prec ?? 0) + prec * ha[i];
}
const out: Record<string, unknown> = { adultShare: adults / pop };
for (const [k, b] of Object.entries(bands)) out[k] = { cells: b.cells, haShare: 0, ha: Math.round(b.ha), daysPerHa: +(b.days / b.ha).toFixed(1), yield: Math.round(b.yieldHa / b.ha), haPerHead: +(b.ha / b.people).toFixed(2), labourShare: +(b.days / 140 / b.adults).toFixed(2), coverage: +(b.covHa / b.ha).toFixed(2), precMm: Math.round(((b as any).prec / b.ha) * 100) };
console.log(JSON.stringify(out, null, 1));
