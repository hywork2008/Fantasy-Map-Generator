/**
 * T6 of docs/plan/economy/settlement-remaining-tasks.md (docs/analytics/settlement-t6-20261204.md): the guilds'
 * profit share by good, every month. Wraps Markets.sell and GuildTreasury.creditGuildTreasury; observation only.
 * Run from the root of the code to measure (commits fd93865ae and 5a882bea1 were measured in worktrees):
 *
 *   FMG_SETTINGS='{...}' FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off \
 *     npx tsx docs/analytics/settlement-t6-20261204/probe.mts <map.fmg> <out.json> [months=3]
 *
 * Per good: units and after-tax revenue of the sales that paid a profit share, the margin (share / GUILD_PROFIT_SHARE),
 * and the share. Also the market price and costBasis of each good, averaged over the markets that sold it.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getMarkets } from "../../../src/extensions/economy/context/trade";
import { GUILD_PROFIT_SHARE, GuildTreasury } from "../../../src/extensions/economy/generators/guildTreasury";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg = "3"] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
applyConflictAutonomyFromEnv();
const sim = host.simulation as unknown as { worldSettings?: Record<string, string>; currentYear: number; currentMonth: number };
if (process.env.FMG_CARAVAN_RAIDS === "off") sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));

type Row = { units: number; revenue: number; margin: number; share: number; cost: number; price: number; n: number };
let byGood: Record<string, Row> = {};
let last: { good: string; units: number; revenue: number; cost: number; price: number } | null = null;

const sell = Markets.sell.bind(Markets);
Markets.sell = (args: Parameters<typeof Markets.sell>[0]) => {
  const deal = sell(args);
  last = null;
  if (deal) {
    const market = getMarkets().find(m => m.i === args.burg.market);
    const mg = market?.goods[args.good.i];
    const gross = deal.units * deal.price;
    last = {
      good: args.good.name,
      units: deal.units,
      revenue: gross - (deal.tax ?? gross * args.taxRate),
      cost: (mg?.costBasis ?? 0) * deal.units,
      price: mg?.price ?? 0
    };
  }
  return deal;
};
const credit = GuildTreasury.creditGuildTreasury.bind(GuildTreasury);
GuildTreasury.creditGuildTreasury = (burgId, domain, amount, channel) => {
  if (channel === "guild.profitShare" && last) {
    const r = (byGood[last.good] ??= { units: 0, revenue: 0, margin: 0, share: 0, cost: 0, price: 0, n: 0 });
    r.units += last.units;
    r.revenue += last.revenue;
    r.cost += last.cost;
    r.margin += amount / GUILD_PROFIT_SHARE;
    r.share += amount;
    r.price += last.price;
    r.n++;
  }
  credit(burgId, domain, amount, channel);
};

const months: unknown[] = [];
for (let m = 1; m <= Number(monthsArg); m++) {
  byGood = {};
  await advanceWorld(host, { months: 1 });
  for (const r of Object.values(byGood)) r.price /= r.n;
  months.push({ m, year: sim.currentYear, month: sim.currentMonth, byGood });
  writeFileSync(output, `${JSON.stringify(months)}\n`);
  console.error(`[t6] month ${m} ${sim.currentYear}-${sim.currentMonth}`);
}
process.exit(0);
