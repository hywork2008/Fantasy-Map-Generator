// Whether the herds' care and the milking take the hands from haymaking (docs/analytics/rural-slack-20270101.md §11):
// each month over the cells with herds, the hay days planned and those the hands could give, the hay cut and kept, the
// grass left uncut, the feed bought, and the feed the herds needed and went without.
// Peace, no caravan raids, normal weather. Weights in tonnes of dry matter, work in days.
// HAY_YEAR: the share of the normal grass and haymaking days in months 13-24, with the grain harvest at 70% (a wet, cold
// year, §12). It works only in a checkout with hay-year.patch applied; the code itself has no bad grass year.
// Usage: FMG_CONFLICT_AUTONOMY=peace npm run measure:maps -- --probe docs/analytics/rural-slack-20270101/hayProbe.mts \
//   --out <dir> --months 16 <maps>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getOrCreateFaunaStockTable, getOrCreateLivestockFeedTable } from "../../../src/extensions/economy/economyContext";
import { calculateHusbandryDemand } from "../../../src/extensions/economy/generators/husbandry";
import { getHusbandryLaborBudget } from "../../../src/extensions/economy/generators/husbandryLabor";
import { setDebugDisasterPins } from "../../../src/extensions/economy/generators/climateDisasters";
import { WORKABLE_DAYS_PER_ADULT } from "../../../src/extensions/economy/generators/agriculturalLandUse";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, months] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
const simulation = host.simulation as unknown as { worldSettings?: Record<string, string> };
simulation.worldSettings = { ...simulation.worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings({ harvestVariability: 0 });

writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
for (let step = 1; step <= Number(months); step++) {
  const bad = Boolean(process.env.HAY_YEAR) && step > 12 && step <= 24;
  (globalThis as { __hayYear?: number }).__hayYear = bad ? Number(process.env.HAY_YEAR) : 1;
  if (process.env.HAY_YEAR)
    setDebugDisasterPins(
      bad
        ? getWorldContext()
            .pack.states.filter(state => state?.i && !state.removed)
            .map(state => ({ stateId: state.i, stage: "active", kind: "wetHarvest", shortfall: 0.3 }))
        : []
    );
  await advanceWorld(host, { months: 1 });
  const world = getWorldContext();
  const feed = getOrCreateLivestockFeedTable() ?? {};
  const row: Record<string, number> = { step, shortCells: 0 };
  const add = (key: string, value: number) => {
    row[key] = (row[key] ?? 0) + value;
  };
  for (const [id, ledger] of Object.entries(feed)) {
    const cell = Number(id);
    if (!(ledger.requiredKg > 0)) continue;
    row.month = ((ledger.feedPeriod ?? 0) % 12) + 1;
    const month = row.month - 1;
    const demand = calculateHusbandryDemand(world, cell);
    const budget = getHusbandryLaborBudget(cell, month, demand);
    add("hayPlannedDays", (demand.hayWorkers ?? 0) * WORKABLE_DAYS_PER_ADULT * (demand.hayMonthlyLaborWeights?.[month] ?? 0));
    add("hayGivenDays", budget.hayCapacityDays);
    add("careShortDays", budget.careRequiredDays - budget.careDays);
    for (const key of ["harvestedKg", "unharvestedKg", "hayKg", "purchasedKg", "soldKg", "requiredKg", "unmetKg", "hayConsumedKg"] as const)
      add(key.replace("Kg", ""), (ledger[key] ?? 0) / 1000);
    if (ledger.unmetKg > ledger.requiredKg * 0.01) row.shortCells += 1;
  }
  const herds = getOrCreateFaunaStockTable() ?? {};
  for (const [key, herd] of Object.entries(herds)) {
    const species = key.slice(key.indexOf(":") + 1);
    if (["Sheep", "Cattle", "Horses", "Goats"].includes(species)) add(species, herd.young + herd.breeding + herd.old);
  }
  appendFileSync(output, `${JSON.stringify(row)}\n`);
}
process.exit(0);
