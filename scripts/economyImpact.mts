#!/usr/bin/env tsx
/**
 * What a change to one good or setting reaches (docs/tools/economy-causal-map.md): what it is made of and goes into,
 * who takes the same inputs before it, which purses pay for it and in what order, what the sensitivity runs measured,
 * the page of what earlier calibrations found, the rows of the causal map that name it, and the earlier records about it. Read before calibrating a good, so that
 * the goods it moves are watched and the earlier calibrations are not undone unknowingly.
 *
 *   npm run economy:impact -- Nails                        # a good, by its name (English or Japanese)
 *   npm run economy:impact -- footwearPairsPerPerson       # a market setting, or any identifier in the records
 *   npm run economy:impact -- --purse ruralHousehold       # the month's steps that move a purse, in order
 *   npm run economy:impact -- Nails --region japanSengoku --records 20
 *
 * The recipes, the orders and the purses are read from the code's own tables, so they cannot go stale; the map's rows
 * and the records are searched in docs/.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { worldContext } from "../src/context/worldContext";
import { initEconomyContext, setGoods } from "../src/extensions/economy/economyContext";
import { getGoodDemandCalibration } from "../src/extensions/economy/generators/craftDemandCalibration";
import { getDefaultGoods } from "../src/extensions/economy/generators/goods/goodsCatalogRows";
import type { Good } from "../src/extensions/economy/generators/goodsGeneratorTypes";
import { getOccupationalRowForGood } from "../src/extensions/economy/generators/occupationalCalibration";
import { PRODUCTION_CYCLE_STEPS } from "../src/extensions/economy/generators/production/productionCycle";
import { buildProductionIndex } from "../src/extensions/economy/generators/production/productionIndex";
import type { SettlementEntry } from "../src/extensions/economy/generators/settlementSteps";
import { MONTHLY_SETTLEMENT_STEPS } from "../src/extensions/economy/monthlySettlement";
import type { ExtensionAPI } from "../src/extensions/hostTypes";
import ja from "../src/i18n/locales/ja.json";
import { MARKET_SETTING_DEFINITIONS } from "../src/simulation/marketSettingDefinitions";
import { ECONOMY_REGION_PROFILES, type EconomyRegionProfile } from "../src/types/economyRegion";

const ROOT = resolve(import.meta.dirname, "..");
const MAP_DOC = "docs/tools/economy-causal-map.md";
const KNOWLEDGE = "docs/economy-knowledge/goods";
const SENSITIVITY = "docs/analytics/economy-sensitivity-20261229/summary.json";

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    region: { type: "string", default: "europe1300" },
    purse: { type: "string" },
    records: { type: "string", default: "10" }
  }
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const region = options.region as EconomyRegionProfile;
if (!ECONOMY_REGION_PROFILES.includes(region)) fail(`--region is one of ${ECONOMY_REGION_PROFILES.join(", ")}`);
const recordLimit = Number(options.records);
if (!Number.isInteger(recordLimit) || recordLimit < 1) fail("--records must be a whole number of 1 or more");

const read = (path: string) => readFileSync(resolve(ROOT, path), "utf8");
const heading = (text: string) => console.log(`\n## ${text}`);
const japaneseNames = ja.economy.goods.names as Record<string, string>;

type Step = { path: string; moves: readonly string[] };
type Entries = readonly SettlementEntry<never>[];

/** The month's steps in the order they run, with Production.produce's own list in its place. */
function listSteps(entries: Entries, prefix = ""): Step[] {
  return entries.flatMap(entry => {
    if ("steps" in entry) return listSteps(entry.steps, `${prefix}${entry.id}/`);
    if (entry.id === "Production.produce") return listSteps(PRODUCTION_CYCLE_STEPS as unknown as Entries, "produce/");
    return [{ path: `${prefix}${entry.id}`, moves: entry.moves ?? [] }];
  });
}

