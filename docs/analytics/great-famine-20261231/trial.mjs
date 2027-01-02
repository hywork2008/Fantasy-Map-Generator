/**
 * Rough trials of death rules laid on the recorded shortages, without running the world again. Usage: node trial.mjs <raw dir>
 *
 * Reads great-famine-20261231/{normal,famine,mild}-<seed> and living-shortfall-p5-20261231/onbad-<seed> (one harvest of
 * 70%). Nothing feeds back: the dead go on eating, so deaths come out somewhat high in the later months. Deaths are a
 * share of the people of month 12. The body reserve falls and mends by the towns' own rule (bodyReserve.ts).
 *
 * Shapes tried for who goes short, in the countryside:
 *   even   every household alike, as recorded;
 *   ration every household alike, but the larder is stretched to the next harvest once it no longer reaches it;
 *   poor   half of the households grow only part of their bread and buy the rest at the month's price with a wage that
 *          does not rise; when the cell itself runs out they go short first.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const raw = process.argv[2] ?? "docs/analytics/raw";
const LOSS = 0.5;
const RECOVERY = 0.15;
const POOR = 0.5;
/** Part of their bread the poor half buys, and the price they can bear before they eat less. Model values. */
const BOUGHT = 0.4;
const BEARABLE_PRICE = 1.3;
const LEAST_RATION = 0.6;
const fixed = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : "-");
const load = path => {
  const [head, ...lines] = readFileSync(join(raw, path), "utf8").trim().split("\n");
  const h = JSON.parse(head);
  const at = columns => Object.fromEntries((columns ?? []).map((c, i) => [c, i]));
  return { t: at(h.columns), c: at(h.cellColumns), m: at(h.marketColumns), months: lines.map(line => JSON.parse(line)) };
};
const reserveStep = (n, short) => Math.max(0, Math.min(1, n + (short < 0.01 ? RECOVERY : -short * LOSS)));
/**
 * How empty a body is after a month `short` of its food, from `was` (undefined at the start). With no line given it is
 * 1 - the body reserve. With one it is the food missed over the last twelve months, in months of food, above the line:
 * 0 at the line, 1 at six months more.
 */
let line = null;
function step(was, short) {
  if (line === null) {
    const n = reserveStep(was?.n ?? 1, short);
    return { n, empty: 1 - n };
  }
  const missed = [...(was?.missed ?? []), Math.max(0, short)].slice(-12);
  return { missed, empty: Math.min(1, Math.max(0, missed.reduce((sum, v) => sum + v, 0) - line) / 6) };
}

