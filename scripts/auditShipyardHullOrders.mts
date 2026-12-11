/**
 * Shipyard material procurement audit (docs/plan/shipyard-hull-material-orders.md §6, H0 onwards).
 * Advances a world one day at a time and counts, per month: the State yards' demand notices,
 * shipbuilding procurement attempts and their outcomes (dispatched, blocked by reason, caravan
 * spawn failures), the units ordered and delivered, and the yards' progress (finished hulls, days
 * waiting for materials, hull-class changes in mid-build). It only wraps functions to count calls;
 * the simulation runs unchanged.
 * Usage: tsx scripts/auditShipyardHullOrders.mts <archive.fmg> <output.json> [days=730] [--at <day>:<scenario.json>]...
 * --at runs a debug scenario (docs/plan/simulation-debug-commands.md §6, commands only) once <day>
 * days have been advanced (0 = right after loading); repeatable.
 * FMG_SETTINGS='{"forestTarKilns":"off"}' sets market settings right after loading; FMG_CONFLICT_AUTONOMY=peace
 * overrides the saved conflict policy (scripts/lib/conflictAutonomyFromEnv.mts).
 */
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { getWorldContext } from "../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets, getStrategicProcurementOrders } from "../src/extensions/economy/context/trade";
import { Caravans } from "../src/extensions/economy/generators/caravans";
import { StrategicProcurement } from "../src/extensions/economy/generators/strategicProcurement";
import type { ProcurementOrder } from "../src/extensions/economy/generators/strategicProcurementTypes";
import { getShipbuildingRuntimeState } from "../src/extensions/shipbuilding/shipbuildingContext";
import { getShipyardCandidates } from "../src/extensions/shipbuilding/simulation";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../src/simulation/adapters/node";
import { setMarketSettings } from "../src/simulation/marketSettings";
import { simEvents } from "../src/simulation/events";
import { SHIPBUILDING_MATERIAL_IDS } from "../src/types/shipbuildingMaterials";
import { applyConflictAutonomyFromEnv } from "./lib/conflictAutonomyFromEnv.mts";

const argv = process.argv.slice(2);
const scenarios = new Map<number, string>();
for (let index = argv.indexOf("--at"); index >= 0; index = argv.indexOf("--at")) {
  const [day, file] = (argv[index + 1] ?? "").split(/:(.*)/s);
  if (!file || !Number.isSafeInteger(Number(day))) throw new Error("--at needs <day>:<scenario.json>");
  scenarios.set(Number(day), file);
  argv.splice(index, 2);
}
const [input, output, length = "730"] = argv;
const days = Number(length);
if (!input || !output || !Number.isSafeInteger(days) || days < 1)
  throw new Error("Usage: auditShipyardHullOrders.mts <archive.fmg> <output.json> [days=730] [--at <day>:<scenario.json>]");
const runScenario = async (day: number) => {
  const file = scenarios.get(day);
  if (!file) return;
  const scenario = await host.runDebugScenario(JSON.parse(readFileSync(file, "utf8")));
  if (!scenario.ok) throw new Error(`scenario ${file} failed: ${JSON.stringify(scenario.results.filter(r => !r.ok))}`);
  log(`day ${day}: ran ${file}`);
};

const MATERIALS: readonly string[] = SHIPBUILDING_MATERIAL_IDS;
const log = (message: string) => console.error(`[shipyard-audit] ${message}`);
const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;
const add = (record: Record<string, number>, key: string, value = 1) => {
  record[key] = round((record[key] ?? 0) + value, 4);
};

interface MonthRow {
  month: string;
  /** Demand notices before H2 (daily, per State yard); monthly hull material outlooks from H2. */
  demandNotices: number;
  /** procureToReserve calls before H2 (one per notice and material); 0 from H2. */
  reserveChecks: number;
  /** procureUnits calls for shipbuilding: the reserve fell short and candidates were searched. */
  attempts: number;
  attemptedUnits: number;
  attemptUnitsMin: number | null;
  attemptUnitsMax: number | null;
  spawnAttempts: Record<string, number>;
  dispatchedOrders: number;
  dispatchedUnits: Record<string, number>;
  blockedRecords: Record<string, number>;
  deliveredOrders: number;
  deliveredUnits: Record<string, number>;
  lostOrders: number;
  demandHandlerMs: number;
  materialRequests: Record<string, number>;
  /** Yard-days ending with an unmet material request, by owner. */
  waitDays: Record<string, number>;
  missingMaterialDays: Record<string, number>;
  hullsCompleted: Record<string, number>;
  midBuildClassChanges: number;
}