function printPurse(purse: string): void {
  const steps = listSteps(MONTHLY_SETTLEMENT_STEPS as unknown as Entries);
  const known = new Set(steps.flatMap(step => step.moves));
  if (!known.has(purse)) fail(`Unknown purse ${purse}: one of ${[...known].sort().join(", ")}`);
  heading(`Steps of a month that may move ${purse}, in order (step number of ${steps.length})`);
  steps.forEach((step, index) => {
    if (step.moves.includes(purse)) console.log(`${String(index + 1).padStart(3)}  ${step.path}`);
  });
}

const escapeForRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The other names of a good in the records, from the map's table of them. */
function aliasesOf(name: string): string[] {
  const row = read(MAP_DOC)
    .split("\n")
    .find(line => line.startsWith(`| \`${name}\` | `));
  return row?.split("|")[2].trim().split("\u3001") ?? [];
}

/** Matches a good by its name in backticks, or by its other names; an identifier by itself. */
function termPattern(term: string, otherNames: readonly string[] = []): RegExp {
  const parts = [`\`${escapeForRegExp(term)}(?:\\(\\))?\``, ...otherNames.map(escapeForRegExp)];
  if (/[a-z][A-Z]|_|-/.test(term)) parts.push(`\\b${escapeForRegExp(term)}\\b`);
  return new RegExp(parts.join("|"), "g");
}

const clip = (text: string, length: number) => (text.length > length ? `${text.slice(0, length)}…` : text);

function printMapRows(pattern: RegExp): void {
  heading(`Rows of the causal map (${MAP_DOC})`);
  const rows = read(MAP_DOC)
    .split("\n")
    .filter(line => /^\| [A-Z]\d+ /.test(line) && line.match(pattern));
  console.log(rows.length ? rows.join("\n") : "none");
}

/** The page that gathers what earlier calibrations of a good found, by the line of it that lists its goods. */
function printKnowledge(name: string): void {
  const pages = readdirSync(resolve(ROOT, KNOWLEDGE)).filter(page =>
    read(`${KNOWLEDGE}/${page}`)
      .split("\n", 5)
      .some(line => !line.startsWith("#") && line.includes(`\`${name}\``))
  );
  heading("Knowledge page: read it first (docs/economy-knowledge/README.md)");
  console.log(pages.map(page => `- ${KNOWLEDGE}/${page}`).join("\n") || "none yet");
}

