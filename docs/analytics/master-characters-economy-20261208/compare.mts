#!/usr/bin/env tsx
/**
 * Compares two `npm run sim` runs of the same map: one without Characters made (none) and one with the
 * "All master opening characters" preset made before time advances (master). Reads the samples, money flows
 * and settlement reports in docs/analytics/raw/master-characters-economy-20261208/ and prints markdown.
 *
 *   npx tsx docs/analytics/master-characters-economy-20261208/compare.mts <raw-dir>
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2] ?? "docs/analytics/raw/master-characters-economy-20261208";
const lines = (file: string) =>
  readFileSync(join(dir, file), "utf8")
    .split("\n")
    .filter(Boolean)
    .map(line => JSON.parse(line));
const runs = ["none", "master"] as const;
type Run = (typeof runs)[number];
const samples = Object.fromEntries(runs.map(r => [r, lines(`${r}-samples.ndjson`)])) as Record<Run, any[]>;
const flows = Object.fromEntries(runs.map(r => [r, lines(`${r}-flows.ndjson`)])) as Record<Run, any[]>;
const settle = Object.fromEntries(runs.map(r => [r, lines(`${r}-settle.ndjson`)])) as Record<Run, any[]>;

const f = (v: number, d = 0) => (Number.isFinite(v) ? v.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d }) : "—");
const pct = (a: number, b: number) => (a ? `${b >= a ? "+" : ""}${(((b - a) / Math.abs(a)) * 100).toFixed(1)}%` : "—");
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const months = [1, 6, 12, 24, 36].filter(m => m <= Math.min(samples.none.length, samples.master.length));

function table(title: string, rows: [string, (s: any, run: Run, i: number) => number, number?][]) {
  console.log(`\n### ${title}\n`);
  console.log(`| 項目 | ${months.map(m => `${m}か月 none → master`).join(" | ")} |`);
  console.log(`| --- | ${months.map(() => "---").join(" | ")} |`);
  for (const [label, get, digits] of rows) {
    const cells = months.map(m => {
      const a = get(samples.none[m - 1], "none", m - 1);
      const b = get(samples.master[m - 1], "master", m - 1);
      return `${f(a, digits)} → ${f(b, digits)} (${pct(a, b)})`;
    });
    console.log(`| ${label} | ${cells.join(" | ")} |`);
  }
}

const totals = (s: any) => s.wealth.totals;
const money = (s: any) =>
  sum(
    [
      "stateTreasury",
      "statePurse",
      "stateDepartments",
      "burgTreasury",
      "guilds",
      "urbanHouseholds",
      "ruralHouseholds",
      "marketBalance",
      "tradeCapital",
      "lordPurses"
    ].map(k => totals(s)[k] ?? 0)
  ) + (s.wealth.personalCash?.total ?? totals(s).characters);

console.log(`## 開始の時点（1か月目の決済の opening）\n`);
console.log(`| 区分 | none | master | 差 |`);
console.log(`| --- | ---: | ---: | ---: |`);
const open = (run: Run) => settle[run][0].money.opening as Record<string, number>;
for (const key of Object.keys(open("none"))) {
  const a = open("none")[key];
  const b = open("master")[key];
  console.log(`| ${key} | ${f(a, 2)} | ${f(b, 2)} | ${f(b - a, 2)} |`);
}
console.log(`| 計 | ${f(sum(Object.values(open("none"))), 2)} | ${f(sum(Object.values(open("master"))), 2)} | ${f(sum(Object.values(open("master"))) - sum(Object.values(open("none"))), 2)} |`);

table("お金の在り処（月末）", [
  ["お金の総量", s => money(s)],
  ["国庫 stateTreasury", s => totals(s).stateTreasury],
  ["町の財布 burgTreasury", s => totals(s).burgTreasury],
  ["町の世帯 urbanHouseholds", s => totals(s).urbanHouseholds],
  ["村の世帯 ruralHouseholds", s => totals(s).ruralHouseholds],
  ["市場の財布 marketBalance", s => totals(s).marketBalance],
  ["交易の資本 tradeCapital", s => totals(s).tradeCapital],
  ["ギルド guilds", s => totals(s).guilds],
  ["領主の財布 lordPurses", s => totals(s).lordPurses],
  ["個人の口座の計 personalCashTotal", s => s.wealth.personalCash?.total ?? 0],
  ["うち作られた人物の所持金", s => totals(s).characters],
  ["うち役職の共同の財布 abstract", s => s.wealth.personalCash?.abstract ?? 0],
  ["うち遺産 estates", s => s.wealth.personalCash?.estates ?? 0],
  ["累計の造幣 totalMinted", s => sum(s.wealth.states.map((x: any) => x.totalMinted))]
]);

table("人と物流", [
  ["人口（千人）", s => s.world.population, 1],
  ["町の人口（千人）", s => s.world.urbanPopulation, 1],
  ["隊商 caravansActive", s => s.world.caravansActive],
  ["運送中の荷 shipmentsInFlight", s => s.world.shipmentsInFlight],
  ["交易路の荷 slots（月）", s => sum(s.corridors.map((c: any) => c.slots))],
  ["交易路の値 value（月）", s => sum(s.corridors.map((c: any) => c.value))],
  ["交易の売上 saleValue（月）", s => s.trade.settlement.saleValue],
  ["人物の出資 investedByCharacters（月）", s => s.trade.settlement.investedByCharacters],
  ["人物の出資残高 characterPrincipal", s => s.trade.capital.characterPrincipal],
  ["資本不足 capitalShortfall（月）", s => s.trade.settlement.capitalShortfall],
  ["資本が無く運べない noCapital の市場数", s => s.trade.capital.byMarket.filter((m: any) => m.noCapital > 0).length]
]);

const grain = (s: any) => {
  const xs = s.wealth.markets.map((m: any) => m.grainPrice).filter((v: number) => v > 0);
  return xs.length ? sum(xs) / xs.length : 0;
};
table("値段・食料・贅沢品", [
  ["主食の値段（市場の平均）", grain, 3],
  ["物価水準（国の平均）", s => sum(s.wealth.states.map((x: any) => x.priceLevel)) / s.wealth.states.length, 3],
  ["町の贅沢品の支出（月）", s => s.luxury?.demand?.spend ?? 0, 1],
  ["人物の贅沢品の支出（月）", s => s.luxury?.characters?.spend ?? 0, 1],
  ["市場の財布が10未満の市場数", s => s.wealth.markets.filter((m: any) => m.balance < 10).length],
  ["町の世帯が10未満の町数", s => s.wealth.burgs.filter((b: any) => b.households < 10).length],
  ["町の財布が10未満の町数", s => s.wealth.burgs.filter((b: any) => b.treasury < 10).length]
]);

console.log(`\n### 人物の所持金（区分ごと、36か月目）\n`);
const last = (run: Run) => samples[run][Math.min(samples.none.length, samples.master.length) - 1];
const classes = [...new Set([...Object.keys(last("none").wealth.characters), ...Object.keys(last("master").wealth.characters)])].sort();
console.log(`| 区分 | none 人数 | none 計 | master 人数 | master 計 | master 中央値 |`);
console.log(`| --- | ---: | ---: | ---: | ---: | ---: |`);
for (const c of classes) {
  const a = last("none").wealth.characters[c] ?? { count: 0, total: 0, median: 0 };
  const b = last("master").wealth.characters[c] ?? { count: 0, total: 0, median: 0 };
  console.log(`| ${c} | ${a.count} | ${f(a.total)} | ${b.count} | ${f(b.total)} | ${f(b.median, 1)} |`);
}

console.log(`\n### 36か月の累計の流れ（段ごと、差の大きい順）\n`);
const flowTotals = (run: Run) => {
  const out = new Map<string, Record<string, number>>();
  for (const row of flows[run])
    for (const flow of row.flows) {
      const acc = out.get(flow.step) ?? {};
      for (const [k, v] of Object.entries(flow)) if (k !== "step") acc[k] = (acc[k] ?? 0) + (v as number);
      out.set(flow.step, acc);
    }
  return out;
};
const fa = flowTotals("none");
const fb = flowTotals("master");
const steps = [...new Set([...fa.keys(), ...fb.keys()])];
const holders = ["characters", "urbanHouseholds", "marketBalance", "stateTreasury", "burgTreasury", "tradeCapital", "net"];
const diffs = steps
  .flatMap(step => holders.map(h => ({ step, h, a: fa.get(step)?.[h] ?? 0, b: fb.get(step)?.[h] ?? 0 })))
  .filter(d => Math.abs(d.b - d.a) >= 1)
  .sort((x, y) => Math.abs(y.b - y.a) - Math.abs(x.b - x.a))
  .slice(0, 25);
console.log(`| 段 | 持ち主 | none | master | 差 |`);
console.log(`| --- | --- | ---: | ---: | ---: |`);
for (const d of diffs) console.log(`| ${d.step} | ${d.h} | ${f(d.a)} | ${f(d.b)} | ${f(d.b - d.a)} |`);

console.log(`\n### 保存則（決済の報告の残差の最大）\n`);
for (const run of runs) {
  let worst = 0;
  for (const report of settle[run]) for (const v of Object.values(report.money.residual as Record<string, number>)) worst = Math.max(worst, Math.abs(v));
  console.log(`- ${run}: ${settle[run].length} か月、残差の最大 ${worst.toExponential(2)}`);
}
