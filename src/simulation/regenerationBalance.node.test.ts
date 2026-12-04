// @vitest-environment node
/**
 * The check of docs/plan/economy/regeneration-balance.md §4.1 on the markets' regeneration (§5 step 2): read before and
 * after `regenerate` with `target: "markets"`, three times a month apart, the re-partition keeps the money, the
 * claims (less those it cancelled), the goods and the owners, and every account's change is posted to the ledger.
 *
 * The gunpowder-era switch (§5 step 3) is held to the same check, both ways, and production is not regenerated
 * after time has started (§7.2 A).
 *
 * The economy's initialization (§5 step 5, §14) may change the totals: every account's change is posted, the money
 * removed and made goes through `external`, and the month after it settles with no residual. Tools' rebuild of the
 * towns, States or population after time has started (§5 step 6, §15) initializes the economy around it: the same.
 *
 * REGEN_MAP, REGEN_MONTHS and REGEN_OUT measure another map: the readings are written to REGEN_OUT as JSON lines.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { simulationContext } from "../context/simulationContext";
import { worldContext } from "../context/worldContext";
import { getCharacters as getCharacterList } from "../extensions/characters/charactersContext";
import { playerCharacterStore } from "../extensions/characters/state/playerCharacterStore";
import { getCaravans, getGoods, getMarkets, getWorldContext } from "../extensions/economy/economyContext";
import { startMoneyFlowTotals } from "../extensions/economy/generators/accounts";
import {
  ECONOMY_INITIALIZATION_RESET,
  ECONOMY_INITIALIZATION_SEED
} from "../extensions/economy/generators/economyInitialization";
import type { RepartitionResult } from "../extensions/economy/generators/marketRegeneration";
import { PRODUCTION_REGENERATION_AFTER_START } from "../extensions/economy/generators/productionRegeneration";
import {
  compareRegenerationBalance,
  type RegenerationBalance,
  readRegenerationBalance
} from "../extensions/economy/generators/regenerationBalance";
import {
  type MonthlySettlementReport,
  startSettlementReports
} from "../extensions/economy/generators/settlementReport";
import { getShipbuildingRuntimeState } from "../extensions/shipbuilding/shipbuildingContext";
import { bindExtensionStateSlices } from "../runtime/extensionStateSlices";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "./adapters/node";
import { simEvents } from "./events";
import { runSettlementsRebuild, type SettlementPack } from "./settlementRebuild";

const MAP = process.env.REGEN_MAP ?? resolve(__dirname, "../../tests/fixtures/sim-golden.fmg");
const MONTHS = Number(process.env.REGEN_MONTHS ?? 1);
const OUT = process.env.REGEN_OUT;

const read = (): RegenerationBalance =>
  readRegenerationBalance({
    merchantHullOrderMarketIds: Object.keys(getShipbuildingRuntimeState().merchantHullOrders ?? {}).map(Number)
  });

/** Each account kind's change that the money ledger did not receive, rounded to float error. */
function unposted(
  before: RegenerationBalance,
  after: RegenerationBalance,
  byStep: Map<string, Map<string, Map<string, number>>>
): Record<string, number> {
  const posted: Record<string, number> = {};
  for (const channels of byStep.values())
    for (const kinds of channels.values())
      for (const [kind, delta] of kinds) posted[kind] = (posted[kind] ?? 0) + delta;
  const out: Record<string, number> = {};
  for (const kind of Object.keys(after.accounts) as (keyof RegenerationBalance["accounts"])[]) {
    const gap = after.accounts[kind] - before.accounts[kind] - (posted[kind] ?? 0);
    if (Math.abs(gap) > 0.01) out[kind] = gap;
  }
  return out;
}

