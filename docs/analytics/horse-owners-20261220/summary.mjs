// Year 3 (months 25-36 by default) of horse-owners-20261220/probe.mts output, before and after, map by map. Built from
// charcoal-iron-20261220/summary.mjs; also the horse goods: lots needed and bought, the share bought, the money, the
// horses counted; and the states' treasury and agricultural productivity at the last month.
// Built from lime-fuel-prices-1300-20261220/summary.mjs; also, by ore: the furnaces' ore and charcoal drawn and ingots
// delivered (setExtractionObserver), and the share of furnace-months stopped for want of charcoal; and the standing wood
// of the map and of the furnaces' cells, first and last month.
// Usage: node <this> <raw dir> [fromMonth] [toMonth]   (reads before-<seed>.jsonl and after-<seed>.jsonl)
// For each good:
//   made      = craft make units (craftMoneyObserver "make")
//   intake    = units placed into the markets' stock (getOrCreateMarketGoodProductionTotals delta)
//   craftGain = craft revenue (sale after toll + consignment pay) - materials - wages - reuse
//   wage/lot  = craft wages / units made
//   price     = median market price at the last month, and its ratio to the good's value
//   stock     = all markets' stock at the last month
//   market    = the markets' money for the good, all channels (setMarketGoodMoneyObserver)
import { existsSync, readFileSync } from "node:fs";

const [dir, fromArg, toArg] = process.argv.slice(2);
const from = Number(fromArg ?? 25);
const to = Number(toArg ?? 36);
const SEEDS = ["2101", "2103", "2104", "2113"];
const GOODS = [
  "Horseshoes",
  "Harnesses",
  "Tools",
  "Nails",
  "Cauldrons",
  "Arms",
  "Iron Ingot",
  "Iron Ore",
  "Charcoal",
  "Leather",
  "Wood",
  "Grain"
];

const read = file => readFileSync(file, "utf8").trim().split("\n").map(l => JSON.parse(l));
const median = values => {
  const v = values.filter(x => x > 0).sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : 0;
};
const f = (v, d = 1) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en") : v.toFixed(d));

function summarize(file) {
  const lines = read(file);
  const header = lines[0];
  const rows = lines.slice(1).filter(r => r.month >= from && r.month <= to);
  const last = rows.at(-1);
  const out = { months: rows.length, lastMonth: last?.month, goods: {}, header };
  for (const name of GOODS) {
    const value = header.goods[name]?.value ?? 0;
    const c = { makeUnits: 0, materials: 0, wages: 0, reuse: 0, revenue: 0 };
    let intake = 0;
    let market = 0;
    const channels = {};
    for (const r of rows) {
      const k = r.craft[name];
      if (k) {
        c.makeUnits += k.makeUnits;
        c.materials += k.materials;
        c.wages += k.wages;
        c.reuse += k.reuse;
        c.revenue += k.revenue + k.consignPay;
      }
      intake += r.intake[name] ?? 0;
      for (const [key, [amount, units]] of Object.entries(r.goodMoney)) {
        const [good, channel] = key.split("|");
        if (good !== name) continue;
        market += amount;
        const row = (channels[channel] ??= [0, 0]);
        row[0] += amount;
        row[1] += units;
      }
    }
    const prices = last.markets.map(m => m.goods[name]?.[1] ?? 0);
    const stock = last.markets.reduce((t, m) => t + (m.goods[name]?.[0] ?? 0), 0);
    const price = median(prices);
    out.goods[name] = {
      value,
      made: c.makeUnits,
      intake,
      craftGain: c.revenue - c.materials - c.wages - c.reuse,
      materialsPerLot: c.makeUnits ? c.materials / c.makeUnits : 0,
      wagePerLot: c.makeUnits ? c.wages / c.makeUnits : 0,
      price,
      priceToValue: value ? price / value : 0,
      stock,
      market,
      channels
    };
  }
  return out;
}

for (const seed of SEEDS) {
  const runs = ["before", "after"]
    .map(tag => [tag, `${dir}/${tag}-${seed}.jsonl`])
    .filter(([, file]) => existsSync(file))
    .filter(([, file]) => read(file).some(r => r.month === to))
    .map(([tag, file]) => [tag, summarize(file)]);
  if (!runs.length) continue;
  console.log(`\n## world-${seed} (months ${from}-${to}; ${runs.map(([t, s]) => `${t} to ${s.lastMonth}`).join(", ")})\n`);
  console.log("| good | " + runs.map(([t]) => `${t} value | made | intake | craft gain | mat/lot | wage/lot | price (÷value) | stock | market`).join(" | ") + " |");
  console.log("| --- " + "| ---: ".repeat(9 * runs.length) + "|");
  for (const name of GOODS) {
    const cells = runs.map(([, s]) => {
      const g = s.goods[name];
      return [
        g.value,
        f(g.made),
        f(g.intake),
        f(g.craftGain),
        f(g.materialsPerLot, 3),
        f(g.wagePerLot, 4),
        `${f(g.price, 3)} (${g.priceToValue.toFixed(2)})`,
        f(g.stock),
        f(g.market)
      ].join(" | ");
    });
    console.log(`| ${name} | ${cells.join(" | ")} |`);
  }
  for (const [tag, file] of runs.map(([t]) => [t, `${dir}/${t}-${seed}.jsonl`])) {
    const lines = read(file);
    const rows = lines.slice(1).filter(r => r.month >= from && r.month <= to);
    const ores = {};
    for (const r of rows)
      for (const [k, v] of Object.entries(r.furnaces ?? {})) {
        const o = (ores[k] ??= { ore: 0, charcoal: 0, ingots: 0, ok: 0, noCharcoal: 0, months: 0 });
        o.ore += v.oreConsumed;
        o.charcoal += v.charcoalConsumed;
        o.ingots += v.ingots;
        o.ok += v.gates.ok ?? 0;
        o.noCharcoal += v.gates.noCharcoal ?? 0;
        for (const n of Object.values(v.gates)) o.months += n;
      }
    const text = Object.entries(ores)
      .map(([k, o]) => `${k} ore ${f(o.ore)} charcoal ${f(o.charcoal)} ingots ${f(o.ingots)} noCharcoal ${o.months ? ((100 * o.noCharcoal) / o.months).toFixed(0) : 0}%`)
      .join("; ");
    const horse = {};
    for (const r of rows)
      for (const [k, v] of Object.entries(r.horseGoods?.goods ?? {})) {
        const h = (horse[k] ??= { needed: 0, affordable: 0, money: 0 });
        h.needed += v.needed ?? 0;
        h.affordable += v.affordable ?? 0;
        h.money += v.money ?? 0;
      }
    const last = rows.at(-1)?.horseGoods;
    console.log(
      `- ${tag} horses: ${f(last?.horses ?? 0)} counted; ` +
        Object.entries(horse)
          .map(([k, h]) => `${k} needed ${f(h.needed)} bought ${f(h.affordable)} (${h.needed ? ((100 * h.affordable) / h.needed).toFixed(0) : 0}%) money ${f(h.money)}`)
          .join("; ") +
        `; treasury ${f(last?.treasury ?? 0)}, agProductivity ${last?.agProductivity ?? 0}`
    );
  }
}
