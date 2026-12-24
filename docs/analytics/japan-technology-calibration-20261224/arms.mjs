// The States' money and the arms, guns and iron behind them, by map (docs/plan/technology-path-japan.md T5).
// SP and lots of one year; goods from the flows probe, money from the money probe.
// Usage: node arms.mjs [--year N] <dir>/<tag> ...
import { existsSync, readFileSync } from "node:fs";

const args = process.argv.slice(2);
const year = args[0] === "--year" ? Number(args.splice(0, 2)[1]) : 3;
const sum = values => values.reduce((a, b) => a + b, 0);
const rowOf = file => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(l => JSON.parse(l)).find(x => x.year === year) : undefined);
const GOODS = ["Iron Ore", "Iron Ingot", "Arms", "Matchlock", "Gunpowder", "Bullets", "Saltpeter", "Sulfur", "Artillery", "Tools", "Candles"];
const columns = {};
for (const prefix of args)
  for (const seed of [4102, 4103, 4104]) {
    const [money, flows] = ["money", "flows"].map(kind => rowOf(`${prefix}-${kind}-${seed}.jsonl`));
    if (!money && !flows) continue;
    const column = {};
    if (money) {
      const state = Object.entries(money.cash.state);
      column["States' income"] = sum(state.filter(([, v]) => v > 0).map(([, v]) => v));
      column["States' spending"] = sum(state.filter(([, v]) => v < 0).map(([, v]) => v));
      for (const key of ["tax.spend", "metallurg.purchase", "military.supplies", "procurement.strategic", "navy.wages"]) column[`  ${key}`] = money.cash.state[key] ?? 0;
      column["States' money, end"] = money.holders.states;
      column["poorest market's purse"] = Math.min(...money.markets.map(m => m.balance));
      column["town food unmet, no money %"] = (100 * money.flows.noMoney) / money.flows.need;
    }
    if (flows)
      for (const good of GOODS) {
        const g = flows.goods[good];
        if (!g) continue;
        const add = d => sum(Object.entries(g).filter(([k]) => k.startsWith(`${d}:`)).map(([, v]) => v));
        column[`${good}: made or found / used / stock / price`] = [add("source"), sum(Object.entries(g).filter(([k]) => k.includes(":") && !k.startsWith("source:")).map(([, v]) => v)), g.stock, g.price].map(v => Number(v.toPrecision(3))).join(" / ");
      }
    if (flows) column["unused goods that moved"] = flows.unused.join(",") || "none";
    columns[`${prefix.split("/").at(-1)} ${seed}`] = column;
  }
const names = Object.keys(columns);
console.log(["", ...names].join("\t"));
for (const label of new Set(names.flatMap(n => Object.keys(columns[n]))))
  console.log([label, ...names.map(n => { const v = columns[n][label]; return typeof v === "number" ? Number(v.toPrecision(4)) : (v ?? "-"); })].join("\t"));
