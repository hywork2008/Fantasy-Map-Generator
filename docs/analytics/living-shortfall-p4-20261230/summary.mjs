/**
 * The cases A to E side by side. Usage: node summary.mjs <dir> <seed>
 *
 * Third year of each run: excess town deaths per 1,000 by cause, what was bought of cloth, and the side effects against
 * case A. Then the excess deaths of year 10, reckoned as in P2 (project.mjs there, checked against a run of ten years to
 * about 5%): every town goes on buying the share of its need it bought in year 3; cold for want of fuel, hunger and
 * weakness stay as in year 3.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [dir, seed] = process.argv.slice(2);
const CASES = ["a", "b", "c", "d", "e"];
const KINDS = [
  { held: "heldBlankets", need: "blanketNeed", got: "blanketGot", life: 96, weight: 0.5 },
  { held: "heldClothes", need: "clothesNeed", got: "clothesGot", life: 24, weight: 0.4 }
];
const HARM = 0.75;
const ELDER_RATE = 0.1;
const WEAK = ["hunger", "childhoodWeak", "coldWeak", "waterWeak"];
const GOODS = [
  "Wool", "Wool Cloth", "Undyed Wool Cloth", "Wool Garments", "Undyed Wool Garments", "Garments", "Wool Blankets",
  "Flax", "Linen", "Linen Garments", "Wood", "Bricks", "Stone", "Timber", "Lime", "Meat", "Beer", "Ale", "Cheese"
];
const fixed = (value, digits = 2) => (Number.isFinite(value) ? value.toFixed(digits) : "-");
const change = (value, base, digits = 1) =>
  Number.isFinite(value / base) ? `${value >= base ? "+" : ""}${fixed((value / base - 1) * 100, digits)}%` : "-";
const table = (head, rows) => {
  for (const row of [head, head.map((_, i) => (i ? "---:" : "---")), ...rows]) console.log(`| ${row.join(" | ")} |`);
  console.log();
};

function read(name) {
  const [head, ...months] = readFileSync(join(dir, `${name}-${seed}.jsonl`), "utf8")
    .trim()
    .split("\n")
    .map(row => JSON.parse(row));
  const at = Object.fromEntries(head.columns.map((column, i) => [column, i]));
  const year = months.slice(-12);
  const towns = new Map();
  const vital = {};
  const money = {};
  const goods = {};
  for (const month of year) {
    for (const row of month.rows) towns.set(row[0], [...(towns.get(row[0]) ?? []), row]);
    for (const reasons of Object.values(month.vital))
      for (const [key, value] of Object.entries(reasons)) vital[key] = (vital[key] ?? 0) + value;
    for (const flows of Object.values(month.money))
      for (const [key, value] of Object.entries(flows)) money[key] = (money[key] ?? 0) + value;
    for (const [good, towns, country, used] of month.goods) {
      const sum = goods[good] ?? { towns: 0, country: 0, used: 0 };
      sum.towns += towns;
      sum.country += country;
      sum.used += used;
      goods[good] = sum;
    }
  }
  const sum = key => year.reduce((all, month) => all + month.rows.reduce((total, row) => total + row[at[key]], 0), 0);
  const people = sum("people") / 12;
  const last = year.at(-1);
  return { at, year, towns, vital, money, goods, sum, people, last };
}

/** Deaths per 1,000 of thin bedding and clothes in year 10, and what is held then. */
function yearTen({ at, towns }) {
  let deaths = 0;
  let people = 0;
  const held = [0, 0];
  let everyone = 0;
  for (const rows of towns.values()) {
    const last = rows.at(-1);
    const sum = key => rows.reduce((total, row) => total + row[at[key]], 0);
    const bought = KINDS.map(kind => (sum(kind.need) > 0 ? Math.min(1, sum(kind.got) / sum(kind.need)) : 1));
    const now = KINDS.map(kind => last[at[kind.held]]);
    for (let month = 37; month <= 120; month++) {
      const row = rows[(month - 1) % 12] ?? last;
      KINDS.forEach((kind, i) => {
        now[i] = Math.min(1, now[i] * (1 - 1 / kind.life) + bought[i] / kind.life);
      });
      if (month <= 108) continue;
      const kept = KINDS.reduce((left, kind, i) => left * (1 - (kind.weight * Math.max(0, HARM - now[i])) / HARM), 1);
      const weight = row[at.elders] + 0.5 * row[at.children] + 0.1 * row[at.adults];
      deaths += (row[at.coldness] * (1 - kept) * ELDER_RATE * weight) / 12;
      people += row[at.people] / 12;
    }
    now.forEach((value, i) => {
      held[i] += value * last[at.people];
    });
    everyone += last[at.people];
  }
  return { rate: (deaths / people) * 1000, held: held.map(value => value / everyone) };
}

