import { afterEach, beforeEach, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
vi.mock("../../hostUi", async importOriginal => ({
  ...(await importOriginal<typeof import("../../hostUi")>()),
  confirmationDialog: ({ onConfirm }: { onConfirm: () => void }) => onConfirm()
}));
vi.mock("../renderers/draw-goods", () => ({ drawGoods: () => undefined }));
vi.mock("../economyContext", async importOriginal => ({
  ...(await importOriginal<typeof import("../economyContext")>()),
  getViewApi: () => ({ requestWebglRender: () => undefined })
}));
vi.mock("../generators/marketRegeneration", () => ({ regenerateMarketNetwork: () => calls.push("markets") }));
vi.mock("../generators/settlementReport", () => ({ restartSettlementPeriod: () => calls.push("restart") }));

import { worldContext } from "../../hostCore";
import type { ExtensionAPI, PackedGraph } from "../../hostTypes";
import { clearEconomyContext, initEconomyContext } from "../economyContext";
import { Goods } from "../generators/goods-generator";
import { Production } from "../generators/production-generator";
import { goodsRestoreDefaults, requestProductionRegeneration } from "./goods-editor";

beforeEach(() => {
  initEconomyContext({ worldContext } as unknown as ExtensionAPI);
  worldContext.pack = { cells: { i: [] }, burgs: [], goods: [], markets: [] } as unknown as PackedGraph;
  vi.spyOn(Goods, "restoreDefaults").mockImplementation(() => void calls.push("defaults"));
  vi.spyOn(Goods, "generate").mockImplementation(() => void calls.push("goods"));
  vi.spyOn(Production, "produce").mockImplementation(() => void calls.push("production"));
});

afterEach(() => {
  calls.length = 0;
  vi.restoreAllMocks();
  clearEconomyContext();
});

it("replaces the markets as a regeneration does and starts the settlement period again at the end", () => {
  goodsRestoreDefaults();
  expect(calls).toEqual(["defaults", "goods", "markets", "production", "restart"]);
});

it("starts the settlement period again after producing anew", () => {
  requestProductionRegeneration();
  expect(calls).toEqual(["production", "restart"]);
});
