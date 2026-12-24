// Market areas' money by year (probe.mts). Usage: node summary.mjs <out.jsonl> [market id for the breakdown] [years, e.g. 1,3,5]
import { readFileSync } from "node:fs";
const [file, only, yearList = "1,2,3,4,5"] = process.argv.slice(2);
const rows = readFileSync(file, "utf8").trim().split("\n").map(l => JSON.parse(l));
const years = rows.slice(1).filter(x => yearList.split(",").includes(String(x.year)));
const sum = v => v.reduce((a, b) => a + (b || 0), 0);
const k = v => (v / 1000).toFixed(1);
console.log("area\tyear\tpeople 10,000s\ttown %\tmarket\tcapital\tcountry\thouses\ttreasuries\tall (1000 SP)\ta head\tunmet no money %\tno stock %\tworst month %");
for (const { i } of rows.at(-1).markets)
  for (const x of rows) {
    const m = x.markets.find(a => a.i === i);
    if (!m) continue;
    const p = m.people.rural + m.people.town;
    const need = sum((m.months ?? []).map(a => a.need));
    console.log([`${m.i} ${m.area}`, x.year ?? 0, (p / 1e4).toFixed(0), ((100 * m.people.town) / p).toFixed(1), ...["market", "tradeCapital", "ruralHousehold", "urbanHousehold", "burg"].map(h => k(m.money[h] ?? 0)), k(sum(Object.values(m.money))), (sum(Object.values(m.money)) / p).toFixed(3), ...(need ? [(100 * sum(m.months.map(a => a.noMoney))) / need, (100 * sum(m.months.map(a => a.noStock))) / need, 100 * Math.max(...m.months.map(a => (a.noMoney + a.noStock) / a.need))].map(v => v.toFixed(2)) : [])].join("\t"));
  }
if (only) {
  const at = years.map(x => x.markets.find(m => m.i === Number(only)));
  // A channel's sum over the area's own purses: what stays inside cancels, the rest crossed the area's edge or a State's or lord's purse.
  const table = (title, pick, top) => {
    const keys = new Set(at.flatMap(m => Object.keys(pick(m))));
    const lines = [...keys].map(key => [key, at.map(m => pick(m)[key] ?? 0)]).sort((a, b) => Math.max(...b[1].map(Math.abs)) - Math.max(...a[1].map(Math.abs))).slice(0, top);
    console.log(`\n${title}, 1000 SP a year\t${years.map(x => x.year).join("\t")}`);
    for (const [key, v] of lines) console.log([key, ...v.map(k)].join("\t"));
  };
  const net = m => {
    const out = {};
    for (const [key, v] of Object.entries(m.cash)) out[key.split("|")[1]] = (out[key.split("|")[1]] ?? 0) + v;
    return out;
  };
  table("Net of the area by channel", net, 26);
  for (const kind of ["market", "urbanHousehold", "burg"])
    table(kind, m => Object.fromEntries(Object.entries(m.cash).filter(([key]) => key.startsWith(`${kind}|`))), 14);
  table("market's money by good and channel", m => m.byGood, 24);
  const moved = m => {
    const out = {};
    for (const [key, v] of Object.entries(m.units)) {
      const [good, c] = key.split("|");
      if (/import|export/i.test(c)) out[`${good} ${c}`] = v * 1000;
    }
    return out;
  };
  table("lots in and out (lots)", m => Object.fromEntries(Object.entries(moved(m)).map(([a, b]) => [a, b])), 30);
  console.log(`\nlargest towns, year ${years.at(-1).year}:`);
  for (const t of at.at(-1).towns.slice(0, 8)) console.log(t.name, t.area, t.people, "purse a head", (t.purse / t.people).toFixed(3), "treasury", t.treasury);
}