it("keeps money, claims, goods and owners through the markets' regeneration", async () => {
  const bytes = readFileSync(MAP);
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  await advanceWorld(host, { months: MONTHS });

  for (let round = 1; round <= 3; round++) {
    if (round > 1) await advanceWorld(host, { months: 1 });
    const before = read();
    // A reading compared with itself: the running world keeps the books with the cargo and the shelf copies with
    // the markets' stock, so a breach below is the regeneration's.
    expect({ round, self: compareRegenerationBalance(before, before) }).toEqual({ round, self: [] });

    const flows = startMoneyFlowTotals();
    let commit: ReturnType<typeof host.dispatch>;
    try {
      commit = host.dispatch({ extensionId: "economy", name: "regenerate", payload: { target: "markets" } });
    } finally {
      flows.stop();
    }
    const repartition = (commit?.result as { repartition?: RepartitionResult } | undefined)?.repartition;
    expect(repartition).toBeDefined();
    const after = read();
    const breaches = compareRegenerationBalance(before, after, { cancelledClaims: repartition?.cancelled });
    const gaps = unposted(before, after, flows.totals.byStep);
    if (OUT) {
      const goods = Object.fromEntries(getGoods().map(good => [good.i, [good.name, good.value ?? 0]]));
      appendFileSync(
        OUT,
        `${JSON.stringify({ map: MAP, months: MONTHS, round, goods, repartition, before, after, breaches, gaps })}\n`
      );
    }
    expect({ round, breaches }).toEqual({ round, breaches: [] });
    expect({ round, gaps }).toEqual({ round, gaps: {} });
  }
  host.dispose();
}, 1_200_000);

it("switches the gunpowder era both ways keeping the markets, the cargo and the balance", async () => {
  const bytes = readFileSync(MAP);
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  await advanceWorld(host, { months: MONTHS });
  const { options } = getWorldContext();
  const enabled = options.gunpowderEraEnabled !== false;

  for (const switchTo of [!enabled, enabled]) {
    const before = read();
    const centers = getMarkets().map(market => [market.i, market.centerBurgId]);
    const cargo = getCaravans().map(caravan => [caravan.i, caravan.buyer, caravan.units]);
    const flows = startMoneyFlowTotals();
    try {
      options.gunpowderEraEnabled = switchTo;
      host.dispatch({ extensionId: "economy", name: "refreshGunpowderEra", payload: undefined });
    } finally {
      flows.stop();
    }
    const after = read();
    expect({ switchTo, breaches: compareRegenerationBalance(before, after) }).toEqual({ switchTo, breaches: [] });
    expect({ switchTo, gaps: unposted(before, after, flows.totals.byStep) }).toEqual({ switchTo, gaps: {} });
    expect(getMarkets().map(market => [market.i, market.centerBurgId])).toEqual(centers);
    expect(getCaravans().map(caravan => [caravan.i, caravan.buyer, caravan.units])).toEqual(cargo);
    // The next month settles the switch: its report is fully posted.
    const reports: MonthlySettlementReport[] = [];
    const stop = startSettlementReports(report => reports.push(report));
    try {
      await advanceWorld(host, { months: 1 });
    } finally {
      stop();
    }
    expect(reports.length).toBeGreaterThan(0);
    for (const report of reports) {
      expect({ switchTo, money: report.conservation.money < 1e-6, goods: report.conservation.goods < 1e-6 }).toEqual({
        switchTo,
        money: true,
        goods: true
      });
    }
  }

  expect(() =>
    host.dispatch({ extensionId: "economy", name: "regenerate", payload: { target: "production" } })
  ).toThrow(PRODUCTION_REGENERATION_AFTER_START);
  host.dispose();
}, 1_200_000);

/** What the money ledger received for each account kind and for `external`, summed over steps and channels. */
function postedByKind(byStep: Map<string, Map<string, Map<string, number>>>): Record<string, number> {
  const posted: Record<string, number> = {};
  for (const channels of byStep.values())
    for (const kinds of channels.values())
      for (const [kind, delta] of kinds) posted[kind] = (posted[kind] ?? 0) + delta;
  return posted;
}

