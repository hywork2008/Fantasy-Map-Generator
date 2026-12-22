// Year 3 (months 25-36 by default) of probe.mts output, before and after, map by map.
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
  "Lime",
  "Slaked Lime",
  "Ceramics",
  "Reeds",
  "Stone",
  "Clay",
  "Wood",
  "Roman Concrete",
  "Saltpeter",
  "Ropes",
  "Paper",
  "Hemp",
  "Tar",
  "Perfume",
  "Wine",
  "Beer",
  "Mead",
  "Liquor",
  "Brick",
  "Barrels",
  "Glass",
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
  // The fibre of Ropes and Paper: Hemp and Reeds bought by the towns' crafts, in units.
  for (const [tag, s] of runs) {
    const ch = name => s.goods[name].channels;
    const units = (name, channel) => (ch(name)[channel]?.[1] ?? 0).toFixed(1);
    console.log(
      `- ${tag}: Reeds burgSale/burgPurchase units ${units("Reeds", "market.burgSale")}/${units("Reeds", "market.burgPurchase")}, ` +
        `Hemp ${units("Hemp", "market.burgSale")}/${units("Hemp", "market.burgPurchase")}, ` +
        `Stone burgPurchase ${units("Stone", "market.burgPurchase")}, Wood burgPurchase ${units("Wood", "market.burgPurchase")}`
    );
  }
}
