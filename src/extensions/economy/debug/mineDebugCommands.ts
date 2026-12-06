/**
 * Economy's mineral and mine debug commands (docs/plan/simulation-debug-commands.md §5.3, §5.4):
 * deposits anywhere, mines on any deposit, and mine crews pinned against the annual reconcile.
 * Registered under Economy's extension id, so they exist only while Economy is enabled.
 */

import {
  getMineOperations,
  getMineralDeposits,
  getMineralDistricts,
  getMineralGeologicalProvinces,
  getWorldContext,
  setMineOperations,
  setMineralDeposits,
  setMineralDistricts
} from "@/extensions/economy/economyContext";
import { MineOperations } from "@/extensions/economy/generators/mineOperations";
import {
  getDebugDepositDefaults,
  getGroundwaterPressureForCell,
  isMineralCommodity,
  isMineralDistrictType
} from "@/extensions/economy/generators/mineralResources";
import type {
  MineDebugPin,
  MineOperation,
  MineralDeposit
} from "@/extensions/economy/generators/mineralResourcesTypes";
import { SmelterOperations } from "@/extensions/economy/generators/smelterOperations";
import type { ExtensionCommandDefinition } from "@/runtime/worldRuntime";
import { registerDebugFindCondition, registerDebugFinder } from "@/simulation/debug/debugFind";
import { defineDebugCommand, registerDebugUnpinHandler } from "@/simulation/debug/debugState";

const ECONOMY = "economy";
const DEPTHS: readonly MineralDeposit["depth"][] = ["surface", "shallow", "deep"];
/** Height at and above which a cell is land (FMG convention). */
const LAND_HEIGHT = 20;
const DEFAULT_RICHNESS = 3;

type Payload = Record<string, unknown>;

function payloadOf(value: unknown, command: string): Payload {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`${command} needs an object payload`);
  return value as Payload;
}

function optionalNumber(input: Payload, key: string, min: number, max = Number.POSITIVE_INFINITY): number | undefined {
  const value = input[key];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
    throw new Error(`${key} must be a number ${min}..${max === Number.POSITIVE_INFINITY ? "" : max}`);
  return value;
}

function optionalBoolean(input: Payload, key: string): boolean | undefined {
  const value = input[key];
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new Error(`${key} must be true or false`);
  return value;
}

function optionalDepth(input: Payload): MineralDeposit["depth"] | undefined {
  if (input.depth === undefined) return undefined;
  if (!DEPTHS.includes(input.depth as MineralDeposit["depth"])) throw new Error(`depth must be ${DEPTHS.join(", ")}`);
  return input.depth as MineralDeposit["depth"];
}

/** Same rule as generation: richness 5 is deep, 3–4 shallow, below that surface. */
const depthForRichness = (richness: number): MineralDeposit["depth"] =>
  richness >= 5 ? "deep" : richness >= 3 ? "shallow" : "surface";

function depositById(value: unknown): MineralDeposit {
  const deposit = Number.isInteger(value) ? getMineralDeposits().find(candidate => candidate.i === value) : undefined;
  if (!deposit) throw new Error(`No mineral deposit ${String(value)}`);
  return deposit;
}

function mineById(value: unknown): MineOperation {
  const mine = Number.isInteger(value) ? getMineOperations().find(candidate => candidate.i === value) : undefined;
  if (!mine) throw new Error(`No mine ${String(value)}`);
  return mine;
}

function checkedCell(value: unknown): number {
  const { cells } = getWorldContext().pack;
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) >= cells.i.length)
    throw new Error(`No cell ${String(value)}`);
  if (cells.h[value as number] < LAND_HEIGHT) throw new Error(`Cell ${String(value)} is water`);
  return value as number;
}

const nextId = (records: readonly { i: number }[]) => records.reduce((max, record) => Math.max(max, record.i), 0) + 1;

/** Smelters follow the active ore mines (the same rebuild `economy.mines.prospect` runs). */
const rebuildSmelters = () => SmelterOperations.generate();

