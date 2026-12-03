// @vitest-environment node
/**
 * The check of docs/plan/economy/regeneration-balance.md §4.1 on the markets' regeneration (step 1 of §5): read
 * before and after `regenerate` with `target: "markets"`, it finds what the regeneration breaks today (§3.1). Step 2
 * turns the expectations into "nothing broken".
 *
 * REGEN_MAP, REGEN_MONTHS and REGEN_OUT measure another map: the readings are written to REGEN_OUT as JSON lines.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { getGoods } from "../extensions/economy/economyContext";
import {
  compareRegenerationBalance,
  type RegenerationBalance,
  readRegenerationBalance
} from "../extensions/economy/generators/regenerationBalance";
import { getShipbuildingRuntimeState } from "../extensions/shipbuilding/shipbuildingContext";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "./adapters/node";

const MAP = process.env.REGEN_MAP ?? resolve(__dirname, "../../tests/fixtures/sim-golden.fmg");
const MONTHS = Number(process.env.REGEN_MONTHS ?? 1);
const OUT = process.env.REGEN_OUT;

const read = (): RegenerationBalance =>
  readRegenerationBalance({
    merchantHullOrderMarketIds: Object.keys(getShipbuildingRuntimeState().merchantHullOrders ?? {}).map(Number)
  });

it("finds what the markets' regeneration breaks", async () => {
  const bytes = readFileSync(MAP);
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  await advanceWorld(host, { months: MONTHS });

  const before = read();
  // A reading compared with itself: the running world keeps the books with the cargo and the shelf copies with the
  // markets' stock, so the breaches below are the regeneration's.
  expect(compareRegenerationBalance(before, before)).toEqual([]);

  host.dispatch({ extensionId: "economy", name: "regenerate", payload: { target: "markets" } });
  const after = read();
  const breaches = compareRegenerationBalance(before, after);
  if (OUT) {
    const goods = Object.fromEntries(getGoods().map(good => [good.i, [good.name, good.value ?? 0]]));
    appendFileSync(OUT, `${JSON.stringify({ map: MAP, months: MONTHS, goods, before, after, breaches })}\n`);
  }
  host.dispose();

  // (toContain reaches for DOM classes the node host leaves undefined.)
  const keys = breaches.map(breach => `${breach.invariant}:${breach.key}`);
  // §3.1: the new markets' cash is made, not drawn from the towns, and the farms' purses are dropped.
  expect(keys.includes("money:total")).toBe(true);
  // §3.1: the goods left on the old markets' shelves go with them.
  expect(breaches.some(breach => breach.invariant === "goods")).toBe(true);
}, 600_000);
