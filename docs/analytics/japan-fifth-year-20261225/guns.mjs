// Guns, cannon, powder and shot by year: lots made, taken by States and others, and the markets' money for them (1000 SP);
// the markets' purses at the end; town food unmet. Usage: node guns.mjs <out.jsonl> ...
import { readFileSync } from "node:fs";
const GOODS = ["Matchlock", "Artillery", "Gunpowder", "Bullets", "Saltpeter", "Arms"];
const f = v => Number((v ?? 0).toPrecision(3));
for (const file of process.argv.slice(2)) {
  console.log(`\n${file.split("/").at(-1)}`);
  for (const x of readFileSync(file, "utf8").trim().split("\n").slice(1).map(l => JSON.parse(l))) {
    const sum = (field, test) => x.markets.reduce((a, m) => a + Object.entries(m[field] ?? {}).reduce((b, [k, v]) => b + (test(k) ? v : 0), 0), 0);
    const need = x.markets.reduce((a, m) => a + m.months.reduce((b, v) => b + v.need, 0), 0);
    const gap = x.markets.reduce((a, m) => a + m.months.reduce((b, v) => b + v.noMoney + v.noStock, 0), 0);
    console.log(`y${x.year}`, GOODS.map(g => `${g}: made ${f(sum("units", k => k.startsWith(`${g}|source:burgCraft`)))}, bought of towns ${f(-sum("byGood", k => k === `${g}|market.burgSale` || k === `${g}|craft.consign`) / 1000)}, sold on ${f(sum("byGood", k => k.startsWith(`${g}|`) && !/burgSale|consign/.test(k)) / 1000)}`).join(" | "), `| markets' purses ${f(x.markets.reduce((a, m) => a + m.money.market, 0) / 1000)} | food unmet ${((100 * gap) / need).toFixed(2)}%`);
  }
}
