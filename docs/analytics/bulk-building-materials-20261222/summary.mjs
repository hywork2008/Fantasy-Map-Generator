// Year 3 (months 25-36) of probe.mts, before and after, per map (docs/analytics/bulk-building-materials-20261222.md).
// Counts:
//   produced  = flows source (mineSupply, ruralHarvest, burgCraft, ...) and craft makeUnits for made goods
//   used      = flows sink by category (construction, funeral, recipeInput>X, burgDemand, ...)
//   price     = median over markets of price / value at month 36 (value from the run's header)
//   traded    = units bought by caravans (goodMoney "trade.purchase")
//   money     = goodMoney amount by channel (market's side: + received, - paid)
//   housing   = dwellings / needed dwellings (needed ~ town people / 4.5) at month 36
// Usage: node summary.mjs <dir with before-*.jsonl and after-*.jsonl>
import { readFileSync, existsSync } from "node:fs";

const dir = process.argv[2];
const MAPS = ["2101", "2103", "2104", "2113"];
const GOODS = ["Stone", "Brick", "Clay", "Lime", "Slaked Lime", "Reeds", "Ceramics", "Roman Concrete", "Ropes", "Paper", "Hemp", "Wood"];

function load(file) {
  if (!existsSync(file)) return null;
  const lines = readFileSync(file, "utf8").trim().split("\n").map(l => JSON.parse(l));
  return { header: lines[0], months: lines.slice(1) };
}
const median = xs => {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};
const r = (v, d = 1) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : "—");

function summarize(run) {
  const year3 = run.months.filter(m => m.month >= 25 && m.month <= 36);
  const last = run.months[run.months.length - 1];
  const flows = {};
  const money = {};
  const craft = {};
  const channels = {};
  for (const m of year3) {
    for (const [k, v] of Object.entries(m.flows ?? {})) flows[k] = (flows[k] ?? 0) + v;
    for (const [k, [a, u]] of Object.entries(m.goodMoney ?? {})) {
      const row = (money[k] ??= [0, 0]);
      row[0] += a;
      row[1] += u;
    }
    for (const [g, row] of Object.entries(m.craft ?? {})) {
      const c = (craft[g] ??= {});
      for (const [f, v] of Object.entries(row)) c[f] = (c[f] ?? 0) + v;
    }
    for (const [k, v] of Object.entries(m.channels ?? {})) channels[k] = (channels[k] ?? 0) + v;
  }
  const goods = {};
  for (const g of GOODS) {
    const value = run.header.goods[g]?.value;
    const byCat = {};
    for (const [k, v] of Object.entries(flows)) {
      const [good, dir, cat] = k.split("|");
      if (good !== g) continue;
      byCat[`${dir}:${cat}`] = (byCat[`${dir}:${cat}`] ?? 0) + v;
    }
    const prices = (last.markets ?? []).map(mk => (mk.goods[g] ? mk.goods[g][1] / value : NaN));
    const stock = (last.markets ?? []).reduce((s, mk) => s + (mk.goods[g]?.[0] ?? 0), 0);
    const moneyBy = Object.fromEntries(
      Object.entries(money)
        .filter(([k]) => k.split("|")[0] === g)
        .map(([k, v]) => [k.split("|")[1], v])
    );
    goods[g] = { value, flows: byCat, priceRatio: median(prices), stock, money: moneyBy, craft: craft[g] ?? null };
  }
  return {
    towns: last.towns,
    quarries: last.quarries,
    construction: last.construction,
    firstConstruction: run.months[0].construction,
    channels,
    goods
  };
}

const sum = (obj, pred) => Object.entries(obj).filter(([k]) => pred(k)).reduce((s, [, v]) => s + v, 0);
for (const map of MAPS) {
  const before = load(`${dir}/before-${map}.jsonl`);
  const after = load(`${dir}/after-${map}.jsonl`);
  if (!before || !after) {
    console.log(`## ${map}: missing`);
    continue;
  }
  const b = summarize(before);
  const a = summarize(after);
  console.log(`\n## world-${map} (before → after)`);
  console.log(`town people m36: ${b.towns.people} → ${a.towns.people}`);
  console.log(
    `housing m36: ${r(b.construction.dwellings / b.construction.neededApprox, 3)} → ${r(a.construction.dwellings / a.construction.neededApprox, 3)} (m1 ${r(b.firstConstruction.dwellings / b.firstConstruction.neededApprox, 3)} → ${r(a.firstConstruction.dwellings / a.firstConstruction.neededApprox, 3)}); mason points ${b.construction.masonPoints} → ${a.construction.masonPoints}`
  );
  console.log(`quarries m36: workers ${b.quarries.workers} → ${a.quarries.workers}, annual stone t ${b.quarries.annualStoneTons} → ${a.quarries.annualStoneTons}`);
  console.log(`channel construction.materials (yr3): ${r(b.channels["construction.materials"] ?? 0)} → ${r(a.channels["construction.materials"] ?? 0)}`);
  for (const g of GOODS) {
    const gb = b.goods[g];
    const ga = a.goods[g];
    const cats = new Set([...Object.keys(gb.flows), ...Object.keys(ga.flows)]);
    const parts = [...cats]
      .filter(c => !c.startsWith("transfer"))
      .sort()
      .map(c => `${c} ${r(gb.flows[c] ?? 0)} → ${r(ga.flows[c] ?? 0)}`);
    const tradeB = gb.money["trade.purchase"]?.[1] ?? 0;
    const tradeA = ga.money["trade.purchase"]?.[1] ?? 0;
    const make = gb.craft || ga.craft ? ` make ${r(gb.craft?.makeUnits ?? 0)} → ${r(ga.craft?.makeUnits ?? 0)}` : "";
    const profit = c => (c ? c.revenue + c.consignPay - c.materials - c.wages : 0);
    const craftProfit = gb.craft || ga.craft ? ` craftProfit ${r(profit(gb.craft))} → ${r(profit(ga.craft))}` : "";
    const rural = gb.money["rural.goodsPurchase"] || ga.money["rural.goodsPurchase"] ? ` ruralPaid ${r(-(gb.money["rural.goodsPurchase"]?.[0] ?? 0))} → ${r(-(ga.money["rural.goodsPurchase"]?.[0] ?? 0))}` : "";
    const constr = gb.money["construction.materials"] || ga.money["construction.materials"] ? ` constructionPaid ${r(gb.money["construction.materials"]?.[0] ?? 0)} → ${r(ga.money["construction.materials"]?.[0] ?? 0)}` : "";
    console.log(
      `- ${g} value ${gb.value} → ${ga.value}; price/value ${r(gb.priceRatio, 2)} → ${r(ga.priceRatio, 2)}; stock m36 ${r(gb.stock, 0)} → ${r(ga.stock, 0)}; traded ${r(tradeB)} → ${r(tradeA)};${make}${craftProfit}${rural}${constr}`
    );
    if (parts.length) console.log(`    ${parts.join("; ")}`);
  }
}
