/**
 * Direct money writes that have not moved to the account functions yet (docs/plan/economy/advance-time-economy-pipeline.md
 * Phase 3). Every write of an account's money goes through src/extensions/economy/generators/accounts.ts; the files
 * listed below still write one directly, with the number of such lines. The lists must only shrink: a new direct
 * write, a file not on the list, or a stale count (the file was migrated) fails.
 *
 * Grep, not types: it sees `x.balance = …`, `+=`, `-=` on one line, not a write through an object literal or spread.
 * - `.balance`: market cash is all migrated and MarketTreasury.balance is readonly, so the type checker guards it
 *   too. The files left write personal cash accounts (personalCash.ts), the next account kind to move.
 * - `.treasury`: town treasuries (`burg.treasury`) are all migrated. The files left write state treasuries, guild
 *   treasuries and foreign creditors' treasuries; grep cannot tell them from a town, so a new town write in a
 *   listed file shows only as a higher count. technologyProgress.ts writes a signal named treasury, not money.
 */
import fs from "fs";
import path from "path";

const ACCOUNTS = "src/extensions/economy/generators/accounts.ts";

interface Rule {
  field: string;
  roots: string[];
  pattern: RegExp;
  notMigrated: Map<string, number>;
}

const RULES: Rule[] = [
  {
    field: "balance",
    roots: ["src/extensions/economy"],
    pattern: /\.balance\s*(=[^=]|\+=|-=)/,
    notMigrated: new Map([
      ["src/extensions/economy/generators/personalCash.ts", 12],
      ["src/extensions/economy/generators/personalCashLedger.ts", 2]
    ])
  },
  {
    field: "treasury",
    roots: ["src/extensions/economy", "src/extensions/nobility", "src/generators", "src/io"],
    pattern: /\.treasury\s*(=[^=]|\+=|-=)/,
    notMigrated: new Map([
      ["src/extensions/economy/generators/agTechInvestment.ts", 1],
      ["src/extensions/economy/generators/bondMarket.ts", 2],
      ["src/extensions/economy/generators/characterStipends.ts", 2],
      ["src/extensions/economy/generators/chemMedCommon.ts", 1],
      ["src/extensions/economy/generators/civilAdministration.ts", 1],
      ["src/extensions/economy/generators/climateDisasters.ts", 1],
      ["src/extensions/economy/generators/conquestDisruption.ts", 2],
      ["src/extensions/economy/generators/debtCoup.ts", 1],
      ["src/extensions/economy/generators/domainFiscalPolicy.ts", 1],
      ["src/extensions/economy/generators/escortHire.ts", 3],
      ["src/extensions/economy/generators/extractionPayments.ts", 1],
      ["src/extensions/economy/generators/fastAdvanceEconomy.ts", 1],
      ["src/extensions/economy/generators/fiscalAuthority.ts", 2],
      ["src/extensions/economy/generators/fiscalEvents.ts", 5],
      ["src/extensions/economy/generators/foreignDebt.ts", 8],
      ["src/extensions/economy/generators/foreignDebtDiplomacy.ts", 4],
      ["src/extensions/economy/generators/greatLibrary.ts", 2],
      ["src/extensions/economy/generators/guildMasterAssets.ts", 2],
      ["src/extensions/economy/generators/guildTreasury.ts", 4],
      ["src/extensions/economy/generators/ironwareBuyers.ts", 1],
      ["src/extensions/economy/generators/legitimacyWar.ts", 1],
      ["src/extensions/economy/generators/minting.ts", 2],
      ["src/extensions/economy/generators/moneylenders.ts", 2],
      ["src/extensions/economy/generators/navyTrade.ts", 3],
      ["src/extensions/economy/generators/overseasRelations.ts", 3],
      ["src/extensions/economy/generators/personalCash.ts", 2],
      ["src/extensions/economy/generators/playerCommerce.ts", 1],
      ["src/extensions/economy/generators/production-generator.ts", 3],
      ["src/extensions/economy/generators/publicDebtActions.ts", 2],
      ["src/extensions/economy/generators/regionalWaterAuthority.ts", 3],
      ["src/extensions/economy/generators/revenueMix.ts", 3],
      ["src/extensions/economy/generators/rightsOwnership.ts", 1],
      ["src/extensions/economy/generators/saltFinance.ts", 6],
      ["src/extensions/economy/generators/saltOwnership.ts", 1],
      ["src/extensions/economy/generators/saltPolicy.ts", 1],
      ["src/extensions/economy/generators/smelterOperations.ts", 1],
      ["src/extensions/economy/generators/stateSecretKnowledge.ts", 1],
      ["src/extensions/economy/generators/strategicProcurement.ts", 1],
      ["src/extensions/economy/generators/taxes-generator.ts", 8],
      ["src/extensions/economy/generators/technologyPatronage.ts", 1],
      ["src/extensions/economy/generators/threatCullHire.ts", 3],
      ["src/extensions/economy/generators/tradeSanctions.ts", 1],
      ["src/extensions/economy/generators/tradeSecurity.ts", 1],
      ["src/extensions/economy/generators/treasuryAllocation.ts", 5],
      ["src/extensions/economy/generators/urbanWaterSystem.ts", 1],
      ["src/extensions/economy/ui/components/StatesEditorTreasuryTab.tsx", 1],
      ["src/extensions/nobility/generators/characterLifecycle.ts", 1],
      ["src/generators/fastAdvance/historyStubFunding.ts", 1],
      ["src/generators/frontierGovernance.ts", 1],
      ["src/generators/portDevelopment.ts", 1],
      ["src/generators/technologyProgress.ts", 1],
      ["src/generators/wildernessEcology.ts", 2],
      ["src/io/auto-update.ts", 2]
    ])
  }
];

