/**
 * Direct money writes that have not moved to the account functions yet (docs/plan/economy/advance-time-economy-pipeline.md
 * Phase 3). Every write of a `.balance` in src/extensions/economy goes through accounts.ts; the files below still write
 * one directly, with the number of such lines. The list must only shrink: a new direct write, a file not on the list,
 * or a stale count (the file was migrated) fails.
 *
 * Grep, not types: it sees `x.balance = …`, `+=`, `-=` on one line, not a balance set through an object literal or
 * spread. When the last market-cash write has moved, MarketTreasury.balance becomes readonly and the type checker takes over.
 */
import fs from "fs";
import path from "path";

const ROOT = "src/extensions/economy";
const ACCOUNTS = "src/extensions/economy/generators/accounts.ts";
const DIRECT_WRITE = /\.balance\s*(=[^=]|\+=|-=)/;

const NOT_MIGRATED = new Map<string, number>([
  ["src/extensions/economy/generators/byproductExport.ts", 1],
  ["src/extensions/economy/generators/characterStipends.ts", 2],
  ["src/extensions/economy/generators/craftCredit.ts", 2],
  ["src/extensions/economy/generators/creditPool.ts", 5],
  ["src/extensions/economy/generators/foodImportNetwork.ts", 2],
  ["src/extensions/economy/generators/foodLedgerConsumption.ts", 2],
  ["src/extensions/economy/generators/foodProcessingLedger.ts", 1],
  ["src/extensions/economy/generators/foodProduction.ts", 1],
  ["src/extensions/economy/generators/forestGlasshouses.ts", 2],
  ["src/extensions/economy/generators/grainArbitrage.ts", 2],
  ["src/extensions/economy/generators/guildTreasury.ts", 2],
  ["src/extensions/economy/generators/hearthAsh.ts", 1],
  ["src/extensions/economy/generators/householdWealth.ts", 5],
  ["src/extensions/economy/generators/livestockFeed.ts", 4],
  ["src/extensions/economy/generators/marketDissolution.ts", 1],
  ["src/extensions/economy/generators/marketPurchases.ts", 1],
  ["src/extensions/economy/generators/markets-generator.ts", 4],
  ["src/extensions/economy/generators/merchantTradeCapital.ts", 15],
  ["src/extensions/economy/generators/minting.ts", 2],
  ["src/extensions/economy/generators/navyTrade.ts", 2],
  ["src/extensions/economy/generators/personalCash.ts", 13],
  ["src/extensions/economy/generators/personalCashLedger.ts", 2],
  ["src/extensions/economy/generators/playerCommerce.ts", 2],
  ["src/extensions/economy/generators/ruralTextileProduction.ts", 1],
  ["src/extensions/economy/generators/saltFinance.ts", 1],
  ["src/extensions/economy/generators/saltLogistics.ts", 2],
  ["src/extensions/economy/generators/slaughter.ts", 2],
  ["src/extensions/economy/generators/textileCommissions.ts", 1],
  ["src/extensions/economy/generators/textileDemand.ts", 1],
  ["src/extensions/economy/generators/transportAssetOrders.ts", 4],
  ["src/extensions/economy/generators/winterSlaughterSettlement.ts", 1]
]);

function listSources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return listSources(file);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [file] : [];
  });
}

const problems: string[] = [];
const seen = new Set<string>();
for (const file of listSources(ROOT)) {
  const rel = file.split(path.sep).join("/");
  if (rel === ACCOUNTS) continue;
  const lines = fs.readFileSync(file, "utf8").split("\n");
  const hits = lines.flatMap((line, i) => (DIRECT_WRITE.test(line) ? [`${rel}:${i + 1}: ${line.trim()}`] : []));
  const allowed = NOT_MIGRATED.get(rel);
  if (allowed !== undefined) seen.add(rel);
  if (!hits.length && allowed === undefined) continue;
  if (allowed === undefined) {
    problems.push(`${rel}: direct balance write; use accounts.ts`, ...hits.map(h => `  ${h}`));
  } else if (hits.length > allowed) {
    problems.push(`${rel}: ${hits.length} direct balance writes, ${allowed} allowed; use accounts.ts`, ...hits.map(h => `  ${h}`));
  } else if (hits.length < allowed) {
    problems.push(`${rel}: ${hits.length} direct balance writes, list says ${allowed}; lower the count in scripts/lint-money-writes.ts`);
  }
}
for (const rel of NOT_MIGRATED.keys()) {
  if (!seen.has(rel)) problems.push(`${rel}: on the list but not found; remove it from scripts/lint-money-writes.ts`);
}

if (problems.length) {
  console.error("lint:money-writes failed:");
  for (const line of problems) console.error(`  ${line}`);
  process.exit(1);
}
const remaining = [...NOT_MIGRATED.values()].reduce((sum, n) => sum + n, 0);
console.log(`lint:money-writes passed. ${remaining} direct balance writes left in ${NOT_MIGRATED.size} files.`);