/** What `external` received, by channel. */
function externalByChannel(byStep: Map<string, Map<string, Map<string, number>>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const channels of byStep.values())
    for (const [channel, kinds] of channels) {
      const delta = kinds.get("external");
      if (delta) out[channel] = (out[channel] ?? 0) + delta;
    }
  return out;
}

/**
 * The initialization's check: every account kind's change was posted, `external` took all the money there was and
 * gave all there is now, no owner is missing and the books agree with the cargo.
 */
function expectInitializationPosted(
  round: number,
  before: RegenerationBalance,
  after: RegenerationBalance,
  byStep: Map<string, Map<string, Map<string, number>>>
): void {
  const posted = postedByKind(byStep);
  const gaps = unposted(before, after, byStep);
  // The kinds' changes and the money held outside the accounts are what `external` gave.
  const net = after.money - before.money + (posted.external ?? 0);
  expect({ round, gaps }).toEqual({ round, gaps: {} });
  expect({ round, net: Math.abs(net) < Math.max(0.01, 1e-6 * before.money) }).toEqual({ round, net: true });
  const external = externalByChannel(byStep);
  const close = (a: number, b: number) => Math.abs(a - b) < Math.max(0.01, 1e-6 * Math.abs(b));
  expect({
    round,
    removed: close(external[ECONOMY_INITIALIZATION_RESET] ?? 0, before.money),
    made: close(external[ECONOMY_INITIALIZATION_SEED] ?? 0, -after.money)
  }).toEqual({ round, removed: true, made: true });
  expect({ round, missingOwners: after.missingOwners }).toEqual({ round, missingOwners: [] });
  expect({ round, books: compareRegenerationBalance(after, after) }).toEqual({ round, books: [] });
}

/**
 * Runs `act`, then a month: that month settles with `act` in its period, every move of money and goods posted. The
 * reports are listened to from before `act`, so the period they close holds it.
 */
async function expectSettlesAfter(
  round: number,
  host: ReturnType<typeof createNodeSimulationHost>,
  act: () => void
): Promise<void> {
  const reports: MonthlySettlementReport[] = [];
  const stopReports = startSettlementReports(report => reports.push(report));
  try {
    act();
    await advanceWorld(host, { months: 1 });
  } finally {
    stopReports();
  }
  expectNoResidual(round, reports);
}

/** The settlement reports close with no money or goods residual. */
function expectNoResidual(round: number, reports: MonthlySettlementReport[]): void {
  expect(reports.length).toBeGreaterThan(0);
  for (const report of reports)
    expect({ round, money: report.conservation.money, goods: report.conservation.goods }).toEqual({
      round,
      money: expect.closeTo(0, 6),
      goods: expect.closeTo(0, 6)
    });
}

type PackState = ReturnType<typeof getWorldContext>["pack"]["states"][number];

/** A State as recreateStates() (controllers/tools.ts) makes it: its place on the map, no money or debt. */
function statePlaceOnly(state: PackState): PackState {
  const {
    i,
    name,
    type,
    capital,
    center,
    culture,
    expansionism,
    coa,
    color,
    form,
    formName,
    fullName,
    provinces,
    neighbors,
    diplomacy,
    campaigns,
    cells,
    area,
    burgs,
    rural,
    urban,
    pole
  } = state;
  return {
    i,
    name,
    type,
    capital,
    center,
    culture,
    expansionism,
    coa,
    color,
    form,
    formName,
    fullName,
    provinces,
    neighbors,
    diplomacy,
    campaigns,
    cells,
    area,
    burgs,
    rural,
    urban,
    pole
  } as PackState;
}

it("posts all the economy's initialization moves, the money removed and made through `external`", async () => {
  const bytes = readFileSync(MAP);
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  await advanceWorld(host, { months: MONTHS });

  for (let round = 1; round <= 2; round++) {
    await expectSettlesAfter(round, host, () => {
      const before = read();
      const flows = startMoneyFlowTotals();
      try {
        host.dispatch({ extensionId: "economy", name: "regenerate", payload: { target: "economy" } });
      } finally {
        flows.stop();
      }
      const after = read();
      if (OUT) {
        const posted = postedByKind(flows.totals.byStep);
        appendFileSync(
          OUT,
          `${JSON.stringify({ map: MAP, months: MONTHS, round, initialization: true, before, after, posted })}\n`
        );
      }
      expectInitializationPosted(round, before, after, flows.totals.byStep);
    });
  }
  host.dispose();
}, 1_200_000);

