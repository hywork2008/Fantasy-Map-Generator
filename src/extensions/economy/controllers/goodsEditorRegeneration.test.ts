import { afterEach, beforeEach, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
const clock = vi.hoisted(() => ({ started: false }));
vi.mock("../../hostUi", async importOriginal => ({
  ...(await importOriginal<typeof import("../../hostUi")>()),
  confirmationDialog: ({ onConfirm }: { onConfirm: () => void }) => onConfirm()
}));
vi.mock("../renderers/draw-goods", () => ({ drawGoods: () => undefined }));
vi.mock("../economyContext", async importOriginal => ({
  ...(await importOriginal<typeof import("../economyContext")>()),
  getViewApi: () => ({ requestWebglRender: () => undefined })
}));
vi.mock("../../hostServices", async importOriginal => ({
  ...(await importOriginal<typeof import("../../hostServices")>()),
  tip: () => calls.push("tip")
}));
vi.mock("../generators/marketRegeneration", () => ({ regenerateMarketNetwork: () => calls.push("markets") }));
vi.mock("../generators/productionRegeneration", async importOriginal => ({
  ...(await importOriginal<typeof import("../generators/productionRegeneration")>()),
  canRegenerateProduction: () => !clock.started
}));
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
  clock.started = false;
  vi.restoreAllMocks();
  clearEconomyContext();
});

it("leaves the markets alone and, before time starts, makes the first production again", () => {
  goodsRestoreDefaults();
  expect(calls).toEqual(["defaults", "goods", "production", "restart"]);
});

it("after time starts, leaves production to the next month's settlement", () => {
  clock.started = true;
  goodsRestoreDefaults();
  requestProductionRegeneration();
  expect(calls).toEqual(["defaults", "goods", "tip"]);
});

it("starts the settlement period again after producing anew", () => {
  requestProductionRegeneration();
  expect(calls).toEqual(["production", "restart"]);
});