/** Person-months by emptiness of the body, for each month: [emptiness, people] pairs. */
function townTrack({ t, months }) {
  const state = new Map();
  return months.map(month =>
    month.rows.map(row => {
      const short = row[t.foodNeed] > 0 ? 1 - row[t.foodEaten] / row[t.foodNeed] : 0;
      const s = step(state.get(row[t.id]), short);
      state.set(row[t.id], s);
      return [s.empty, row[t.people]];
    })
  );
}
function staplePrice({ t, months }) {
  // Price a market from its towns' food bills: the P5 files have no market rows.
  return months.map(month => {
    const sum = new Map();
    for (const row of month.rows) {
      const s = sum.get(row[t.market]) ?? [0, 0];
      s[0] += row[t.foodBill];
      s[1] += row[t.foodNeed];
      sum.set(row[t.market], s);
    }
    return new Map([...sum].map(([id, [bill, need]]) => [id, bill / need]));
  });
}
function ruralTrack(run, base, shape, priceRun = run) {
  const price = staplePrice(priceRun);
  const usual = staplePrice(base);
  const { c } = run;
  const state = new Map();
  return run.months.map((month, i) => {
    const out = [];
    for (const row of month.cells) {
      const need = row[c.needed];
      const id = row[c.id];
      const people = row[c.people];
      const s = state.get(id) ?? { larder: null, last: null };
      state.set(id, s);
      if (!(need > 0)) continue;
      const short = Math.max(0, 1 - (row[c.fromLarder] + row[c.fromMarket]) / need);
      if (shape === "even") {
        s.all = step(s.all, short);
        out.push([s.all.empty, people]);
      } else if (shape === "ration") {
        const inflow = s.last === null ? 0 : Math.max(0, row[c.larder] - s.last + row[c.fromLarder]);
        if (s.larder === null) s.larder = row[c.larder] + row[c.fromLarder];
        else s.larder += inflow;
        s.last = row[c.larder];
        // Months until August, the usual main harvest.
        const left = ((8 - month.calendarMonth + 12) % 12) + 1;
        const reach = s.larder / (need * left);
        const wanted = need * (reach >= 1 ? 1 : Math.max(LEAST_RATION, reach));
        const own = Math.min(s.larder, wanted);
        const eaten = Math.min(need, own + row[c.fromMarket]);
        s.larder -= own;
        s.all = step(s.all, 1 - eaten / need);
        out.push([s.all.empty, people]);
      } else {
        const dear = (price[i].get(row[c.market]) ?? 1) / (usual[i].get(row[c.market]) ?? 1);
        const unbought = BOUGHT * Math.max(0, 1 - BEARABLE_PRICE / dear);
        const poorShort = Math.min(1, Math.max(unbought, short / POOR));
        const richShort = Math.max(0, short - poorShort * POOR) / (1 - POOR);
        s.poor = step(s.poor, poorShort);
        s.rich = step(s.rich, richShort);
        out.push([s.poor.empty, people * POOR], [s.rich.empty, people * (1 - POOR)]);
      }
    }
    return out;
  });
}
/** Share dead a year at rate 1 x emptiness^p, over months from..to, of `people`. */
const exposure = (track, p, people, from = 13, to = track.length) => {
  let sum = 0;
  for (const month of track.slice(from - 1, to)) for (const [empty, count] of month) sum += (empty ** p * count) / 12;
  return sum / people;
};
const peopleAt12 = (run, rows, column) => run.months[11][rows].reduce((sum, row) => sum + row[column], 0);

const maps = {};
for (const seed of [2101, 2113]) {
  const g = name => load(`great-famine-20261231/${name}-${seed}.jsonl`);
  const [normal, famine, mild] = [g("normal"), g("famine"), g("mild")];
  const one = load(`living-shortfall-p5-20261231/onbad-${seed}.jsonl`);
  maps[seed] = { normal, famine, mild, one };
  const count = run => run.months.map(month => {
    let need = 0; let short = 0; let town = 0; let townShort = 0;
    for (const row of month.cells) { need += row[run.c.needed]; short += row[run.c.needed] - row[run.c.fromLarder] - row[run.c.fromMarket]; }
    for (const row of month.rows) { town += row[run.t.foodNeed]; townShort += row[run.t.foodNeed] - row[run.t.foodEaten]; }
    return [Math.round((100 * townShort) / town), Math.round((100 * short) / need)];
  });
  console.log(`world-${seed}: months 34-44, short of the staple in %, town/country`);
  for (const [name, run] of [["famine", famine], ["mild", mild]]) console.log(`  ${name}: ${count(run).slice(33, 44).map(pair => pair.join("/")).join("  ")}`);
  const unruled = famine.months[11].cells.filter(row => !row[famine.c.state]).reduce((sum, row) => sum + row[famine.c.people], 0);
  console.log(`  country people in no state (no bad harvest there): ${fixed((100 * unruled) / peopleAt12(famine, "cells", famine.c.people), 1)}%`);
  const p2 = staplePrice(one); const p0 = staplePrice(normal);
  const dear = i => { let a = 0; let n = 0; for (const [id, v] of p2[i]) if (p0[i].get(id) > 0) { a += v / p0[i].get(id); n++; } return a / n; };
  console.log(`  one harvest of 70%: price x normal in months 18,24,30,36: ${[17, 23, 29, 35].map(i => fixed(dear(i))).join(", ")}`);
}