/**
 * Tools' States after time has started (§15): the old State records go with their treasuries and debts, as
 * recreateStates() (controllers/tools.ts) leaves them, between the two settlements events. The economy cleared
 * before the swap posts what the old States held; made again after it, it seeds the new ones.
 */
it("initializes the economy around a rebuild of the States after time has started", async () => {
  const bytes = readFileSync(MAP);
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  await advanceWorld(host, { months: MONTHS });

  const pack = getWorldContext().pack;
  const before = read();
  expect(before.accounts.state).toBeGreaterThan(0);
  const flows = startMoneyFlowTotals();
  const reports: MonthlySettlementReport[] = [];
  const stopReports = startSettlementReports(report => reports.push(report));
  try {
    await runSettlementsRebuild({
      target: "regenerateStates",
      people: "repoint",
      ships: "repoint",
      pack: () => pack as unknown as SettlementPack,
      bind: () => bindExtensionStateSlices(worldContext, simulationContext),
      dispatch: event => simEvents.dispatchEvent(event),
      // Each State a new record holding only its place on the map, no money or debt.
      rebuild: () => {
        pack.states = pack.states.map(state => (state.i && !state.removed ? statePlaceOnly(state) : state));
      }
    });
  } finally {
    flows.stop();
  }
  const after = read();
  expectInitializationPosted(1, before, after, flows.totals.byStep);
  expect(after.accounts.state).toBeGreaterThan(0);
  try {
    await advanceWorld(host, { months: 1 });
  } finally {
    stopReports();
  }
  expectNoResidual(1, reports);
  host.dispose();
}, 1_200_000);

/** Swaps two States' ids across the pack, keeping their records: as a locked State renumbered by Tools' States. */
function swapStateIds(a: number, b: number): void {
  const pack = worldContext.pack;
  const swap = (id: number | undefined) => (id === a ? b : id === b ? a : id);
  const states = pack.states;
  [states[a], states[b]] = [states[b], states[a]];
  states[a].i = a;
  states[b].i = b;
  for (const state of states)
    if (state?.diplomacy) [state.diplomacy[a], state.diplomacy[b]] = [state.diplomacy[b], state.diplomacy[a]];
  const cells = pack.cells.state;
  for (let cell = 0; cell < cells.length; cell++) cells[cell] = swap(cells[cell])!;
  for (const burg of pack.burgs) if (burg?.i) burg.state = swap(burg.state);
  for (const province of pack.provinces) if (province?.i) province.state = swap(province.state)!;
}

/** Who holds each State's ruler seat in the roster, by State id. */
function rulerSeats(): Record<number, number | undefined> {
  const roster = simulationContext.extensions.characters?.roster as
    | {
        appointments: { roleId: string; slotId: string; endYear?: number }[];
        slots: { id: string; characterId?: number }[];
      }
    | undefined;
  const out: Record<number, number | undefined> = {};
  for (const appointment of roster?.appointments ?? []) {
    const match = /^state:(\d+):court:ruler$/.exec(appointment.roleId);
    if (!match || appointment.endYear !== undefined) continue;
    out[Number(match[1])] = roster!.slots.find(slot => slot.id === appointment.slotId)?.characterId;
  }
  return out;
}

const hullsByStateOwner = (): Record<number, number> => {
  const out: Record<number, number> = {};
  for (const hull of Object.values(getShipbuildingRuntimeState().hulls))
    if (hull.owner === "state") out[hull.ownerId] = (out[hull.ownerId] ?? 0) + 1;
  return out;
};

