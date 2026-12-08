// @vitest-environment node
/**
 * Market, treasury and transport debug commands on the golden map (docs/plan/simulation-debug-
 * commands.md §5.5, §5.6, §9): what they create posts under the `debug` channel so the stock and
 * money checks stay closed, a staple written in the granary is not undone by the next sync, a
 * pinned price holds through a month, and a procurement order leaves or says why it did not.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { getGoods, getMarkets, getStrategicProcurementOrders } from "@/extensions/economy/economyContext";
import { startMoneyFlowTotals } from "@/extensions/economy/generators/accounts";
import { granaryStock } from "@/extensions/economy/generators/goodsAnnualBalance";
import type { Market } from "@/extensions/economy/generators/marketTypes";
import { readMoneyBalances } from "@/extensions/economy/generators/moneyBalances";
import { startStockMoveTotals } from "@/extensions/economy/generators/stockMoves";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "@/simulation/adapters/node";
import type { SimulationHost } from "@/simulation/host";

let host: SimulationHost;

beforeAll(async () => {
  const bytes = readFileSync(resolve(__dirname, "../../../../tests/fixtures/sim-golden.fmg"));
  host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
}, 300_000);

afterAll(() => host?.dispose());

const run = (name: string, payload: unknown) =>
  host.dispatch({ extensionId: "economy", name, payload })?.result as Record<string, unknown> | undefined;

const marketState = (market: Market) => host.world.pack.burgs[market.centerBurgId]?.state ?? 0;

/** Two markets of one State, and a Good that is neither a staple nor stocked anywhere yet. */
function setting() {
  const markets = getMarkets().filter(market => !market.dissolving && marketState(market) > 0);
  const from = markets.find(market =>
    markets.some(other => other !== market && marketState(other) === marketState(market))
  )!;
  const to = markets.find(other => other !== from && marketState(other) === marketState(from))!;
  const good = getGoods().find(
    candidate =>
      candidate.value > 0 &&
      !candidate.tags?.includes("stapleFood") &&
      !candidate.tags?.includes("stapleCrop") &&
      getMarkets().every(market => !(market.goods[candidate.i]?.stock > 0))
  )!;
  return { from, to, good, stateId: marketState(to) };
}

it("posts created goods and money under debug, so the stock and money checks stay closed", () => {
  const { from, good, stateId } = setting();
  const moves = startStockMoveTotals();
  const flows = startMoneyFlowTotals();
  const moneyBefore = readMoneyBalances();
  try {
    run("debug.markets.setStock", { marketId: from.i, good: good.name, units: 500 });
    run("debug.markets.setStock", { marketId: from.i, good: good.i, units: -100, mode: "add" });
    run("debug.economy.setStateTreasury", { stateId, amount: 1000, mode: "add" });
  } finally {
    moves.stop();
    flows.stop();
  }
  expect(from.goods[good.i].stock).toBe(400);
  const postedGoods = [...(moves.totals.byStep.get("-")?.get("debug")?.entries() ?? [])];
  expect(postedGoods).toEqual([[good.i, 400]]);

  const money = flows.totals.byStep.get("-")?.get("debug");
  expect(money?.get("state")).toBe(1000);
  expect(money?.get("external")).toBe(-1000);
  const moneyAfter = readMoneyBalances();
  expect(moneyAfter.state - moneyBefore.state).toBeCloseTo(1000, 6);
});

it("writes a staple in the granary, and the month after changes it only by posted moves", async () => {
  const market = getMarkets().find(candidate => candidate.foodLedger && !candidate.dissolving)!;
  const [goodId, held] = Object.entries(granaryStock(market.foodLedger)).map(([id, units]) => [Number(id), units])[0];
  const worldBefore = getMarkets().reduce(
    (sum, candidate) => sum + (granaryStock(candidate.foodLedger)[goodId] ?? 0),
    0
  );
  const moves = startStockMoveTotals();
  try {
    run("debug.markets.setStock", { marketId: market.i, good: goodId, units: held + 5000 });
    expect(granaryStock(market.foodLedger)[goodId]).toBeCloseTo(held + 5000, 1);
    await advanceWorld(host, { months: 1 });
  } finally {
    moves.stop();
  }
  // Only this market's granary is compared, so sum every move of the good and subtract the others'.
  let posted = 0;
  let debug = 0;
  for (const channels of moves.totals.granaryByStep.values())
    for (const [channel, goods] of channels) {
      posted += goods.get(goodId) ?? 0;
      if (channel === "debug") debug += goods.get(goodId) ?? 0;
    }
  expect(debug).toBeCloseTo(5000, 1);
  const others = getMarkets()
    .filter(candidate => candidate !== market)
    .reduce((sum, candidate) => sum + (granaryStock(candidate.foodLedger)[goodId] ?? 0), 0);
  // The world's granaries of the good changed by exactly what was posted (no copy sync undid the write).
  expect(granaryStock(market.foodLedger)[goodId] + others).toBeCloseTo(worldBefore + posted, 0);
}, 300_000);

