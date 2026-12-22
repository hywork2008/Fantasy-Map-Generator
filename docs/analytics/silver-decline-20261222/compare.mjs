// sites.mts output before and after, deposit by deposit (docs/analytics/silver-decline-20261222.md): the mine's and the
// smelter's output of each commodity, their hiring share and crew share, sorted by the fall in silver.
// Usage: node <this> <before.json> <after.json> [commodity=silver]
import { readFileSync } from "node:fs";

const [beforeFile, afterFile, commodity = "silver"] = process.argv.slice(2);
const load = file => JSON.parse(readFileSync(file, "utf8"));
const byDeposit = rows => {
  const map = new Map();
  for (const row of rows) {
    const entry = map.get(row.depositId) ?? { type: row.type, yields: row.yields };
    entry[row.kind] = row;
    map.set(row.depositId, entry);
  }
  return map;
};
const before = byDeposit(load(beforeFile));
const after = byDeposit(load(afterFile));
const f = v => (v === undefined ? "-" : Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en") : v.toFixed(2));
const lines = [];
for (const id of new Set([...before.keys(), ...after.keys()])) {
  const b = before.get(id);
  const a = after.get(id);
  const out = (e, kind, c) => e?.[kind]?.out?.[c];
  const sb = out(b, "smelter", commodity) ?? out(b, "mine", commodity);
  const sa = out(a, "smelter", commodity) ?? out(a, "mine", commodity);
  if (!(sb > 0) && !(sa > 0)) continue;
  const e = a ?? b;
  lines.push({
    delta: (sa ?? 0) - (sb ?? 0),
    text: `| ${id} | ${e.type} | ${(e.yields ?? []).join(" ")} | ${f(out(b, "mine", commodity))} → ${f(out(a, "mine", commodity))} | ${f(out(b, "smelter", commodity))} → ${f(out(a, "smelter", commodity))} | ${f(out(b, "mine", "copper"))} → ${f(out(a, "mine", "copper"))} | ${f(b?.mine?.hiringShare)} → ${f(a?.mine?.hiringShare)} | ${f(b?.mine?.crewShare)} → ${f(a?.mine?.crewShare)} | ${f(b?.smelter?.hiringShare)} → ${f(a?.smelter?.hiringShare)} | ${f(b?.mine?.priceRatio?.copper / 12)} → ${f(a?.mine?.priceRatio?.copper / 12)} |`
  });
}
lines.sort((x, y) => x.delta - y.delta);
console.log(
  `| 鉱床 | 型 | 年の能力（t） | 鉱山の${commodity} 前 → 後 | 炉の${commodity} 前 → 後 | 鉱山の銅 前 → 後 | 鉱山の雇いの割合 | 鉱山の人手 ÷ 満員 | 炉の雇いの割合 | 銅の山元の値段 ÷ 値 |`
);
console.log("| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const line of lines) console.log(line.text);
const total = (map, kind) =>
  [...map.values()].reduce((s, e) => s + (e[kind]?.out?.[commodity] ?? 0), 0);
console.log(`\ntotal mine ${f(total(before, "mine"))} → ${f(total(after, "mine"))}, smelter ${f(total(before, "smelter"))} → ${f(total(after, "smelter"))}`);
