// workers.mts output as tables (docs/analytics/mining-town-workers-20261222.md): for each mining town and checkpoint, its
// people and adults, the full crews and the crews now of the mines and smelters that belong to it, and the market's
// adults the crews are drawn from. Usage: node <this> <workers-<seed>.jsonl>...
import { readFileSync } from "node:fs";

const f = v => Math.round(v).toLocaleString("en");
for (const file of process.argv.slice(2)) {
  const rows = readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line));
  console.log(`\n${file.split("/").pop()}`);
  console.log("| 町 | 月 | 人口 | 大人 | 鉱山 満員 → 今 | 炉 満員 → 今 | 今の雇い ÷ 大人 | 市場の残る大人 |");
  console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const { month, towns } of rows) {
    for (const town of towns) {
      const sum = (kind, key) => town.sites.filter(s => s.kind === kind).reduce((a, s) => a + s[key], 0);
      const now = sum("mine", "workers") + sum("smelter", "workers");
      console.log(
        `| ${town.burgId} | ${month} | ${f(town.people)} | ${f(town.adults)} | ${f(sum("mine", "crew"))} → ${f(sum("mine", "workers"))} | ${f(sum("smelter", "crew"))} → ${f(sum("smelter", "workers"))} | ${town.adults ? (now / town.adults).toFixed(2) : "-"} | ${f(town.marketAdultsFree)} |`
      );
    }
  }
}