/**
 * Tools' States renumbering two locked States (§16): with people and ships re-pointed, the ruler seats, the people's
 * State and the navies follow their State to its new id; the economy is initialized around it as in §15.
 */
it("re-points the people and the ships when the States are renumbered", async () => {
  const bytes = readFileSync(MAP);
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  await advanceWorld(host, { months: MONTHS });

  const seatsBefore = rulerSeats();
  const naviesBefore = hullsByStateOwner();
  const statesBefore = new Map(getCharacterList().map(c => [c.i, c.state]));
  expect(Object.keys(seatsBefore).length).toBeGreaterThan(1);
  const before = read();
  const flows = startMoneyFlowTotals();
  const reports: MonthlySettlementReport[] = [];
  const stopReports = startSettlementReports(report => reports.push(report));
  try {
    await runSettlementsRebuild({
      target: "regenerateStates",
      people: "repoint",
      ships: "repoint",
      pack: () => worldContext.pack as unknown as SettlementPack,
      bind: () => bindExtensionStateSlices(worldContext, simulationContext),
      dispatch: event => simEvents.dispatchEvent(event),
      rebuild: () => swapStateIds(1, 2)
    });
  } finally {
    flows.stop();
  }
  const after = read();
  expectInitializationPosted(1, before, after, flows.totals.byStep);

  const swapped = (id: number) => (id === 1 ? 2 : id === 2 ? 1 : id);
  const seatsAfter = rulerSeats();
  for (const [stateId, ruler] of Object.entries(seatsBefore))
    expect({ state: swapped(Number(stateId)), ruler: seatsAfter[swapped(Number(stateId))] }).toEqual({
      state: swapped(Number(stateId)),
      ruler
    });
  for (const character of getCharacterList())
    if (statesBefore.has(character.i)) expect(character.state).toBe(swapped(statesBefore.get(character.i)!));
  const naviesAfter = hullsByStateOwner();
  for (const [stateId, count] of Object.entries(naviesBefore))
    expect(naviesAfter[swapped(Number(stateId))]).toBe(count);

  try {
    await advanceWorld(host, { months: 1 });
  } finally {
    stopReports();
  }
  expectNoResidual(1, reports);
  host.dispose();
}, 1_200_000);

/**
 * The defaults' other side (§16): people initialized keep only the player character and build the roster again on the
 * new States; ships initialized are seeded again as a new map's first fleets, owned by live States.
 */
it("initializes the people and the ships around a rebuild of the States", async () => {
  const bytes = readFileSync(MAP);
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  await advanceWorld(host, { months: MONTHS });

  expect(getCharacterList().length).toBeGreaterThan(1);
  const before = read();
  const flows = startMoneyFlowTotals();
  try {
    await runSettlementsRebuild({
      target: "regenerateStates",
      people: "initialize",
      ships: "initialize",
      pack: () => worldContext.pack as unknown as SettlementPack,
      bind: () => bindExtensionStateSlices(worldContext, simulationContext),
      dispatch: event => simEvents.dispatchEvent(event),
      rebuild: () => swapStateIds(1, 2)
    });
  } finally {
    flows.stop();
  }
  const after = read();
  expectInitializationPosted(1, before, after, flows.totals.byStep);
  // Only the player character: the one kept, or the one a new map picks (refreshPlayerCharacterSelection).
  const player = playerCharacterStore.getState().playerCharacterId;
  expect(getCharacterList().map(c => c.i)).toEqual(player === null ? [] : [player]);
  const live = new Set(worldContext.pack.states.filter(s => s.i && !s.removed).map(s => s.i));
  const navies = hullsByStateOwner();
  expect(Object.keys(navies).length).toBeGreaterThan(0);
  for (const stateId of Object.keys(navies)) expect(live.has(Number(stateId))).toBe(true);
  expect(Object.keys(rulerSeats()).every(stateId => live.has(Number(stateId)))).toBe(true);
  host.dispose();
}, 1_200_000);
