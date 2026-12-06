import { afterEach, beforeEach, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
const clock = vi.hoisted(() => ({ started: false }));
vi.mock("@/extensions/hostUi", async importOriginal => ({
  ...(await importOriginal<typeof import("@/extensions/hostUi")>()),
  confirmationDialog: ({ onConfirm }: { onConfirm: () => void }) => onConfirm()
}));
vi.mock("@/extensions/economy/renderers/draw-goods", () => ({ drawGoods: () => undefined }));
vi.mock("@/extensions/economy/economyContext", async importOriginal => ({
  ...(await importOriginal<typeof import("@/extensions/economy/economyContext")>()),
  getViewApi: () => ({ requestWebglRender: () => undefined })
}));
vi.mock("@/extensions/hostServices", async importOriginal => ({
  ...(await importOriginal<typeof import("@/extensions/hostServices")>()),
  tip: () => calls.push("tip")
}));
vi.mock("@/extensions/economy/generators/marketRegeneration", () => ({
  regenerateMarketNetwork: () => calls.push("markets")
}));
vi.mock("@/extensions/economy/generators/productionRegeneration", async importOriginal => ({
  ...(await importOriginal<typeof import("@/extensions/economy/generators/productionRegeneration")>()),
  canRegenerateProduction: () => !clock.started
}));
vi.mock("@/extensions/economy/generators/settlementReport", () => ({
  restartSettlementPeriod: () => calls.push("restart")
}));

import { clearEconomyContext, initEconomyContext } from "@/extensions/economy/economyContext";
import { Goods } from "@/extensions/economy/generators/goods-generator";
import { Production } from "@/extensions/economy/generators/production-generator";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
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
