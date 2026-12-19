// Per farm person and year (months from-to): the farm families' cash income and town spending in grain kg, and what
// they paid for and asked for of each household good, in kg or L, beside the 1299 household (Horrell 2023).
// Usage: node <this> <rural.jsonl> [from] [to]
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const M = JSON.parse(readFileSync(join(here, "../prices-1300-20261119/measures.json"), "utf8"));
const rows = readFileSync(process.argv[2], "utf8").trim().split("\n").map(l => JSON.parse(l)).slice(1);
const from = Number(process.argv[3] ?? 13);
const to = Number(process.argv[4] ?? 24);
const win = rows.filter(r => r.month >= from && r.month <= to);
const years = win.length / 12;
const GRAIN_KG = M.Grain.kg;
const measure = name => {
  const m = M[name];
  if (!m) return { per: "unit", amount: 1 };
  return ["Wine", "Cider", "Perry", "Beer", "Mead", "Milk", "Pomace Wine"].includes(name)
    ? { per: "L", amount: m.liters }
    : { per: "kg", amount: m.kg };
};
let people = 0;
let income = 0;
let spentGoods = 0;
const goods = {};
for (const r of win) {
  for (const m of r.markets) {
    if (!(m.ruralPeople > 0) || !(m.grainPrice > 0)) continue;
    people += m.ruralPeople / win.length;
    const kgPerMoney = GRAIN_KG / m.grainPrice;
    income += m.inflow * kgPerMoney;
    for (const [name, g] of Object.entries(m.goods)) {
      const row = (goods[name] ??= { units: 0, demand: 0, grainKg: 0 });
      row.units += g.units;
      row.demand += g.demand;
      row.grainKg += g.paid * kgPerMoney;
      spentGoods += g.paid * kgPerMoney;
    }
  }
}
const perPerson = v => v / people / years;
console.log(`months ${from}-${to}: farm people ${Math.round(people)}`);
console.log(`cash income ${perPerson(income).toFixed(1)} grain kg/person/yr; household goods bought ${perPerson(spentGoods).toFixed(1)}`);
console.log("good | paid amount/person/yr | demand left/person/yr | met | grain kg/person/yr");
for (const [name, g] of Object.entries(goods).sort((a, b) => b[1].grainKg - a[1].grainKg)) {
  const { per, amount } = measure(name);
  const paid = perPerson(g.units * amount);
  const demand = perPerson(g.demand * amount);
  console.log(`${name} | ${paid.toFixed(2)} ${per} | ${demand.toFixed(2)} ${per} | ${demand > 0 ? ((paid / demand) * 100).toFixed(0) + "%" : "-"} | ${perPerson(g.grainKg).toFixed(2)}`);
}
// Farm purse postings by channel over the map, in money (the market grain prices differ; see the per-market income).
const ch = {};
for (const r of win) for (const [k, v] of Object.entries(r.channels)) ch[k] = (ch[k] ?? 0) + v;
const meanGrain = win.flatMap(r => r.markets.filter(m => m.grainPrice > 0).map(m => m.grainPrice));
const avgPrice = meanGrain.reduce((a, b) => a + b, 0) / meanGrain.length;
console.log(`farm purse channels (grain kg/person/yr at the mean grain price ${avgPrice.toFixed(1)}):`);
for (const [k, v] of Object.entries(ch).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 16))
  console.log(`  ${k} ${perPerson((v * GRAIN_KG) / avgPrice).toFixed(1)}`);
