// Trial of docs/plan/town-wall-valuation-1300.md §4: town walls by their length, on the reference walls and a map.
// Usage (repo root): npx tsx <this> [map.fmg]   (no map: the reference walls only)
import { readFileSync } from "node:fs";
import { MASONRY_PER_M3, EARTHWORK_PER_M3 } from "../../../src/buildings/materials/castleValuation";
import { estimateFortPhysicalBill } from "../../../src/buildings/materials/fortEstimate";
import { addPhysicalBills, evaluatePhysicalBill, getSiteSourcedShare, PENCE_PER_SP, scalePhysicalBill } from "../../../src/buildings/materials/valuation";
import { getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getFortSourcing } from "../../../src/extensions/economy/generators/fortValuation";
import { getBurgSettlementValue } from "../../../src/extensions/economy/generators/settlementValuation";
import { getGoods } from "../../../src/extensions/economy/economyContext";
import { getTransportCost } from "../../../src/extensions/economy/generators/tradeOpportunityEstimator";
import { burgRoadCityRadiusMeters } from "../../../src/services/burgRoadProjection";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const POUND = 240 / PENCE_PER_SP;
const TOWER_M3 = 300, TOWER_EVERY = 60, GATE_M3 = 600, GATES = 3;
const stoneM3 = (len: number, w = 1.8, h = 8.5, towers = len / TOWER_EVERY, gates = GATES) => len * w * h + towers * TOWER_M3 + gates * GATE_M3;
const masonry = (m3: number, days: number) => scalePhysicalBill({ ...MASONRY_PER_M3, laborPersonDays: days }, m3);
const sp = (bill: any, extra: any = {}) => evaluatePhysicalBill(bill, { profile: "castle-site-sourced", ...extra }).totalValueSp;
// Ditch 8 m x 2.5 m (triangular-ish, 12 m3/m), its spoil the bank; a 3.5 m palisade of 0.7 m3/m of logs.
const earthwork = (len: number) => addPhysicalBills(scalePhysicalBill(EARTHWORK_PER_M3, len * 12), { woodM3: len * 0.7 + GATES * 15, ironKg: GATES * 50, laborPersonDays: len * 0.7 * 8 + GATES * 120 });

if (!process.argv[2]) {
  const caern = stoneM3(734, 1.8, 8.5, 8, 2);
  console.log("Caernarfon m3", Math.round(caern), "source SP", Math.round(3500 * POUND));
  for (const d of [22.3, 16, 12, 10, 8]) console.log(" days/m3", d, "SP", Math.round(sp(masonry(caern, d))), "SP/m3", sp(masonry(1, d)).toFixed(3), "ratio", (sp(masonry(caern, d)) / (3500 * POUND)).toFixed(2));
  // Conwy: castle at the castle's rate; its walls 1.3 km, 1.7 x 9 m, 21 towers, 3 gates.
  const walls = stoneM3(1300, 1.7, 9, 21, 3), castleM3 = 37816 - 1300 * 2.4 * 8;
  const conwy = (d: number) => sp(masonry(walls, d)) + sp(scalePhysicalBill(MASONRY_PER_M3, castleM3), { siteStoneHaulageSpPerTonne: 0 });
  console.log("Conwy walls m3", Math.round(walls), "castle m3", castleM3, "source SP", Math.round(14500 * POUND), Math.round(15000 * POUND));
  for (const d of [22.3, 10, 8]) console.log(" days/m3", d, "walls SP", Math.round(sp(masonry(walls, d))), "walls+castle", Math.round(conwy(d)));
  console.log("per m: stone(10d)", (sp(masonry(stoneM3(1000, 1.8, 8.5, 1000 / 60, 0), 10)) / 1000).toFixed(2), "earth+palisade", (sp(earthwork(1000)) / 1000).toFixed(2));
  for (const q of [90, 225]) console.log("citadel", q, "SP", Math.round(sp(estimateFortPhysicalBill(q, "highMedieval"))), "earlyMedieval", Math.round(sp(estimateFortPhysicalBill(q, "earlyMedieval"))));
  process.exit(0);
}

const bytes = readFileSync(process.argv[2]);
await loadWorld(createNodeSimulationHost(), new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const w = getWorldContext() as any;
const good = (n: string) => getGoods().find(g => g.name === n)!;
const rows: any[] = [];
for (const b of w.pack.burgs) {
  if (!b?.i || b.removed || b.group === "fort") continue;
  const v = getBurgSettlementValue(b.i);
  if (!v) continue;
  const people = b.population * w.populationRate * (w.urbanization || 1);
  const r = burgRoadCityRadiusMeters(w.pack, b, people, w.options?.historicalPeriod);
  const src = getFortSourcing(b.cell, Boolean(b.waterAccess?.sea || b.waterAccess?.lake));
  const [ks, kw] = [src.stoneRoadKm ?? 0, src.forestRoadKm ?? 0];
  const opt = { siteSourcedShare: getSiteSourcedShare({ stone: src.stoneShare, forest: src.forestShare }), freightSpPerUnit: { stone: getTransportCost(ks, good("Stone")), lime: getTransportCost(ks, good("Lime")), wood: getTransportCost(kw, good("Wood")), timber: getTransportCost(kw, good("Timber")) } };
  const len = 2 * Math.PI * r;
  const stoneSp = sp(masonry(stoneM3(len), 10), opt), earthSp = sp(earthwork(len), opt);
  const citadelSp = sp(estimateFortPhysicalBill(r <= 120 ? 90 : 225, w.options?.historicalPeriod), opt);
  rows.push({ people, r, len, walls: !!b.walls, citadel: !!b.citadel, housing: v.housingValue, premium: v.total - v.housingValue, wall: b.walls ? (people >= 1500 ? stoneSp : earthSp) : 0, wallStoneAll: b.walls ? stoneSp : 0, citadelSp: b.citadel ? citadelSp : 0 });
}
const sum = (f: (x: any) => number, l = rows) => Math.round(l.reduce((a, x) => a + f(x), 0));
const med = (l: number[]) => Math.round(l.toSorted((a, b) => a - b)[l.length >> 1] ?? 0);
const band = (lo: number, hi: number) => { const l = rows.filter(x => x.people >= lo && x.people < hi); const lw = l.filter(x => x.walls); return { band: `${lo}-${hi}`, n: l.length, walls: lw.length, citadel: l.filter(x => x.citadel).length, lenMed: med(lw.map(x => x.len)), mPerPerson: +(med(lw.map(x => 1000 * x.len / x.people)) / 1000).toFixed(2), housingMed: med(lw.map(x => x.housing)), wallMed: med(lw.map(x => x.wall)), wallStoneMed: med(lw.map(x => x.wallStoneAll)) }; };
console.log(JSON.stringify({ map: process.argv[2].split("/").pop(), period: w.options?.historicalPeriod, towns: rows.length, housing: sum(x => x.housing), premiumNow: sum(x => x.premium), walls: sum(x => x.wall), wallsAllStone: sum(x => x.wallStoneAll), citadel: sum(x => x.citadelSp), citadels: rows.filter(x => x.citadel).length }));
for (const [a, b] of [[0, 500], [500, 1500], [1500, 5000], [5000, 1e6]]) console.log("  " + JSON.stringify(band(a, b)));
process.exit(0);