/** The first line of a record's conclusions, or its first paragraph. */
function conclusionOf(text: string): string {
  const lines = text.split("\n");
  const at = lines.findIndex(line => /^## .*(結論|まとめ|読み取り)/.test(line));
  const from = lines.slice(at < 0 ? 1 : at + 1);
  return clip(from.find(line => line.trim() && !/^[#|]/.test(line))?.trim() ?? "", 220);
}

function printRecords(pattern: RegExp): void {
  heading("Settled questions that name it (docs/plan/settled-questions.md)");
  const settled = read("docs/plan/settled-questions.md")
    .split("\n")
    .filter(line => line.startsWith("|") && line.match(pattern));
  for (const line of settled) {
    const cells = line.split(" | ");
    console.log(`- ${clip(cells[0].replace(/^\| /, ""), 120)}\n    → ${clip(cells[1] ?? "", 260)}`);
  }
  if (!settled.length) console.log("none");

  const records = ["docs/analytics", "docs/plan"]
    .flatMap(folder =>
      readdirSync(resolve(ROOT, folder))
        .filter(name => name.endsWith(".md") && name !== "CHANGELOG.md" && name !== "settled-questions.md")
        .map(name => {
          const path = `${folder}/${name}`;
          const text = read(path);
          return { path, text, count: text.match(pattern)?.length ?? 0, date: name.match(/(20\d{6})/)?.[1] ?? "" };
        })
    )
    // A name in passing is no record of its calibration.
    .filter(record => record.count >= 3);
  const measured = records
    .filter(record => record.date)
    .sort((a, b) => b.date.localeCompare(a.date) || b.count - a.count);
  const designs = records.filter(record => !record.date).sort((a, b) => b.count - a.count);
  heading(`Measurements that name it 3 times or more, newest first (${Math.min(recordLimit, measured.length)} of ${measured.length})`);
  for (const record of measured.slice(0, recordLimit))
    console.log(`- ${record.path} (${record.count})\n    ${conclusionOf(record.text)}`);
  heading(`Designs that name it most (${Math.min(recordLimit, designs.length)} of ${designs.length})`);
  for (const record of designs.slice(0, recordLimit)) console.log(`- ${record.path} (${record.count})`);
}

interface SensitivitySummary {
  /** The levers and what each moved, in words. */
  levers: Record<string, string>;
  /** By good, then lever: its change against the base run, per cent, where beyond chance. */
  goods: Record<string, Record<string, Partial<Record<"price" | "made" | "used" | "stock", number>>>>;
}

function printSensitivity(name: string): void {
  // Measured on a European map only.
  if (region !== "europe1300" || !existsSync(resolve(ROOT, SENSITIVITY))) return;
  const summary = JSON.parse(read(SENSITIVITY)) as SensitivitySummary;
  heading(`Measured: levers that moved it beyond chance, one map, second year, per cent (${SENSITIVITY})`);
  const rows = Object.entries(summary.goods[name] ?? {});
  if (!rows.length) console.log("none");
  for (const [lever, change] of rows) {
    const parts = Object.entries(change).map(([key, value]) => `${key} ${value > 0 ? "+" : ""}${value}`);
    console.log(`- ${summary.levers[lever] ?? lever} → ${parts.join(", ")}`);
  }
}

function loadGoods(): Good[] {
  initEconomyContext({ worldContext } as unknown as ExtensionAPI);
  worldContext.options = {
    historicalPeriod: "highMedieval",
    economyRegionProfile: region
  } as typeof worldContext.options;
  const goods = structuredClone(getDefaultGoods(region)) as Good[];
  setGoods(goods);
  return goods;
}

function printGood(good: Good, goods: readonly Good[]): void {
  const byId = new Map(goods.map(row => [row.i, row]));
  const nameOf = (id: string) => byId.get(Number(id))?.name ?? id;
  const inputsOf = (row: Good) => [...new Set((row.recipes ?? []).flatMap(recipe => Object.keys(recipe).map(nameOf)))];
  const usersOf = (name: string) => goods.filter(row => inputsOf(row).includes(name)).map(row => row.name);
  const row = getGoodDemandCalibration(good.name);
  const craft = getOccupationalRowForGood(good.name);

  console.log(`# ${good.name} (${japaneseNames[good.name]}), value ${good.value}, ${region}`);
  console.log(`tags: ${good.tags.join(", ")}; covers: ${JSON.stringify(good.demandCoverage ?? {})}`);
  if (row)
    console.log(
      `calibrated floor: ${row.annualLotsPerPerson ?? "-"} lots a person a year, from ${row.provenances.join(", ")}${row.householdPurchase ? "; the towns buy the floor first (householdPurchase)" : ""}`
    );
  else console.log("no calibrated floor (craftDemandCalibration.ts)");

  printKnowledge(good.name);

  heading("Made of (share of the good's value in brackets)");
  for (const recipe of good.recipes ?? []) {
    const parts = Object.entries(recipe).map(([id, units]) => {
      const share = (units * (byId.get(Number(id))?.value ?? 0)) / (good.value || 1);
      return `${nameOf(id)} ${Number(units.toPrecision(3))} (${Math.round(share * 100)}%)`;
    });
    console.log(`- ${parts.join(" + ")}`);
  }
  if (!good.recipes?.length) console.log("no recipe: harvested, mined, smelted or a by-product; see the map's rows");

  heading("Goes into, step by step");
  const seen = new Set([good.name]);
  let layer = [good.name];
  for (let depth = 1; layer.length && depth <= 3; depth++) {
    layer = [...new Set(layer.flatMap(usersOf))].filter(name => !seen.has(name));
    for (const name of layer) seen.add(name);
    if (layer.length) console.log(`${depth}: ${layer.join(", ")}`);
  }
  if (seen.size === 1) console.log("no recipe");

  // The order runWorkerLoop() works in: the priority goods by gain, then the local stage in catalogue order with
  // Charcoal first and Glass and Brick last, for one town after another from the smallest.
  const index = buildProductionIndex(goods.filter(candidate => !candidate.tags.includes("stapleFood")));
  const priority = new Set(index.priorityGoods.map(candidate => candidate.name));
  const last = ["Glass", "Brick"];
  const localOrder = [
    "Charcoal",
    ...index.productiveGoods
      .map(candidate => candidate.name)
      .filter(name => getOccupationalRowForGood(name) && !last.includes(name)),
    ...last
  ];
  const turnOf = (name: string) => {
    const at = localOrder.indexOf(name);
    const turns = [priority.has(name) ? "priority" : "", at >= 0 ? `local ${at + 1}` : ""].filter(Boolean);
    return { label: turns.join(", ") || "by gain only", rank: (priority.has(name) ? 0 : 1000) + (at >= 0 ? at : 500) };
  };
  heading("Takers of the same inputs, in the towns' working order (the earlier takes the stock first)");
  console.log(`${good.name} itself: ${turnOf(good.name).label}`);
  for (const input of inputsOf(good)) {
    const others = usersOf(input)
      .filter(name => name !== good.name)
      .sort((a, b) => turnOf(a).rank - turnOf(b).rank);
    console.log(`- ${input}: ${others.map(name => `${name} (${turnOf(name).label})`).join(", ") || "no other"}`);
  }

  heading("Same craft and same household need");
  console.log(`craft ${craft?.pool ?? "none"}: ${craft?.goodNames.filter(name => name !== good.name).join(", ") || "-"}`);
  for (const category of Object.keys(good.demandCoverage ?? {})) {
    const others = goods.filter(
      other => other !== good && (other.demandCoverage as Record<string, number> | undefined)?.[category]
    );
    console.log(`${category}: ${others.map(other => other.name).join(", ")}`);
  }

  printSensitivity(good.name);
  const names = [good.name, ...inputsOf(good)];
  printMapRows(new RegExp(names.map(name => `\`${escapeForRegExp(name)}\``).join("|"), "g"));
  printRecords(termPattern(good.name, [japaneseNames[good.name], ...aliasesOf(good.name)]));
}

/** The source files that read a setting or name an identifier, tests left out. */
function printReaders(term: string): void {
  heading("Source files that name it");
  const word = new RegExp(`\\b${escapeForRegExp(term)}\\b`);
  const files = readdirSync(resolve(ROOT, "src"), { recursive: true, encoding: "utf8" })
    .filter(name => /\.tsx?$/.test(name) && !name.includes(".test.") && !name.startsWith("city-generator"))
    .filter(name => word.test(read(`src/${name}`)));
  console.log(files.map(name => `- src/${name}`).join("\n") || "none");
}

const query = positionals.join(" ").trim();
if (!query && !options.purse) fail("Name a good, a setting or an identifier, or give --purse");
if (options.purse) printPurse(options.purse);
if (query) {
  const goods = loadGoods();
  const englishName = Object.keys(japaneseNames).find(name => japaneseNames[name] === query) ?? query;
  const good = goods.find(row => row.name.toLowerCase() === englishName.toLowerCase());
  if (good) printGood(good, goods);
  else {
    const definition = (MARKET_SETTING_DEFINITIONS as Record<string, { default: unknown }>)[query];
    console.log(`# ${query}${definition ? `, market setting, default ${definition.default}` : ""}`);
    printReaders(query);
    printMapRows(new RegExp(`\\b${escapeForRegExp(query)}\\b`, "g"));
    printRecords(termPattern(query));
  }
}
process.exit(0);
