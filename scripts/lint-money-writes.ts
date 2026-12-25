/**
 * Direct money writes that have not moved to the account functions yet (docs/plan/economy/advance-time-economy-pipeline.md
 * Phase 3). Every write of an account's money goes through src/extensions/economy/generators/accounts.ts; the files
 * listed below still write one directly, with the number of such lines. The lists must only shrink: a new direct
 * write, a file not on the list, or a stale count (the file was migrated) fails.
 *
 * Grep, not types: it sees `x.balance = …`, `+=`, `-=`, `*=`, `/=` on one line, not a write through an object literal or
 * spread.
 * - `.balance`: market cash and personal cash accounts are all migrated. MarketTreasury.balance is readonly, so the
 *   type checker guards market cash too.
 * - `.treasury`: town, state and domain guild treasuries are all migrated. buildStateSignals.ts writes a signal
 *   named treasury, not money, and stays listed. startMoney.ts scales a guild chapter's treasury, which nothing
 *   else writes yet, and stays listed.
 * - `.wealth`: a Character's money in the Economy extension is all migrated. The Characters extension does not
 *   depend on the economy, so its theft and bribe writes (characterSimulationHooks.ts) stay listed; with the economy
 *   on they reach the personal cash account through the bound accessor and post as `character.wealth`.
 *   commitmentWeights.ts writes a commitment weight named wealth, not money.
 * - `.householdWealth` / `.ruralHouseholdWealth`: town and farm household purses are all migrated.
 * - `.householdPurse`, `.departmentBalances…` and a department written through a variable named `balances`
 *   (`balances.x =`, `balances[key] =`, the name every caller uses): a ruler's purse and the departments are all
 *   migrated. treasuryAllocation.ts's ensureDepartmentBalances creates zero purses and stays listed.
 * - `.tradeWorkingCapital` / `.tradeEscrow`: the merchants' trading capital and escrow are all migrated.
 * - A lord's purse, written through a variable named `purses` (`purses[key] =`, the name every caller uses for
 *   getLordPurses()): all migrated. heating.ts names its town household purses `purses` too and stays listed.
 * - A market's claims (§4.4: the farms' grain, tithe, hay and goods credit, the salt works', merchant houses' and
 *   towns' credit, the farms' salt debt), held in `MarketTreasury.claims`: only marketClaims.ts writes them
 *   (`.claims.salt[k] =`, `.claims ??=`, `delete x.claims…`, and the fields saves held them in before,
 *   `.ruralGrainPayable =`, `.tradePayables[k] =`, …). The Economy slice migration (economy/archiveMigrations.ts)
 *   moves those old fields into `claims` when a save is read; it does not import marketClaims.ts, which would close an
 *   import cycle through the host's slice registry.
 * - `.stock` (Phase 4, §4.5): a market's goods stock goes through stockMoves.ts (postStock / setStock). The files
 *   listed still write it directly. Some of them write a `stock` that is not goods: a guild's, an academy's or the
 *   technology's knowledge (a share from 0 to 1), and stay listed until that is told apart. textileCommissions.ts
 *   writes an estimate's preview copy, which is no market stock. A whole row put in place with stock in it goes
 *   through replaceStockRow.
 * - A granary's stock (`.foodStockAge0`–`3`, `.storageOverflow`, a crop lot's `.age0`–`3` / `.overflow` / `[age]`):
 *   written only inside a function that runs in granaryMoves.ts's trackGranary. Grep cannot see that, so the files
 *   that write granaries are listed with their counts, and a new file or line fails until it is checked and listed.
 *   armsTheft.ts, faunaPopulation.ts, livestockLots.ts, slaughterTransactions.ts and marketDissolution.ts's
 *   lines write the age buckets of weapons, herds and carcasses, not granaries.
 */
import fs from "fs";
import path from "path";

const ACCOUNTS = "src/extensions/economy/generators/accounts.ts";

/** Searched for every field: wherever simulation code can reach the economy's money and goods. */
const ROOTS = ["src/extensions", "src/generators", "src/io", "src/simulation"];

interface Rule {
  field: string;
  pattern: RegExp;
  notMigrated: Map<string, number>;
  /** The one file besides accounts.ts that owns this field's writes. */
  owner?: string;
  /**
   * The archive migration that turns the shape older saves held this field in into the current one, before the
   * world is loaded (docs/plan/load-migration.md). It moves what the save holds and creates nothing.
   */
  migration?: string;
}

const CLAIM_FIELDS =
  "claims|ruralGrainPayable|titheGrainPayable|ruralHayPayable|ruralGoodsPayable|ruralSaltReceivable|saltPayables|tradePayables|grainTradePayables|craftPayables";

