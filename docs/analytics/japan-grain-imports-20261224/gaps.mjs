// Town food unmet a year (% for want of money + of stock), grain imported (1000 lots) and the worst month, map by map.
// Usage: node gaps.mjs <out.jsonl> ...
import { readFileSync } from "node:fs";
for (const file of process.argv.slice(2)) {
  const m = readFileSync(file, "utf8").trim().split("\n").slice(1).map(l => JSON.parse(l));
  const years = [];
  for (let y = 1; y * 12 <= m.at(-1).month; y++) {
    const a = m.filter(x => Math.ceil(x.month / 12) === y);
    const S = k => a.reduce((p, x) => p + (typeof k === "function" ? k(x) : x[k]), 0);
    years.push(`${((100 * S("noMoney")) / S("townNeed")).toFixed(2)}+${((100 * S("noStock")) / S("townNeed")).toFixed(2)} in ${(S(x => x.imports.reduce((p, i) => p + i.lots, 0)) / 1000).toFixed(0)}`);
  }
  const worst = m.map(x => [(x.noMoney + x.noStock) / x.townNeed, x]).sort((a, b) => b[0] - a[0])[0];
  console.log([file.split("/").at(-1), ...years, `worst ${(100 * worst[0]).toFixed(1)}% market ${worst[1].market} month ${worst[1].month}`].join("\t"));
}
