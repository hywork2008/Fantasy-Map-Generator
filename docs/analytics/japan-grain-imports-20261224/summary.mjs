// By market and year, 1000 lots (wains of 465 kg): node summary.mjs <out.jsonl> [market id for its months, year]
import { readFileSync } from "node:fs";
const [file, only, inYear = "3"] = process.argv.slice(2);
const rows = readFileSync(file, "utf8").trim().split("\n").slice(1).map(l => JSON.parse(l));
const sum = (v, k) => v.reduce((a, x) => a + (typeof k === "function" ? k(x) : (x[k] ?? 0)), 0);
const mean = (v, k) => sum(v, k) / v.length;
const k = v => (v / 1000).toFixed(1);
const lotsIn = x => sum(x.imports, "lots");
console.log("market\tyear\ttown need\tbrewing\toffered\tbought\tbought %\tunsold\timported\tof it while farms offered unsold\tshipped out\timport 1000 SP\tcost abroad SP/lot\tpaid farms SP/lot\tstock, months of need: mean\tprice\tpurse end");
for (const id of [...new Set(rows.map(x => x.market))])
  for (let year = 1; year <= 5; year++) {
    const m = rows.filter(x => x.market === id && Math.ceil(x.month / 12) === year);
    if (m.length < 12) continue;
    const out = sum(rows.filter(x => Math.ceil(x.month / 12) === year), x => sum(x.imports.filter(i => i.from === id), "lots"));
    const imported = sum(m, lotsIn);
    const unsoldYear = sum(m, "offered") - sum(m, "bought");
    const money = sum(m, "importMoney");
    console.log([`${id} ${m[0].area}`, year, k(sum(m, "townNeed")), k(sum(m, "brewing")), k(sum(m, "offered")), k(sum(m, "bought")), ((100 * sum(m, "bought")) / Math.max(1, sum(m, "offered"))).toFixed(0), k(sum(m, "unsold")), k(imported), k(Math.min(imported, Math.max(0, unsoldYear))), k(out), k(money), imported > 0 && money < 0 ? (-money / imported).toFixed(2) : "-", sum(m, "bought") > 0 ? (sum(m, "paid") / sum(m, "bought")).toFixed(2) : "-", (mean(m, "stock") / mean(m, x => x.townNeed + x.ruralFromMarket)).toFixed(1), mean(m, "price").toFixed(2), k(m.at(-1).purse)].join("\t"));
  }
if (only) {
  console.log("\nmonth\toffered\tbought\timported\tstock\timport target\timport need\texport reserve\tlords' store\tprice\tpurse");
  for (const x of rows.filter(x => x.market === Number(only) && Math.ceil(x.month / 12) === Number(inYear)))
    console.log([x.at, k(x.offered), k(x.bought), k(lotsIn(x)), k(x.stock), k(x.importTarget), k(x.importNeed), k(x.exportReserve), k(x.lordStore), x.price, k(x.purse)].join("\t"));
}