const RULES: Rule[] = [
  {
    field: "balance",
    pattern: /\.balance\s*(=(?!=)|\+=|-=|\*=|\/=)/,
    notMigrated: new Map()
  },
  {
    field: "treasury",
    pattern: /\.treasury\s*(=(?!=)|\+=|-=|\*=|\/=)/,
    notMigrated: new Map([
      ["src/extensions/economy/generators/startMoney.ts", 1],
      ["src/generators/technologyProgress/signals/buildStateSignals.ts", 1]
    ])
  },
  {
    field: "wealth",
    pattern: /\.wealth\s*(=(?!=)|\+=|-=|\*=|\/=)/,
    notMigrated: new Map([
      ["src/extensions/characters/backstoryProfile/commitment/commitmentWeights.ts", 3],
      ["src/extensions/characters/characterSimulationHooks.ts", 4]
    ])
  },
  {
    field: "householdWealth",
    pattern: /\.householdWealth\s*(=(?!=)|\+=|-=|\*=|\/=)/,
    notMigrated: new Map()
  },
  {
    field: "ruralHouseholdWealth",
    pattern: /\.ruralHouseholdWealth\s*(=(?!=)|\+=|-=|\*=|\/=)/,
    notMigrated: new Map()
  },
  {
    field: "householdPurse",
    pattern: /\.householdPurse\s*(=(?!=)|\+=|-=|\*=|\/=)/,
    notMigrated: new Map()
  },
  {
    field: "departmentBalances",
    pattern: /(\.departmentBalances!?(\.[A-Za-z]+|\[[^\]]+\])?|\bbalances(\.[A-Za-z]+|\[[^\]]+\]))\s*(=(?!=)|\+=|-=|\*=|\/=)/,
    notMigrated: new Map([["src/extensions/economy/generators/treasuryAllocation.ts", 2]])
  },
  {
    field: "tradeWorkingCapital",
    pattern: /\.tradeWorkingCapital\s*(=(?!=)|\+=|-=|\*=|\/=)/,
    notMigrated: new Map()
  },
  {
    field: "tradeEscrow",
    pattern: /\.tradeEscrow\s*(=(?!=)|\+=|-=|\*=|\/=)/,
    notMigrated: new Map()
  },
  {
    field: "lordPurses",
    pattern: /\bpurses\[[^\]]+\]\s*(=(?!=)|\+=|-=|\*=|\/=)/,
    notMigrated: new Map([["src/extensions/economy/generators/heating.ts", 1]])
  },
  {
    field: "claims",
    pattern: new RegExp(
      `(\\bdelete\\s+[^;]*\\.(${CLAIM_FIELDS})\\b|\\.(${CLAIM_FIELDS})\\b[\\w.!?\\[\\]]*?\\s*(=(?!=)|\\+=|-=|\\*=|\\/=|\\?\\?=))`
    ),
    notMigrated: new Map(),
    owner: "src/extensions/economy/generators/marketClaims.ts",
    migration: "src/extensions/economy/archiveMigrations.ts"
  },
  {
    field: "stock",
    pattern: /\.stock\s*(=(?!=)|\+=|-=|\*=|\/=|\?\?=)/,
    notMigrated: new Map([
      ["src/extensions/economy/generators/academyKnowledge.ts", 1],
      ["src/extensions/economy/generators/greatLibrary.ts", 1],
      ["src/extensions/economy/generators/guildKnowledge.ts", 2],
      ["src/extensions/economy/generators/technologyInstruct.ts", 1],
      ["src/extensions/economy/generators/textileCommissions.ts", 1]
    ]),
    owner: "src/extensions/economy/generators/stockMoves.ts"
  },
  {
    // A whole row put in place with stock in it (`goods[id] = { stock: x, … }`, or a literal over several lines) moves
    // stock without a `.stock` write; replaceStockRow posts it. A new row of 0 stock moves none.
    field: "stock row",
    pattern: /goods\[[^\]]+\]\s*(=(?!=)|\?\?=)\s*\{\s*(stock:(?!\s*0\s*[,}])|$)/,
    notMigrated: new Map(),
    owner: "src/extensions/economy/generators/stockMoves.ts"
  },
  {
    field: "granary",
    pattern: /(\.(foodStockAge[0-3]|storageOverflow|age[0-3]|overflow)|\[age\])\s*(=(?!=)|\+=|-=|\*=|\/=|\?\?=)/,
    notMigrated: new Map([
      ["src/extensions/economy/generators/armsTheft.ts", 2],
      ["src/extensions/economy/generators/faunaPopulation.ts", 2],
      ["src/extensions/economy/generators/foodCoLoad.ts", 5],
      ["src/extensions/economy/generators/foodLedgerConsumption.ts", 4],
      ["src/extensions/economy/generators/foodProduction.ts", 13],
      ["src/extensions/economy/generators/livestockLots.ts", 2],
      ["src/extensions/economy/generators/marketDissolution.ts", 1],
      ["src/extensions/economy/generators/millCapacity.ts", 2],
      ["src/extensions/economy/generators/slaughterTransactions.ts", 1],
      ["src/extensions/economy/generators/stapleCropInventory.ts", 30]
    ]),
    owner: "src/extensions/economy/generators/granaryMoves.ts (trackGranary)"
  }
];

function listSources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return listSources(file);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [file] : [];
  });
}

const sources = ROOTS.flatMap(listSources);
const problems: string[] = [];
let remaining = 0;
let remainingFiles = 0;
for (const rule of RULES) {
  const seen = new Set<string>();
  for (const file of sources) {
    const rel = file.split(path.sep).join("/");
    if (rel === ACCOUNTS || rel === rule.owner || rel === rule.migration) continue;
    const lines = fs.readFileSync(file, "utf8").split("\n");
    const hits = lines.flatMap((line, i) => (rule.pattern.test(line) ? [`${rel}:${i + 1}: ${line.trim()}`] : []));
    const allowed = rule.notMigrated.get(rel);
    if (allowed !== undefined) seen.add(rel);
    if (!hits.length && allowed === undefined) continue;
    if (allowed === undefined) {
      problems.push(`${rel}: direct .${rule.field} write; use ${rule.owner ?? "accounts.ts"}`, ...hits.map(h => `  ${h}`));
    } else if (hits.length > allowed) {
      problems.push(
        `${rel}: ${hits.length} direct .${rule.field} writes, ${allowed} allowed; use ${rule.owner ?? "accounts.ts"}`,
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
console.log(`lint:money-writes passed. ${remaining} direct money and stock writes left (${remainingFiles} file entries).`);
