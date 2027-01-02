/**
 * Checks the reckoning from three years against the run of ten (living-shortfall-penalties.md §7.2). Usage:
 * node project.mjs <long.jsonl>. Each town goes on buying the share of its steady need it bought in year 3; its
 * holdings are worn and refilled month by month, and the deaths of thin bedding and clothes reckoned for year 10 with
 * the year 3 weather and people, no fuel short. The defaults of the settings, as in summary.mjs.
 */
import { readFileSync } from "node:fs";

const [head, ...months] = readFileSync(process.argv[2], "utf8").trim().split("\n").map(row => JSON.parse(row));
const at = Object.fromEntries(head.columns.map((name, i) => [name, i]));
const year = n => months.slice(12 * (n - 1), 12 * n);
const KINDS = [
  { held: "heldBlankets", need: "blanketNeed", got: "blanketGot", life: 96, weight: 0.5 },
  { held: "heldClothes", need: "clothesNeed", got: "clothesGot", life: 24, weight: 0.4 }
];
const towns = new Map();
for (const month of year(3))
  for (const row of month.rows) towns.set(row[0], [...(towns.get(row[0]) ?? []), row]);

let deaths = 0;
let people = 0;
const heldSum = [0, 0];
for (const rows of towns.values()) {
  const last = rows.at(-1);
  const sum = key => rows.reduce((total, row) => total + row[at[key]], 0);
  const bought = KINDS.map(kind => Math.min(1, sum(kind.got) / sum(kind.need)));
  const held = KINDS.map(kind => last[at[kind.held]]);
  for (let month = 37; month <= 120; month++) {
    const row = rows[(month - 1) % 12] ?? last;
    KINDS.forEach((kind, i) => {
      held[i] = Math.min(1, held[i] * (1 - 1 / kind.life) + bought[i] / kind.life);
    });
    if (month <= 108) continue;
    const kept = KINDS.reduce((left, kind, i) => left * (1 - (kind.weight * Math.max(0, 0.75 - held[i])) / 0.75), 1);
    const weight = row[at.elders] + 0.5 * row[at.children] + 0.1 * row[at.adults];
    deaths += (row[at.coldness] * (1 - kept) * 0.1 * weight) / 12;
    people += row[at.people] / 12;
  }
  held.forEach((value, i) => {
    heldSum[i] += value * last[at.people];
  });
}
const everyone = [...towns.values()].reduce((total, rows) => total + rows.at(-1)[at.people], 0);
const end = year(10).at(-1).rows;
const run = key => end.reduce((t, row) => t + row[at[key]] * row[at.people], 0) / end.reduce((t, row) => t + row[at.people], 0);
let real = 0;
let realPeople = 0;
for (const month of year(10)) {
  for (const row of month.rows) realPeople += row[at.people] / 12;
  for (const reasons of Object.values(month.vital)) real += reasons.coldTextiles ?? 0;
}
console.log(`year 10            reckoned from year 3 | run`);
console.log(`blankets held      ${(heldSum[0] / everyone).toFixed(3)} | ${run("heldBlankets").toFixed(3)}`);
console.log(`clothes held       ${(heldSum[1] / everyone).toFixed(3)} | ${run("heldClothes").toFixed(3)}`);
console.log(`deaths, textiles   ${((deaths / people) * 1000).toFixed(3)} | ${((real / realPeople) * 1000).toFixed(3)} per 1000`);
