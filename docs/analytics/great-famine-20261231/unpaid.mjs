/**
 * Two buffers behind the few deaths. Usage: node unpaid.mjs <dir>
 * The larder of a normal year in months of food, and the grain the countryside drew without paying against what the
 * towns of the same market went short of that month for want of stock.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
const load = name => {
  const [head, ...lines] = readFileSync(join(dir, `${name}.jsonl`), "utf8").trim().split("\n");
  const h = JSON.parse(head);
  const at = columns => Object.fromEntries(columns.map((c, i) => [c, i]));
  return { c: at(h.cellColumns), m: at(h.marketColumns), months: lines.map(line => JSON.parse(line)) };
};
for (const seed of [2101, 2113]) {
  const normal = load(`normal-${seed}`);
  const larder = normal.months.map(month => {
    const sum = i => month.cells.reduce((total, row) => total + row[i], 0);
    return (sum(normal.c.larder) / sum(normal.c.needed)).toFixed(1);
  });
  console.log(`world-${seed}: normal larder at the end of months 13-24: ${larder.slice(12, 24).join(" ")}; 49-60: ${larder.slice(48, 60).join(" ")}`);
  for (const name of ["famine", "mild"]) {
    const { m, months } = load(`${name}-${seed}`);
    for (const [from, to] of [[25, 36], [37, 48]]) {
      let unpaid = 0; let gap = 0; let covered = 0; let need = 0; let money = 0;
      for (const month of months.slice(from - 1, to))
        for (const row of month.markets) {
          const free = row[m.price] > 0 ? Math.max(0, row[m.ruralFromMarket] - row[m.ruralPaid] / row[m.price]) : 0;
          unpaid += free;
          gap += row[m.urbanStockGap];
          money += row[m.urbanBudgetGap];
          covered += Math.min(free, row[m.urbanStockGap]);
          need += row[m.urbanNeed];
        }
      const pct = v => `${((100 * v) / need).toFixed(1)}%`;
      console.log(`  ${name}, months ${from}-${to}, of the towns' need: short of stock ${pct(gap)}, short of money ${pct(money)}, drawn unpaid by the countryside ${pct(unpaid)} (same market and month as a town's stock gap ${pct(covered)})`);
    }
  }
}