const runs = Object.fromEntries(CASES.map(name => [name, read(name)]));
const base = runs.a;
const rate = (run, keys) => (keys.reduce((total, key) => total + (run.vital[key] ?? 0), 0) / run.people) * 1000;
console.log(`## ${seed}\n\nThird year, deaths per 1,000 town people, and year 10 reckoned:\n`);
table(
  ["case", "cold: fuel", "cold: cloth", "hunger and weakness", "excess, year 3", "cold: cloth, year 10", "excess, year 10", "blankets held, year 10", "clothes held"],
  CASES.map(name => {
    const run = runs[name];
    const fuel = rate(run, ["coldFuel"]);
    const cloth = rate(run, ["coldTextiles"]);
    const weak = rate(run, WEAK);
    const ten = yearTen(run);
    return [
      name.toUpperCase(),
      fixed(fuel, 3),
      fixed(cloth, 3),
      fixed(weak, 3),
      fixed(fuel + cloth + weak, 3),
      fixed(ten.rate, 3),
      `**${fixed(fuel + ten.rate + weak)}**`,
      `${fixed(ten.held[0] * 100, 0)}%`,
      `${fixed(ten.held[1] * 100, 0)}%`
    ];
  })
);
const poor = (run, key, need) => {
  const { at } = run;
  let got = 0;
  let wanted = 0;
  for (const rows of run.towns.values()) {
    const sum = column => rows.reduce((total, row) => total + row[at[column]], 0);
    if (sum("purse") / (sum("foodBill") + sum("fuelBill")) >= 3) continue;
    got += sum(key);
    wanted += sum(need);
  }
  return `${fixed((got / wanted) * 100, 0)}%`;
};
const coldTowns = run => [...run.towns.values()].filter(rows => rows.some(row => row[run.at.coldExposure] > 0)).length;
console.log("Bought of the steady need in the third year (all towns, and those with a purse under 3 months):\n");
table(
  ["case", "blankets", "clothes", "poor: blankets", "poor: clothes", "towns ever cold"],
  CASES.map(name => {
    const run = runs[name];
    return [
      name.toUpperCase(),
      `${fixed((run.sum("blanketGot") / run.sum("blanketNeed")) * 100, 0)}%`,
      `${fixed((run.sum("clothesGot") / run.sum("clothesNeed")) * 100, 0)}%`,
      poor(run, "blanketGot", "blanketNeed"),
      poor(run, "clothesGot", "clothesNeed"),
      coldTowns(run)
    ];
  })
);
const LINES = {
  "town people": run => run.people,
  "town purses": run => run.sum("purse"),
  "town treasuries": run => run.sum("treasury"),
  "rural purses": run => run.year.reduce((total, month) => total + month.totals.rural, 0),
  "market cash": run => run.year.reduce((total, month) => total + month.totals.market, 0),
  "state treasuries": run => run.year.reduce((total, month) => total + month.totals.state, 0),
  "paid for cloth": run => -run.money["-textile.householdBuy"],
  "paid for building": run => -run.money["-construction.materials"],
  "building wages": run => run.money["+construction.wages"],
  "paid for meat": run => -run.money["-slaughter.meat"],
  "paid for fuel": run => -run.money["-heating.fuel"],
  "drinks and cheese": run => -run.money["-foodProcessing.townBuy"],
  "trades and services": run => -run.money["-household.urbanSurplus"],
  "craft wages and profit": run => run.money["+craft.wages"] + run.money["+craft.workshopProfit"]
};
console.log("Side effects against case A, third year:\n");
table(
  ["", "A", ...CASES.slice(1).map(name => name.toUpperCase())],
  Object.entries(LINES).map(([label, pick]) => [
    label,
    Math.round(pick(base)),
    ...CASES.slice(1).map(name => change(pick(runs[name]), pick(base)))
  ])
);
console.log("Goods, third year: made in towns, and used, against case A (goods the case moved by 3% or more in any case):\n");
table(
  ["good", "made in towns, A", ...CASES.slice(1).map(name => name.toUpperCase()), "used, A", ...CASES.slice(1).map(name => name.toUpperCase())],
  GOODS.filter(good => base.goods[good])
    .filter(good =>
      CASES.some(name =>
        ["towns", "used"].some(key => {
          const [now, then] = [runs[name].goods[good][key], base.goods[good][key]];
          return then > 1 && Math.abs(now / then - 1) >= 0.03;
        })
      )
    )
    .map(good => [
      good,
      Math.round(base.goods[good].towns),
      ...CASES.slice(1).map(name => change(runs[name].goods[good].towns, base.goods[good].towns, 0)),
      Math.round(base.goods[good].used),
      ...CASES.slice(1).map(name => change(runs[name].goods[good].used, base.goods[good].used, 0))
    ])
);