/** The towns' rule of today laid on the countryside: hunger by quarters, childhood deaths doubled for the weak. */
function todaysRule(run) {
  const { c } = run;
  const cells = new Map();
  let deaths = 0;
  run.months.forEach((month, i) => {
    for (const row of month.cells) {
      const s = cells.get(row[c.id]) ?? { n: 1, need: 0, short: 0, streak: 0, secure: 1 };
      cells.set(row[c.id], s);
      const need = row[c.needed];
      if (!(need > 0)) continue;
      const short = Math.max(0, need - row[c.fromLarder] - row[c.fromMarket]);
      if (s.secure < 0.85) deaths += (((0.85 - s.secure) / 0.85) ** 2 * 0.08 * row[c.people]) / 12;
      deaths += row[c.childhood] * (1 - s.n);
      s.n = reserveStep(s.n, short / need);
      s.need += need;
      s.short += short;
      if ((i + 1) % 3 === 0) {
        const rate = s.short / s.need;
        s.streak = rate >= 0.1 ? s.streak + 1 : 0;
        s.secure = s.streak < 2 ? 1 - rate * 0.15 : 0.85 * (1 - rate * Math.max(0.25, Math.min(1, (s.streak - 1) / 4)));
        s.need = 0;
        s.short = 0;
      }
    }
  });
  return deaths / peopleAt12(run, "cells", c.people);
}
console.log("\nThe towns' rule of today in the countryside: further deaths, % of country people");
for (const [seed, { famine, mild }] of Object.entries(maps)) console.log(`  world-${seed}: famine ${fixed(100 * todaysRule(famine))}, mild ${fixed(100 * todaysRule(mild))}`);

console.log("\nA rate k x emptiness^p, k set so that the famine kills 10% of country people (mean of the two maps). line: none = body");
console.log("reserve, else months of food missed in the last twelve before anyone dies. Last two: over the normal year's deaths.");
console.log("shape | line | p | k a year | country famine 2101/2113 | country mild | town famine | town mild | one 70% year, towns | country | normal years, country");
for (const shape of ["even", "ration", "poor"])
  for (const [at, p] of [[null, 1], [null, 2], [null, 4], [1, 1], [2, 1], [3, 1], [1, 2], [2, 2]]) {
    line = at;
    const value = {};
    for (const [seed, { normal, famine, mild, one }] of Object.entries(maps)) {
      const rural = peopleAt12(famine, "cells", famine.c.people);
      const town = peopleAt12(famine, "rows", famine.t.people);
      // The one bad year has no countryside on file: the normal run's cells, never short, at the bad year's price.
      const short = { ...normal, months: normal.months.slice(0, one.months.length) };
      value[seed] = {
        famine: exposure(ruralTrack(famine, normal, shape), p, rural),
        mild: exposure(ruralTrack(mild, normal, shape), p, rural),
        town: exposure(townTrack(famine), p, town),
        townMild: exposure(townTrack(mild), p, town),
        oneTown: exposure(townTrack(one), p, town, 25, 36),
        oneRural: shape === "poor" ? exposure(ruralTrack(short, normal, shape, one), p, rural, 25, 36) : 0,
        usual: exposure(ruralTrack(normal, normal, shape), p, rural)
      };
    }
    const both = key => Object.values(value).map(v => v[key]);
    const k = 0.1 / ((both("famine")[0] + both("famine")[1]) / 2);
    const show = key => both(key).map(v => fixed(100 * k * v, 1)).join("/");
    const over = (key, rates) => both(key).map((v, i) => `+${fixed((100 * k * v) / rates[i], 1)}%`).join("/");
    console.log(
      [shape, at ?? "none", p, fixed(k), show("famine"), show("mild"), show("town"), show("townMild"), over("oneTown", [0.0194, 0.0229]), shape === "poor" ? over("oneRural", [0.0192, 0.0191]) : "-", show("usual")].join(" | ")
    );
  }