const months: MonthRow[] = [];
let row: MonthRow;
const newMonth = (month: string): MonthRow => ({
  month,
  demandNotices: 0,
  reserveChecks: 0,
  attempts: 0,
  attemptedUnits: 0,
  attemptUnitsMin: null,
  attemptUnitsMax: null,
  spawnAttempts: {},
  dispatchedOrders: 0,
  dispatchedUnits: {},
  blockedRecords: {},
  deliveredOrders: 0,
  deliveredUnits: {},
  lostOrders: 0,
  demandHandlerMs: 0,
  materialRequests: {},
  waitDays: {},
  missingMaterialDays: {},
  hullsCompleted: {},
  midBuildClassChanges: 0
});

const goodName = (goodId: number) => getGoods().find(good => good.i === goodId)?.name ?? String(goodId);
const isShipbuilding = (order: ProcurementOrder) => (order.purpose ?? "shipbuilding") === "shipbuilding";

// --- wrappers (counting only) -------------------------------------------------------------------
type AnyFn = (...args: any[]) => any;
const sp = StrategicProcurement as unknown as Record<string, AnyFn>;
// Methods missing from the code being measured (renamed in a later phase) are skipped.
const wrap = (target: Record<string, AnyFn>, name: string, around: (original: AnyFn, args: any[]) => any) => {
  if (typeof target[name] !== "function") return;
  const original = target[name].bind(target);
  target[name] = (...args: any[]) => around(original, args);
};

const countDemand = (original: AnyFn, args: any[]) => {
  row.demandNotices++;
  const started = performance.now();
  try {
    return original(...args);
  } finally {
    row.demandHandlerMs += performance.now() - started;
  }
};
wrap(sp, "handleShipbuildingDemand", countDemand);
wrap(sp, "handleShipbuildingHullOutlook", countDemand);
wrap(sp, "procureToReserve", (original, args) => {
  row.reserveChecks++;
  return original(...args);
});
wrap(sp, "procureUnits", (original, args) => {
  const { requestedUnits, purpose, good } = args[0];
  if (purpose !== "shipbuilding") return original(...args);
  row.attempts++;
  row.attemptedUnits = round(row.attemptedUnits + requestedUnits, 4);
  row.attemptUnitsMin = row.attemptUnitsMin === null ? requestedUnits : Math.min(row.attemptUnitsMin, requestedUnits);
  row.attemptUnitsMax = row.attemptUnitsMax === null ? requestedUnits : Math.max(row.attemptUnitsMax, requestedUnits);
  const before = new Set(getStrategicProcurementOrders().map(order => order.id));
  const result = original(...args);
  for (const order of getStrategicProcurementOrders()) {
    if (before.has(order.id) || order.status !== "inTransit") continue;
    row.dispatchedOrders++;
    add(row.dispatchedUnits, good.name, order.requestedUnits);
  }
  return result;
});
wrap(sp, "createBlockedOrder", (original, args) => {
  const { purpose, reason } = args[0];
  if (purpose === "shipbuilding") add(row.blockedRecords, reason);
  return original(...args);
});
wrap(sp, "reconcileCaravans", (original, args) => {
  const inTransit = getStrategicProcurementOrders().filter(o => isShipbuilding(o) && o.status === "inTransit");
  const result = original(...args);
  for (const order of inTransit) {
    if (order.status === "fulfilled") {
      row.deliveredOrders++;
      add(row.deliveredUnits, goodName(order.goodId), order.fulfilledUnits);
    } else if (order.status === "blocked") row.lostOrders++;
  }
  return result;
});
const caravans = Caravans as unknown as Record<string, AnyFn>;
wrap(caravans, "spawnStrategicProcurementWithReason", (original, args) => {
  const result = original(...args);
  if (args[0].purpose === "strategicProcurement") {
    const key = "caravan" in result ? "ok" : `${result.reason}${result.riverShortfall ? ":river" : ""}`;
    add(row.spawnAttempts, key);
  }
  return result;
});

