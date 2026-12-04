import { afterEach, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
const clock = vi.hoisted(() => ({ started: false }));
vi.mock("../../hostServices", async importOriginal => ({
  ...(await importOriginal<typeof import("../../hostServices")>()),
  tip: () => calls.push("tip")
}));
vi.mock("../../hostUi", async importOriginal => ({
  ...(await importOriginal<typeof import("../../hostUi")>()),
  layerIsOn: () => false
}));
vi.mock("../economyContext", async importOriginal => ({
  ...(await importOriginal<typeof import("../economyContext")>()),
  getMarkets: () => []
}));
vi.mock("../generators/marketRegeneration", () => ({ regenerateMarketNetwork: () => calls.push("markets") }));
vi.mock("../generators/production-generator", () => ({ Production: { produce: () => calls.push("production") } }));
vi.mock("../generators/productionRegeneration", async importOriginal => ({
  ...(await importOriginal<typeof import("../generators/productionRegeneration")>()),
  canRegenerateProduction: () => !clock.started
}));
vi.mock("../generators/settlementReport", () => ({ restartSettlementPeriod: () => calls.push("restart") }));

import { marketsOverviewActions } from "./markets-overview";

afterEach(() => {
  calls.length = 0;
  clock.started = false;
});

// A cycle produced by a regeneration would otherwise be in the next month's report, beside the month's own. The
// markets' re-partition alone is posted to the ledgers, so the period goes on (regeneration-balance.md §4.2).
it("starts the settlement period again once a regenerated production is done", () => {
  marketsOverviewActions.regenerateMarkets(true);
  marketsOverviewActions.regenerateMarkets(false);
  marketsOverviewActions.regenerateProduction();
  expect(calls).toEqual(["markets", "production", "restart", "markets", "production", "restart"]);
});

// After time starts a regenerated production would count the month twice (regeneration-balance.md §7.2 A).
it("does not regenerate production after time starts", () => {
  clock.started = true;
  marketsOverviewActions.regenerateMarkets(true);
  marketsOverviewActions.regenerateProduction();
  expect(calls).toEqual(["markets", "tip", "tip"]);
});