function listSources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return listSources(file);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [file] : [];
  });
}

const problems: string[] = [];
let remaining = 0;
let remainingFiles = 0;
for (const rule of RULES) {
  const seen = new Set<string>();
  for (const file of rule.roots.flatMap(listSources)) {
    const rel = file.split(path.sep).join("/");
    if (rel === ACCOUNTS) continue;
    const lines = fs.readFileSync(file, "utf8").split("\n");
    const hits = lines.flatMap((line, i) => (rule.pattern.test(line) ? [`${rel}:${i + 1}: ${line.trim()}`] : []));
    const allowed = rule.notMigrated.get(rel);
    if (allowed !== undefined) seen.add(rel);
    if (!hits.length && allowed === undefined) continue;
    if (allowed === undefined) {
      problems.push(`${rel}: direct .${rule.field} write; use accounts.ts`, ...hits.map(h => `  ${h}`));
    } else if (hits.length > allowed) {
      problems.push(
        `${rel}: ${hits.length} direct .${rule.field} writes, ${allowed} allowed; use accounts.ts`,
        ...hits.map(h => `  ${h}`)
      );
    } else if (hits.length < allowed) {
      problems.push(
        `${rel}: ${hits.length} direct .${rule.field} writes, list says ${allowed}; lower the count in scripts/lint-money-writes.ts`
      );
    }
  }
  for (const rel of rule.notMigrated.keys()) {
    if (!seen.has(rel)) problems.push(`${rel}: on the .${rule.field} list but not found; remove it from scripts/lint-money-writes.ts`);
  }
  remaining += [...rule.notMigrated.values()].reduce((sum, n) => sum + n, 0);
  remainingFiles += rule.notMigrated.size;
}

if (problems.length) {
  console.error("lint:money-writes failed:");
  for (const line of problems) console.error(`  ${line}`);
  process.exit(1);
}
console.log(`lint:money-writes passed. ${remaining} direct money writes left (${remainingFiles} file entries).`);