// --- run ----------------------------------------------------------------------------------------
const host = createNodeSimulationHost();
const fixture = readFileSync(input);
await loadWorld(host, new Uint8Array(fixture.buffer, fixture.byteOffset, fixture.byteLength));
applyConflictAutonomyFromEnv();
if (process.env.FMG_SETTINGS) setMarketSettings(JSON.parse(process.env.FMG_SETTINGS));
const sim = host.simulation;
const monthKey = () => `${sim.currentYear}-${String(sim.currentMonth).padStart(2, "0")}`;
const startDate = `${sim.currentYear}-${sim.currentMonth}-${sim.currentDay}`;
row = newMonth(monthKey());
months.push(row);
await runScenario(0);

simEvents.addEventListener("fmg:shipbuilding-materials-requested", event => {
  const detail = (event as CustomEvent).detail;
  add(row.materialRequests, `${detail.owner}:${detail.result?.status ?? "none"}`);
});

const { pack } = getWorldContext();
const yards = () =>
  getShipyardCandidates().map(candidate => {
    const burg = pack.burgs[candidate.burgId];
    const entry = getShipbuildingRuntimeState().queues[candidate.burgId];
    return { burgId: candidate.burgId, stateId: burg?.state ?? 0, marketId: burg?.market ?? null, entry };
  });

interface YardTotals {
  burgId: number;
  stateId: number;
  marketId: number | null;
  owner: string | undefined;
  classAtStart: string | undefined;
  progressAtStart: number | undefined;
  waitDays: number;
  waitReasons: Record<string, number>;
  midBuildClassChanges: { day: number; from: string; to: string; progress: number }[];
  hullsCompleted: Record<string, number>;
}
const yardTotals = new Map<number, YardTotals>();
for (const yard of yards())
  yardTotals.set(yard.burgId, {
    burgId: yard.burgId,
    stateId: yard.stateId,
    marketId: yard.marketId,
    owner: yard.entry?.owner,
    classAtStart: yard.entry?.shipClassId,
    progressAtStart: yard.entry ? round(yard.entry.progress) : undefined,
    waitDays: 0,
    waitReasons: {},
    midBuildClassChanges: [],
    hullsCompleted: {}
  });
const previousClass = new Map<number, { classId: string; progress: number }>();
for (const yard of yards())
  if (yard.entry) previousClass.set(yard.burgId, { classId: yard.entry.shipClassId, progress: yard.entry.progress });

const stateMarkets = new Set<number>();
const materialStock = (marketId: number) => {
  const market = getMarkets().find(candidate => candidate.i === marketId);
  return Object.fromEntries(
    MATERIALS.map(name => {
      const good = getGoods().find(candidate => candidate.name === name);
      return [name, good ? round(market?.goods[good.i]?.stock ?? 0, 2) : 0];
    })
  );
};
// Each material's price at the month's end, to watch the yards' draw on it (ship-value.md §9, SV1).
const materialPrice = (marketId: number) => {
  const market = getMarkets().find(candidate => candidate.i === marketId);
  return Object.fromEntries(
    MATERIALS.map(name => {
      const good = getGoods().find(candidate => candidate.name === name);
      return [name, good ? round(market?.goods[good.i]?.price ?? 0, 2) : 0];
    })
  );
};
const stockByMonth: {
  month: string;
  markets: Record<number, Record<string, number>>;
  prices: Record<number, Record<string, number>>;
}[] = [];
// Each month's fleets and slips (docs/plan/shipyard-build-speed.md §9, S2): State hulls against the
// fleet target, every yard's own, order and surplus hull, and which yard holds each order.
const fleetSnapshot = (month: string) => {
  const runtime = getShipbuildingRuntimeState();
  const stateHulls: Record<number, number> = {};
  for (const hull of Object.values(runtime.hulls)) if (hull.owner === "state") add(stateHulls, String(hull.ownerId));
  const slip = (entry: { shipClassId: string; progress: number; pendingWorkPoints: number } | undefined) =>
    entry && entry.progress + entry.pendingWorkPoints > 1e-6
      ? `${entry.shipClassId}:${round(entry.progress, 2)}+${round(entry.pendingWorkPoints, 2)}`
      : null;
  return {
    month,
    stateHulls,
    targets: { ...(runtime.stateFleetTargets ?? {}) },
    yards: yards().map(yard => ({
      burgId: yard.burgId,
      owner: yard.entry?.owner,
      own: slip(yard.entry),
      surplus: slip(runtime.surplusQueues[yard.burgId])
    })),
    orders: Object.entries(runtime.merchantHullOrders ?? {}).map(([marketId, order]) => ({
      marketId: Number(marketId),
      homeBurgId: order.homeBurgId,
      yardBurgId: order.build?.yardBurgId ?? null,
      build: slip(order.build)
    }))
  };
};
const fleetByMonth: ReturnType<typeof fleetSnapshot>[] = [];

