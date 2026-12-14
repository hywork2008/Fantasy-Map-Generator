/**
 * The iron yardstick of `npm run sim` samples taken with `--sample-detail iron` (docs/plan/iron-distribution.md §5 J-1
 * option D3). Two yardsticks, chosen with --metric:
 *  - emptyDays (default until the calibration order of §5 J-1.3 is done, §5 J-1.1): the share of samples in which a
 *    market without an iron furnace had no Iron Ingot, averaged over those markets, and the markets short of it (a
 *    share of 0.3 or more). Read at the samples, so sample often (--sample-every-months 1) for a fair share of days.
 *  - loss: the loss the iron shortfall makes, a year, averaged over the samples: each loss in its own unit (the farms'
 *    field days and harvest, the towns' craft days) and the priced total (ironShortfallObservation.ts).
 *
 * Usage: npm run iron:metric -- <samples.ndjson> [more.ndjson] [--metric emptyDays|loss] [--from YYYY-MM] [--json out.json]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import type {
  IronFarmLoss,
  IronShortfallObservation,
  IronTownLoss
} from "../src/extensions/economy/generators/ironShortfallObservation";

const METRICS = ["emptyDays", "loss"] as const;
type Metric = (typeof METRICS)[number];
/** Below this stock a market's Iron Ingot counts as empty, as in the iron probes (docs/analytics/iron-*). */
const EMPTY_STOCK = 0.05;
/** A market empty this share of the time is short of iron (iron-distribution.md §2.5). */
const SHORT_SHARE = 0.3;

const args = process.argv.slice(2);
const files: string[] = [];
let metric: Metric = "emptyDays";
let from: string | undefined;
let jsonOut: string | undefined;
for (let index = 0; index < args.length; index++) {
  const arg = args[index];
  const value = () => {
    const next = args[++index];
    if (next === undefined) throw new Error(`${arg} needs a value`);
    return next;
  };
  if (arg === "--metric") {
    const chosen = value();
    if (!(METRICS as readonly string[]).includes(chosen)) throw new Error(`--metric is one of ${METRICS.join(", ")}`);
    metric = chosen as Metric;
  } else if (arg === "--from") from = value();
  else if (arg === "--json") jsonOut = value();
  else if (arg.startsWith("--")) throw new Error(`Unknown option ${arg}`);
  else files.push(arg);
}
if (!files.length) {
  console.error(
    "Usage: npm run iron:metric -- <samples.ndjson> [more.ndjson] [--metric emptyDays|loss] [--from YYYY-MM] [--json out.json]"
  );
  process.exit(1);
}

type Sample = { date: string; iron?: IronShortfallObservation | null };

function readSamples(file: string): Sample[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map(line => JSON.parse(line) as Sample)
    .filter(sample => sample.iron && (!from || sample.date >= from));
}

function emptyDays(samples: Sample[]) {
  const counts = new Map<number, { empty: number; seen: number }>();
  for (const sample of samples) {
    for (const market of sample.iron?.markets ?? []) {
      if (market.ironWorks) continue;
      const count = counts.get(market.marketId) ?? { empty: 0, seen: 0 };
      count.seen += 1;
      if (!((market.stock["Iron Ingot"] ?? 0) > EMPTY_STOCK)) count.empty += 1;
      counts.set(market.marketId, count);
    }
  }
  const shares = [...counts].map(([marketId, { empty, seen }]) => ({ marketId, share: seen ? empty / seen : 0 }));
  const mean = shares.length ? shares.reduce((sum, row) => sum + row.share, 0) / shares.length : 0;
  return {
    marketsWithoutIron: shares.length,
    emptyShare: round(mean, 3),
    shortMarkets: shares.filter(row => row.share >= SHORT_SHARE).length,
    byMarket: Object.fromEntries(shares.map(row => [row.marketId, round(row.share, 3)]))
  };
}

function loss(samples: Sample[]) {
  const keys: (keyof IronFarmLoss)[] = [
    "hectares",
    "fieldDays",
    "extraFieldDays",
    "harvestTonnes",
    "harvestLossTonnes",
    "extraFieldDaysValue",
    "harvestLossValue"
  ];
  const farm = Object.fromEntries(keys.map(key => [key, 0])) as Record<keyof IronFarmLoss, number>;
  const townKeys: (keyof IronTownLoss)[] = ["craftDays", "extraCraftDays", "extraCraftDaysValue"];
  const town = Object.fromEntries(townKeys.map(key => [key, 0])) as Record<keyof IronTownLoss, number>;
  let lossValue = 0;
  const byMarket = new Map<number, number>();
  for (const sample of samples) {
    const total = sample.iron?.total;
    if (!total) continue;
    for (const key of keys) farm[key] += total.farm[key] / samples.length;
    // Samples taken before option F-town (§5 J-1.10) carry no town loss.
    for (const key of townKeys) town[key] += (total.town?.[key] ?? 0) / samples.length;
    lossValue += total.lossValue / samples.length;
    for (const market of sample.iron?.markets ?? [])
      byMarket.set(market.marketId, (byMarket.get(market.marketId) ?? 0) + market.lossValue / samples.length);
  }
  return {
    lossValue: round(lossValue, 1),
    farm: Object.fromEntries(keys.map(key => [key, round(farm[key], 1)])),
    extraFieldDaysShare: round(farm.fieldDays > 0 ? farm.extraFieldDays / farm.fieldDays : 0, 4),
    harvestLossShare: round(farm.harvestTonnes > 0 ? farm.harvestLossTonnes / farm.harvestTonnes : 0, 4),
    town: Object.fromEntries(townKeys.map(key => [key, round(town[key], 1)])),
    extraCraftDaysShare: round(town.craftDays > 0 ? town.extraCraftDays / town.craftDays : 0, 4),
    byMarket: Object.fromEntries([...byMarket].map(([id, value]) => [id, round(value, 1)]))
  };
}

function round(value: number, digits: number): number {
  return Math.round(value * 10 ** digits) / 10 ** digits;
}

const results: Record<string, unknown> = {};
for (const file of files) {
  const samples = readSamples(file);
  const result = metric === "emptyDays" ? emptyDays(samples) : loss(samples);
  results[basename(file)] = { samples: samples.length, ...result };
  if (metric === "emptyDays") {
    const row = result as ReturnType<typeof emptyDays>;
    console.log(
      `${basename(file)}: ${samples.length} samples, ${row.marketsWithoutIron} markets without iron, empty share ${row.emptyShare}, short markets ${row.shortMarkets}`
    );
  } else {
    const row = result as ReturnType<typeof loss>;
    console.log(
      `${basename(file)}: ${samples.length} samples, loss ${row.lossValue} a year (field days +${row.farm.extraFieldDays} = ${round(row.extraFieldDaysShare * 100, 2)}%, ` +
        `harvest −${row.farm.harvestLossTonnes} t = ${round(row.harvestLossShare * 100, 2)}%, ` +
        `craft days +${row.town.extraCraftDays} = ${round(row.extraCraftDaysShare * 100, 2)}%)`
    );
  }
}
if (jsonOut) writeFileSync(jsonOut, `${JSON.stringify({ metric, from: from ?? null, results }, null, 1)}\n`);