/** `debug.mineral.addDeposit` */
function addDeposit(value: unknown) {
  const input = payloadOf(value, "debug.mineral.addDeposit");
  const cell = checkedCell(input.cell);
  if (!isMineralCommodity(input.commodity)) throw new Error(`Unknown mineral commodity ${String(input.commodity)}`);
  if (input.type !== undefined && !isMineralDistrictType(input.type))
    throw new Error(`Unknown mineral district type ${String(input.type)}`);
  const richness = optionalNumber(input, "richness", 1, 5) ?? DEFAULT_RICHNESS;
  const defaults = getDebugDepositDefaults(input.commodity, richness);
  const [primary] = defaults.yields;
  primary.reserveTons = optionalNumber(input, "reserveTons", 0) ?? primary.reserveTons;
  primary.annualCapacityTons = optionalNumber(input, "annualCapacityTons", 0) ?? primary.annualCapacityTons;
  const type = (input.type as MineralDeposit["type"] | undefined) ?? defaults.type;

  const deposits = getMineralDeposits();
  const districts = getMineralDistricts();
  const depositId = nextId(deposits);
  let district = districts.find(candidate => candidate.cell === cell);
  if (district) {
    district.depositIds.push(depositId);
  } else {
    const provinceId = getMineralGeologicalProvinces().find(province => province.cells.includes(cell))?.i ?? 0;
    district = { i: nextId(districts), type, provinceId, cell, depositIds: [depositId], richness };
    districts.push(district);
  }
  const deposit: MineralDeposit = {
    i: depositId,
    districtId: district.i,
    cell,
    type,
    primaryCommodity: input.commodity,
    commodities: defaults.commodities,
    yields: defaults.yields,
    richness,
    depth: optionalDepth(input) ?? depthForRichness(richness),
    groundwaterPressure: getGroundwaterPressureForCell(cell),
    accessibility: optionalNumber(input, "accessibility", 0, 1) ?? 1,
    discovered: optionalBoolean(input, "discovered") ?? false,
    exhausted: false
  };
  deposits.push(deposit);
  setMineralDistricts(districts);
  setMineralDeposits(deposits);
  return { changed: true, result: { id: depositId, districtId: district.i, cell, commodities: deposit.commodities } };
}

/** `debug.mineral.updateDeposit`: `reserveTons` / `annualCapacityTons` apply to `commodity` (default the primary). */
function updateDeposit(value: unknown) {
  const input = payloadOf(value, "debug.mineral.updateDeposit");
  const deposit = depositById(input.depositId);
  const known = new Set([
    "depositId",
    "commodity",
    "richness",
    "depth",
    "accessibility",
    "groundwaterPressure",
    "reserveTons",
    "annualCapacityTons",
    "discovered",
    "exhausted"
  ]);
  for (const key of Object.keys(input))
    if (!known.has(key)) throw new Error(`debug.mineral.updateDeposit has no ${key}`);
  const before = JSON.stringify(deposit);

  const commodity = input.commodity ?? deposit.primaryCommodity;
  const yieldInfo = deposit.yields.find(candidate => candidate.commodity === commodity);
  if (!yieldInfo) throw new Error(`Deposit ${deposit.i} yields no ${String(commodity)}`);
  const richness = optionalNumber(input, "richness", 1, 5);
  const depth = optionalDepth(input);
  const accessibility = optionalNumber(input, "accessibility", 0, 1);
  const groundwaterPressure = optionalNumber(input, "groundwaterPressure", 0, 1);
  const reserveTons = optionalNumber(input, "reserveTons", 0);
  const annualCapacityTons = optionalNumber(input, "annualCapacityTons", 0);
  const discovered = optionalBoolean(input, "discovered");
  const exhausted = optionalBoolean(input, "exhausted");

  if (richness !== undefined) deposit.richness = richness;
  if (depth !== undefined) deposit.depth = depth;
  if (accessibility !== undefined) deposit.accessibility = accessibility;
  if (groundwaterPressure !== undefined) deposit.groundwaterPressure = groundwaterPressure;
  if (reserveTons !== undefined) yieldInfo.reserveTons = reserveTons;
  if (annualCapacityTons !== undefined) yieldInfo.annualCapacityTons = annualCapacityTons;
  if (discovered !== undefined) deposit.discovered = discovered;
  if (exhausted !== undefined) deposit.exhausted = exhausted;
  return { changed: JSON.stringify(deposit) !== before, result: { id: deposit.i } };
}

/** `debug.mineral.discover` */
function discover(value: unknown) {
  const deposit = depositById(payloadOf(value, "debug.mineral.discover").depositId);
  const changed = !deposit.discovered;
  deposit.discovered = true;
  return { changed, result: { id: deposit.i } };
}

/**
 * `debug.mineral.removeDeposit`. The deposit (and a district left empty) goes; its mines stay as
 * stopped records, because mine ids are positional (`operations.length + 1` in
 * mineOperations.ts) and steam installations and research records keep mine ids.
 */