let nextHullId = getShipbuildingRuntimeState().nextHullId;
const started = performance.now();
for (let day = 1; day <= days; day++) {
  if (day > 1) await runScenario(day - 1);
  await advanceWorld(host, { days: 1 });
  const key = monthKey();
  if (key !== row.month) {
    stockByMonth.push({
      month: row.month,
      markets: Object.fromEntries([...stateMarkets].map(id => [id, materialStock(id)])),
      prices: Object.fromEntries([...stateMarkets].map(id => [id, materialPrice(id)]))
    });
    fleetByMonth.push(fleetSnapshot(row.month));
    // Work done on the month's first day belongs to the day before it began: count it in the old row.
    row = newMonth(key);
    months.push(row);
  }

  const runtime = getShipbuildingRuntimeState();
  for (const yard of yards()) {
    const entry = yard.entry;
    if (!entry) continue;
    if (entry.owner === "state" && yard.marketId !== null) stateMarkets.add(yard.marketId);
    let totals = yardTotals.get(yard.burgId);
    if (!totals) {
      totals = {
        burgId: yard.burgId,
        stateId: yard.stateId,
        marketId: yard.marketId,
        owner: entry.owner,
        classAtStart: undefined,
        progressAtStart: undefined,
        waitDays: 0,
        waitReasons: {},
        midBuildClassChanges: [],
        hullsCompleted: {}
      };
      yardTotals.set(yard.burgId, totals);
    }
    totals.owner = entry.owner;
    if (entry.blockedReason) {
      totals.waitDays++;
      add(totals.waitReasons, entry.blockedReason);
      add(row.waitDays, entry.owner);
      for (const name of Object.keys(entry.missingMaterials ?? {})) add(row.missingMaterialDays, `${entry.owner}:${name}`);
    }
    const previous = previousClass.get(yard.burgId);
    // The class is rewritten at the end of each tick; a change while progress > 0 re-labels a hull in build.
    if (previous && previous.classId !== entry.shipClassId && entry.progress > 0) {
      totals.midBuildClassChanges.push({
        day,
        from: previous.classId,
        to: entry.shipClassId,
        progress: round(entry.progress)
      });
      row.midBuildClassChanges++;
    }
    previousClass.set(yard.burgId, { classId: entry.shipClassId, progress: entry.progress });
  }

  for (let id = nextHullId; id < runtime.nextHullId; id++) {
    const hull = runtime.hulls[id];
    if (!hull) continue;
    add(row.hullsCompleted, `${hull.owner}:${hull.shipClassId}`);
    const totals = yardTotals.get(hull.homeBurgId);
    if (totals) add(totals.hullsCompleted, hull.shipClassId);
  }
  nextHullId = runtime.nextHullId;
  if (day % 30 === 0) log(`day ${day}/${days} (${key}) ${Math.round((performance.now() - started) / 1000)} s`);
}
stockByMonth.push({
  month: row.month,
  markets: Object.fromEntries([...stateMarkets].map(id => [id, materialStock(id)])),
  prices: Object.fromEntries([...stateMarkets].map(id => [id, materialPrice(id)]))
});
fleetByMonth.push(fleetSnapshot(row.month));