it("holds a pinned price through a month and lets it go after debug.unpin", async () => {
  const { to } = setting();
  const [goodId] = Object.entries(to.goods).find(([, row]) => row.stock > 0 && row.price > 0)!;
  run("debug.markets.setPrice", { marketId: to.i, good: Number(goodId), price: 123.45, pin: true });
  await advanceWorld(host, { months: 1 });
  expect(to.goods[Number(goodId)].price).toBe(123.45);
  host.dispatch({
    extensionId: "debug",
    name: "debug.unpin",
    payload: { command: "debug.markets.setPrice", id: { marketId: to.i, good: Number(goodId) } }
  });
  expect((host.simulation.extensions.economy as Record<string, unknown>).debugPricePins).toEqual([]);
}, 300_000);

it("holds a pinned treasury through a month as moves across the world's edge, and lets it go after debug.unpin", async () => {
  const { stateId } = setting();
  const state = host.world.pack.states[stateId];
  const flows = startMoneyFlowTotals();
  try {
    run("debug.economy.setStateTreasury", { stateId, amount: 0, pin: true });
    await advanceWorld(host, { months: 1 });
  } finally {
    flows.stop();
  }
  expect(state.treasury).toBe(0);
  // Whatever the State took in was taken back out to the world's edge under debug.
  let debugState = 0;
  let debugExternal = 0;
  for (const channels of flows.totals.byStep.values()) {
    debugState += channels.get("debug")?.get("state") ?? 0;
    debugExternal += channels.get("debug")?.get("external") ?? 0;
  }
  expect(debugState + debugExternal).toBeCloseTo(0, 6);
  host.dispatch({
    extensionId: "debug",
    name: "debug.unpin",
    payload: { command: "debug.economy.setStateTreasury", id: stateId }
  });
  expect((host.simulation.extensions.economy as Record<string, unknown>).debugTreasuryPins).toEqual([]);
  await advanceWorld(host, { months: 1 });
  expect(state.treasury).toBeGreaterThan(0);
}, 300_000);

it("sends a procurement caravan, or says why it cannot", () => {
  const { from, to, good, stateId } = setting();
  expect(() => run("debug.procurement.order", { stateId, destinationMarketId: to.i, good: good.i, units: 10 })).toThrow(
    /noSupply/
  );

  run("debug.markets.setStock", { marketId: from.i, good: good.i, units: 50 });
  run("debug.economy.setStateTreasury", { stateId, amount: 0 });
  expect(() =>
    run("debug.procurement.order", {
      stateId,
      destinationMarketId: to.i,
      good: good.i,
      units: 10,
      sourceMarketId: from.i
    })
  ).toThrow(/noTreasury|noRoute|noTransport/);

  let ordered: Record<string, unknown> | undefined;
  try {
    ordered = run("debug.procurement.order", {
      stateId,
      destinationMarketId: to.i,
      good: good.i,
      units: 80,
      sourceMarketId: from.i,
      ignoreTreasury: true,
      ignorePolicy: true
    });
  } catch (error) {
    // The golden map's merchants may have no free transport here; the reason must still be named.
    expect(String(error)).toMatch(/noRoute|notDomestic|notPermitted|noTransport/);
    return;
  }
  expect(ordered).toMatchObject({ sourceMarketId: from.i, units: 50 });
  expect(Number(ordered?.treasuryTopUp)).toBeGreaterThan(0);
  expect(host.world.pack.states[stateId].treasury).toBeCloseTo(0, 1);
  expect(from.goods[good.i].stock).toBe(0);
  const order = getStrategicProcurementOrders().find(candidate => candidate.id === ordered?.orderId);
  expect(order).toMatchObject({ purpose: "debug", status: "inTransit" });
}, 300_000);
