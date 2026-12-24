// Ale's or sake's price over its value, and what of it was made and stood in stock, year 3, before and after.
// Usage: node drinks.mjs <raw dir> <seed> ...   A period sho is 0.585 of today's (1.055 L): economy-calibration-standard-japan.md §2.3.
import { existsSync, readFileSync } from "node:fs";
const [dir, ...seeds] = process.argv.slice(2);
const SHO_L = 0.585 * 1.80386;
for (const seed of seeds)
  for (const tag of ["before", "after"]) {
    const file = `${dir}/${tag}-${seed}.jsonl`;
    if (!existsSync(file)) continue;
    const rows = readFileSync(file, "utf8").trim().split("\n").map(l => JSON.parse(l));
    const m = rows.slice(25, 37);
    if (m.length < 12) continue;
    const name = rows[0].allGoods.Sake ? "Sake" : "Beer";
    const mean = k => m.reduce((a, x) => a + (x.allGoods[name]?.[k] ?? 0), 0) / 12;
    const rice = m.reduce((a, x) => a + (x.allGoods.Rice?.[0] ?? 0), 0) / 12;
    const grain = m.reduce((a, x) => a + x.sakeRiceKg, 0) / (m.reduce((a, x) => a + x.all.town, 0) / 12);
    console.log([seed, tag, name, `price ${mean(0).toFixed(2)} SP`, `${(mean(0) / rows[0].values[name]).toFixed(2)} of value`, `stock ${mean(1).toFixed(0)}`, name === "Sake" ? `a sho = ${((mean(0) * SHO_L) / 1000 / (rice / (200 / 0.43))).toFixed(2)} kg of rice` : "", name === "Sake" ? `rice brewed ${grain.toFixed(1)} kg a townsman` : ""].join("\t"));
  }
