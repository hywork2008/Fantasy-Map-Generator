import { afterEach, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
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
vi.mock("../generators/settlementReport", () => ({ restartSettlementPeriod: () => calls.push("restart") }));

import { marketsOverviewActions } from "./markets-overview";

afterEach(() => {
  calls.length = 0;
});

// A cycle produced by a regeneration would otherwise be in the next month's report, beside the month's own.
it("starts the settlement period again once the whole regeneration is done", () => {
  marketsOverviewActions.regenerateMarkets(true);
  marketsOverviewActions.regenerateMarkets(false);
  marketsOverviewActions.regenerateProduction();
  expect(calls).toEqual(["markets", "production", "restart", "markets", "restart", "production", "restart"]);
});