const endYards = yards();
const yardRows = [...yardTotals.values()].map(totals => {
  const entry = endYards.find(yard => yard.burgId === totals.burgId)?.entry;
  return {
    ...totals,
    classAtEnd: entry?.shipClassId,
    progressAtEnd: entry ? round(entry.progress) : undefined,
    pendingAtEnd: entry ? round(entry.pendingWorkPoints) : undefined,
    blockedAtEnd: entry?.blockedReason ?? null
  };
});
const orders = getStrategicProcurementOrders()
  .filter(isShipbuilding)
  .map(order => ({
    id: order.id,
    stateId: order.stateId,
    destinationMarketId: order.destinationMarketId,
    good: goodName(order.goodId),
    status: order.status,
    blockedReason: order.blockedReason ?? null,
    requestedUnits: order.requestedUnits,
    fulfilledUnits: order.fulfilledUnits,
    sourceMarketId: order.sourceMarketId ?? null,
    priorityCycles: order.priorityCycles ?? null
  }));

const sumRecords = (records: Record<string, number>[]) => {
  const total: Record<string, number> = {};
  for (const record of records) for (const [key, value] of Object.entries(record)) add(total, key, value);
  return total;
};
const totals = {
  demandNotices: months.reduce((sum, m) => sum + m.demandNotices, 0),
  reserveChecks: months.reduce((sum, m) => sum + m.reserveChecks, 0),
  attempts: months.reduce((sum, m) => sum + m.attempts, 0),
  attemptedUnits: round(months.reduce((sum, m) => sum + m.attemptedUnits, 0)),
  attemptUnitsMin: Math.min(...months.flatMap(m => (m.attemptUnitsMin === null ? [] : [m.attemptUnitsMin]))),
  attemptUnitsMax: Math.max(...months.flatMap(m => (m.attemptUnitsMax === null ? [] : [m.attemptUnitsMax]))),
  spawnAttempts: sumRecords(months.map(m => m.spawnAttempts)),
  dispatchedOrders: months.reduce((sum, m) => sum + m.dispatchedOrders, 0),
  dispatchedUnits: sumRecords(months.map(m => m.dispatchedUnits)),
  blockedRecords: sumRecords(months.map(m => m.blockedRecords)),
  deliveredOrders: months.reduce((sum, m) => sum + m.deliveredOrders, 0),
  deliveredUnits: sumRecords(months.map(m => m.deliveredUnits)),
  lostOrders: months.reduce((sum, m) => sum + m.lostOrders, 0),
  demandHandlerMs: round(months.reduce((sum, m) => sum + m.demandHandlerMs, 0), 1),
  materialRequests: sumRecords(months.map(m => m.materialRequests)),
  waitDays: sumRecords(months.map(m => m.waitDays)),
  missingMaterialDays: sumRecords(months.map(m => m.missingMaterialDays)),
  hullsCompleted: sumRecords(months.map(m => m.hullsCompleted)),
  midBuildClassChanges: months.reduce((sum, m) => sum + m.midBuildClassChanges, 0)
};

let commit = "unknown";
try {
  commit = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
} catch {}
const result = {
  input,
  inputSha256: createHash("sha256").update(fixture).digest("hex"),
  commit,
  days,
  scenarios: Object.fromEntries(scenarios),
  startDate,
  endDate: `${sim.currentYear}-${sim.currentMonth}-${sim.currentDay}`,
  wallSeconds: round((performance.now() - started) / 1000, 1),
  totals,
  months: months.map(m => ({ ...m, demandHandlerMs: round(m.demandHandlerMs, 1) })),
  stockByMonth,
  fleetByMonth,
  yards: yardRows,
  orders
};
host.dispose();
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`);
log(`wrote ${output} in ${result.wallSeconds} s`);