function removeDeposit(value: unknown) {
  const deposit = depositById(payloadOf(value, "debug.mineral.removeDeposit").depositId);
  setMineralDeposits(getMineralDeposits().filter(candidate => candidate !== deposit));
  const districts = getMineralDistricts();
  for (const district of districts) district.depositIds = district.depositIds.filter(id => id !== deposit.i);
  setMineralDistricts(districts.filter(district => district.depositIds.length > 0));
  const stopped: number[] = [];
  for (const mine of getMineOperations()) {
    if (mine.depositId !== deposit.i) continue;
    mine.active = false;
    stopped.push(mine.i);
  }
  rebuildSmelters();
  return { changed: true, result: { id: deposit.i, stoppedMines: stopped } };
}

/** `debug.mines.open`: a deposit's stopped mine is started again instead of opening a second one. */
function openMine(value: unknown) {
  const input = payloadOf(value, "debug.mines.open");
  const deposit = depositById(input.depositId);
  const burgId = input.burgId;
  const marketId = input.marketId;
  if (burgId !== undefined) {
    const burg = Number.isInteger(burgId) ? getWorldContext().pack.burgs[burgId as number] : undefined;
    if (!burg?.i || burg.removed) throw new Error(`No live burg ${String(burgId)}`);
  }
  if (marketId !== undefined && !Number.isInteger(marketId)) throw new Error("marketId must be a market id");
  const existing = getMineOperations().find(mine => mine.depositId === deposit.i);
  if (existing) {
    if (burgId !== undefined || marketId !== undefined)
      throw new Error(`Deposit ${deposit.i} already has mine ${existing.i}; it cannot be moved`);
    const changed = !existing.active;
    existing.active = true;
    if (changed) rebuildSmelters();
    return { changed, result: { id: existing.i, reopened: changed } };
  }
  const mine = MineOperations.openForDebug(deposit, {
    burgId: burgId as number | undefined,
    marketId: marketId as number | undefined
  });
  rebuildSmelters();
  return { changed: true, result: { id: mine.i, burgId: mine.burgId, marketId: mine.marketId } };
}

/** `debug.mines.close` */
function closeMine(value: unknown) {
  const mine = mineById(payloadOf(value, "debug.mines.close").mineId);
  const changed = mine.active;
  mine.active = false;
  if (changed) rebuildSmelters();
  return { changed, result: { id: mine.i } };
}

function setPin(mine: MineOperation, pin: MineDebugPin): void {
  const next = { ...mine.debugPin, ...pin };
  for (const key of Object.keys(next) as (keyof MineDebugPin)[]) if (!next[key]) delete next[key];
  if (Object.keys(next).length) mine.debugPin = next;
  else delete mine.debugPin;
}

/**
 * `debug.mines.update`. `pin: true` keeps `workers` (given or current) through the annual
 * reconcile and re-anchoring; `ignoreMarketPrice` needs the pin (§5.4). `pin: false` drops both.
 */
function updateMine(value: unknown) {
  const input = payloadOf(value, "debug.mines.update");
  const mine = mineById(input.mineId);
  const workers = optionalNumber(input, "workers", 0);
  const drainage = optionalNumber(input, "drainage", 0, 1);
  const technology = optionalNumber(input, "technology", 0);
  const fuelAccess = optionalNumber(input, "fuelAccess", 0, 1);
  const ignoreMarketPrice = optionalBoolean(input, "ignoreMarketPrice");
  const pin = optionalBoolean(input, "pin");
  if (ignoreMarketPrice !== undefined && pin !== true) throw new Error("ignoreMarketPrice needs pin: true");
  const before = JSON.stringify(mine);
  if (workers !== undefined) mine.workers = workers;
  if (drainage !== undefined) mine.drainage = drainage;
  if (technology !== undefined) mine.technology = technology;
  if (fuelAccess !== undefined) mine.fuelAccess = fuelAccess;
  if (pin === true)
    setPin(mine, { workers: true, ignoreMarketPrice: ignoreMarketPrice ?? mine.debugPin?.ignoreMarketPrice });
  if (pin === false) setPin(mine, { workers: false, ignoreMarketPrice: false });
  setMineOperations(getMineOperations());
  return { changed: JSON.stringify(mine) !== before, result: { id: mine.i, debugPin: mine.debugPin ?? null } };
}

function unpinMine(keys: (keyof MineDebugPin)[]) {
  return (id: unknown): boolean => {
    const mine = Number.isInteger(id) ? getMineOperations().find(candidate => candidate.i === id) : undefined;
    if (!mine?.debugPin || !keys.some(key => mine.debugPin?.[key])) return false;
    setPin(mine, Object.fromEntries(keys.map(key => [key, false])));
    return true;
  };
}

