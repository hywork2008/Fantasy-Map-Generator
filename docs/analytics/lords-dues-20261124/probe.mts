/**
 * Lords' dues and households on a real map (docs/plan/lords-share.md §5): runs <months> and records,
 * each month, the rent and tithe owed and paid, the lords' spending, and the money held by rural and
 * town households, lords' purses, churches and states. Ends with the goods annual balance.
 *
 *   FMG_SETTINGS='{}' npx tsx docs/analytics/lords-dues-20261124/probe.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { openCheckpoint } from "../../../scripts/lib/resumableRun.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getMarkets } from "../../../src/extensions/economy/context/trade";
import { getHouseholdWealth } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { getParishGrainStats } from "../../../src/extensions/economy/generators/foodProduction";
import { getGoodsAnnualBalance } from "../../../src/extensions/economy/generators/goodsAnnualBalance";
import { getLastLordSpending } from "../../../src/extensions/economy/generators/lordHouseholds";
import { getLastLordsDues } from "../../../src/extensions/economy/generators/lordsDues";
import { getLordPurses } from "../../../src/extensions/economy/generators/rightsOwnership";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

type Row = Record<string, number>;
const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 36);
const host = createNodeSimulationHost();
const run = openCheckpoint<{ rows: Row[] }>(output);
await host.loadArchive(run.archive ?? new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
const settings = JSON.parse(process.env.FMG_SETTINGS ?? "{}");
setMarketSettings(settings);

const sum = (values: Iterable<number>) => {
  let total = 0;
  for (const value of values) total += Number.isFinite(value) ? value : 0;
  return Math.round(total * 100) / 100;
};

function snapshot(month: number): Row {
  const { pack } = getWorldContext();
  const states = (pack.states ?? []).filter(s => s?.i && !s.removed);
  const burgs = (pack.burgs ?? []).filter(b => b?.i && !b.removed);
  const dues = getLastLordsDues();
  const spending = getLastLordSpending();
  const purses = getLordPurses();
  return {
    month,
    rentDue: dues?.rentDue ?? 0,
    rent: dues?.rent ?? 0,
    titheDue: dues?.titheDue ?? 0,
    tithe: dues?.tithe ?? 0,
    lordSpent: spending?.spent ?? 0,
    lordGoods: spending?.goods ?? 0,
    lordCash: spending?.cash ?? 0,
    lordPurses: sum(Object.values(purses)),
    lordPurseCount: Object.keys(purses).length,
    rural: sum(getMarkets().map(m => m.foodLedger?.ruralHouseholdWealth ?? 0)),
    urban: sum(burgs.map(b => getHouseholdWealth(b.i))),
    marketTreasury: sum(getMarkets().map(m => m.marketTreasury?.balance ?? 0)),
    burgTreasury: sum(burgs.map(b => b.treasury ?? 0)),
    stateTreasury: sum(states.map(s => s.treasury ?? 0)),
    church: sum(states.map(s => s.departmentBalances?.ecclesiastica ?? 0)),
    characters: sum((pack.characters ?? []).filter(c => !c.dead).map(c => c.wealth ?? 0)),
    ruralPopulation: sum(pack.cells.pop as unknown as number[]),
    urbanPopulation: sum(burgs.map(b => b.population ?? 0)),
    // The parishes' tithe grain: in barns now, and kept, given as alms and lost so far (cumulative).
    parishBarn: sum(getMarkets().flatMap(m => Object.values(m.foodLedger?.parishGrainStore ?? {}))),
    parishStored: getParishGrainStats().stored,
    parishAlms: getParishGrainStats().alms,
    parishLost: getParishGrainStats().lost
  };
}

const rows: Row[] = run.state?.rows ?? [];
for (let month = run.nextMonth; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  rows.push(snapshot(month));
  const r = rows[rows.length - 1];
  console.log(`month ${month} rent ${r.rent}/${r.rentDue} tithe ${r.tithe}/${r.titheDue} purses ${r.lordPurses} rural ${r.rural}`);
  await run.save(host, month, { rows });
}
writeFileSync(output, JSON.stringify({ input, settings, rows, world: getGoodsAnnualBalance() }));
run.finish();