const command = (name: string, execute: ExtensionCommandDefinition["execute"]) =>
  defineDebugCommand({ extensionId: ECONOMY, name, topics: ["extension.economy", "simulation.clock"], execute });

const MINE_DEBUG_COMMANDS: readonly ExtensionCommandDefinition[] = [
  command("debug.mineral.addDeposit", addDeposit),
  command("debug.mineral.updateDeposit", updateDeposit),
  command("debug.mineral.discover", discover),
  command("debug.mineral.removeDeposit", removeDeposit),
  command("debug.mines.open", openMine),
  command("debug.mines.close", closeMine),
  command("debug.mines.update", updateMine)
];

const bool = (value: unknown, key: string): boolean => {
  if (typeof value !== "boolean") throw new Error(`debug.find: ${key} must be true or false`);
  return value;
};

function stateOfCell(cell: number): number {
  return getWorldContext().pack.cells.state?.[cell] ?? 0;
}

function filterBy<T>(
  records: readonly T[],
  where: Record<string, unknown>,
  tests: Record<string, (record: T, value: unknown) => boolean>
): T[] {
  return records.filter(record => Object.entries(where).every(([key, value]) => tests[key](record, value)));
}

/** `debug.find` kinds `deposit` and `mine`, and `hasDeposit` on the host's `cell` (§6.2). */
function registerMineFinders(): (() => void)[] {
  const mineByDeposit = () => new Map(getMineOperations().map(mine => [mine.depositId, mine]));
  const depositTests: Record<string, (deposit: MineralDeposit, value: unknown) => boolean> = {
    commodity: (deposit, value) => deposit.commodities.includes(value as MineralDeposit["primaryCommodity"]),
    primary: (deposit, value) => deposit.primaryCommodity === value,
    state: (deposit, value) => stateOfCell(deposit.cell) === value,
    discovered: (deposit, value) => deposit.discovered === bool(value, "discovered"),
    exhausted: (deposit, value) => deposit.exhausted === bool(value, "exhausted"),
    hasMine: () => true,
    minAccessibility: (deposit, value) => deposit.accessibility >= (value as number),
    notIn: (deposit, value) => !(value as number[]).includes(deposit.i)
  };
  const mineTests: Record<string, (mine: MineOperation, value: unknown) => boolean> = {
    commodity: () => true,
    state: () => true,
    active: (mine, value) => mine.active === bool(value, "active"),
    market: (mine, value) => mine.marketId === value,
    burg: (mine, value) => mine.burgId === value,
    notIn: (mine, value) => !(value as number[]).includes(mine.i)
  };
  return [
    registerDebugFinder("deposit", {
      keys: Object.keys(depositTests),
      orders: ["id", "richness"],
      find(where, order) {
        const mines = mineByDeposit();
        const deposits = filterBy(getMineralDeposits(), where, depositTests).filter(
          deposit => where.hasMine === undefined || mines.has(deposit.i) === bool(where.hasMine, "hasMine")
        );
        deposits.sort(order === "richness" ? (a, b) => b.richness - a.richness || a.i - b.i : (a, b) => a.i - b.i);
        return deposits.map(deposit => deposit.i);
      }
    }),
    registerDebugFinder("mine", {
      keys: Object.keys(mineTests),
      orders: ["id"],
      find(where) {
        const deposits = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
        return filterBy(getMineOperations(), where, mineTests)
          .filter(mine => {
            const deposit = deposits.get(mine.depositId);
            if (where.commodity !== undefined && !deposit?.commodities.includes(where.commodity as never)) return false;
            return where.state === undefined || (deposit !== undefined && stateOfCell(deposit.cell) === where.state);
          })
          .sort((a, b) => a.i - b.i)
          .map(mine => mine.i);
      }
    }),
    registerDebugFindCondition("cell", "hasDeposit", (cell, value) => {
      const wanted = bool(value, "hasDeposit");
      return getMineralDeposits().some(deposit => deposit.cell === cell) === wanted;
    })
  ];
}

/** Registers the commands, unpin handlers and finders; returns the function that removes them. */
export function registerMineDebugCommands(register: (command: ExtensionCommandDefinition) => () => void): () => void {
  const unregister = [
    ...MINE_DEBUG_COMMANDS.map(definition => register(definition)),
    registerDebugUnpinHandler("debug.mines.update", unpinMine(["workers", "ignoreMarketPrice"])),
    registerDebugUnpinHandler("debug.mines.open", unpinMine(["anchor"])),
    ...registerMineFinders()
  ];
  return () => {
    for (const remove of unregister.splice(0).reverse()) remove();
  };
}
