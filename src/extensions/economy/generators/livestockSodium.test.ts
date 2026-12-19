import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";

const state = vi.hoisted(() => ({
  world: null as any,
  fauna: {} as Record<string, { young: number; breeding: number; old: number }>,
  deposits: [] as { cell: number; type: string }[],
  feed: {} as Record<number, any>,
  month: 1
}));

vi.mock("@/extensions/economy/economyContext", () => ({
  getWorldContext: () => state.world,
  getOrCreateFaunaStockTable: () => state.fauna,
  getOrCreateLivestockFeedTable: () => state.feed,
  getMineralDeposits: () => state.deposits,
  getMarketCellColumn: () => new Uint16Array(8).fill(1),
  getEconomicMonth: () => state.month
}));
vi.mock("./livestockBodyPolicy", () => ({
  getLivestockBodyProfile: (species: string) => ({ liveWeightKg: species === "Cattle" ? 200 : 300 })
}));
vi.mock("./livestockFeedPolicy", () => ({
  getAnnualFeedDmKgPerHead: () => ({ Cattle: 200 * 0.025 * 365, Horses: 300 * 0.025 * 365 * 0.6 })
}));

import {
  getCellLivestockSodium,
  getHerbageSodiumShare,
  getSaltCullShare,
  getSaltMilkFactor,
  hasSaltLick,
  SODIUM_PER_SALT,
  settleLivestockSaltDeficit,
  takeSaltBirthFactor
} from "./livestockSodium";

/** A row of cells 10 km apart: cell 0 is ocean, 1–5 land, 6 a salt lake, 7 land beside it. */
function makeWorld(prec = 10) {
  const p = Array.from({ length: 8 }, (_, i) => [i * 10, 0]);
  const c = p.map((_, i) => [i - 1, i + 1].filter(j => j >= 0 && j < 8));
  return {
    distanceScale: 1,
    pack: {
      cells: {
        i: [0, 1, 2, 3, 4, 5, 6, 7],
        p,
        c,
        h: [0, 30, 30, 30, 30, 30, 0, 30],
        f: [1, 2, 2, 2, 2, 2, 3, 2],
        g: [0, 1, 2, 3, 4, 5, 6, 7],
        state: new Uint16Array(8).fill(1)
      },
      features: [null, { type: "ocean" }, { type: "island" }, { type: "lake", group: "salt" }]
    },
    grid: { cells: { prec: new Array(8).fill(prec) } }
  };
}

describe("livestockSodium", () => {
  beforeEach(() => {
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    state.world = makeWorld();
    state.fauna = {};
    state.deposits = [];
    state.month = 1;
  });

  it("falls from the shore's sodium to the inland value with the distance to the sea", () => {
    // Cell 1 is 5 km from the shore, cell 5 is 45 km.
    expect(getHerbageSodiumShare(1)).toBeCloseTo(0.0007 + 0.0022 * Math.exp(-0.5), 8);
    expect(getHerbageSodiumShare(5)).toBeCloseTo(0.0007 + 0.0022 * Math.exp(-4.5), 8);
    expect(getHerbageSodiumShare(1)).toBeGreaterThan(getHerbageSodiumShare(3));
  });

  it("raises the grass's sodium on dry land", () => {
    state.world = makeWorld(2);
    expect(getHerbageSodiumShare(5)).toBeCloseTo(0.002, 8);
  });

  it("finds salt licks on a salt lake shore and an evaporite deposit, and in the cells beside them", () => {
    expect(hasSaltLick(7)).toBe(true);
    expect(hasSaltLick(4)).toBe(true);
    expect(hasSaltLick(2)).toBe(false);
    state.world = makeWorld();
    state.deposits = [{ cell: 2, type: "evaporite" }];
    expect(hasSaltLick(1)).toBe(true);
  });

  it("needs more salt for cows in milk and gives no more from grass and licks than the need", () => {
    state.fauna = { "3:Cattle": { young: 0, breeding: 10, old: 0 } };
    const dry = getCellLivestockSodium(3);
    // 10 cows of 200 kg eat 5 kg of dry matter a day at 0.07% sodium, over 30 days.
    expect(dry.needKg).toBeCloseTo(((10 * 5 * 0.0007 * 1000) / SODIUM_PER_SALT / 1000) * 30, 6);
    state.month = 5;
    const milking = getCellLivestockSodium(3);
    expect(milking.needKg).toBeGreaterThan(dry.needKg);
    // By the shore the grass gives all the dry cows need, and no more.
    state.month = 1;
    state.fauna = { "1:Cattle": { young: 0, breeding: 10, old: 0 } };
    const shore = getCellLivestockSodium(1);
    expect(shore.grassKg).toBeCloseTo(shore.needKg, 8);
    expect(shore.lickKg).toBe(0);
  });

  it("gives working horses most of their salt from what is bought, not the grass, and a little from oats", () => {
    state.fauna = { "5:Horses": { young: 0, breeding: 1, old: 0 } };
    const horse = getCellLivestockSodium(5);
    expect(horse.grassKg / horse.needKg).toBeLessThan(0.4);
    // 300 kg eats 7.5 kg of dry matter a day, 4.5 kg grazed: 3 kg of oats at 0.01% sodium add 0.3 g a day.
    const grassNaG = 4.5 * getHerbageSodiumShare(5) * 1000;
    expect(horse.grassKg).toBeCloseTo((((grassNaG + 0.3) / SODIUM_PER_SALT) * 30) / 1000, 6);
  });

  it("runs a salt deficit past the body reserve, takes milk with it and makes it up when salt comes back", () => {
    state.feed = { 3: {} };
    const row = state.feed[3];
    // Half a month's reserve (5 kg).
    settleLivestockSaltDeficit(row, "Cattle", 10, 7);
    expect(row.saltDeficitKg.Cattle).toBeCloseTo(3, 10);
    expect(getSaltMilkFactor(3, "Cattle")).toBeCloseTo(1 - 0.3 * (3 / 5), 10);
    // Past the reserve the milk loss is whole.
    settleLivestockSaltDeficit(row, "Cattle", 10, 2);
    expect(row.saltDeficitKg.Cattle).toBeCloseTo(11, 10);
    expect(getSaltMilkFactor(3, "Cattle")).toBeCloseTo(0.7, 10);
    // Salt beyond the need makes the deficit up.
    settleLivestockSaltDeficit(row, "Cattle", 10, 20);
    expect(row.saltDeficitKg.Cattle).toBeCloseTo(1, 10);
    settleLivestockSaltDeficit(row, "Cattle", 10, 20);
    expect(row.saltDeficitKg.Cattle).toBeUndefined();
    expect(getSaltMilkFactor(3, "Cattle")).toBe(1);
  });

  it("keeps each species' deficit apart: horses short of salt take nothing from the cows' milk", () => {
    state.feed = { 3: {} };
    const row = state.feed[3];
    settleLivestockSaltDeficit(row, "Horses", 10, 0);
    settleLivestockSaltDeficit(row, "Cattle", 10, 12);
    expect(getSaltMilkFactor(3, "Horses")).toBeCloseTo(0.7, 10);
    expect(getSaltMilkFactor(3, "Cattle")).toBe(1);
  });

  it("sells the heads the salt did not reach once half the reserve is spent, and bears fewer young (S3)", () => {
    state.feed = { 3: {} };
    const row = state.feed[3];
    // A tenth short leaves the deficit (1) under half the reserve (5): no sale.
    settleLivestockSaltDeficit(row, "Cattle", 10, 9);
    expect(getSaltCullShare(3, "Cattle")).toBe(0);
    // A quarter short takes it to 3.5, past half: the keepers sell the quarter the salt did not reach.
    settleLivestockSaltDeficit(row, "Cattle", 10, 7.5);
    expect(getSaltCullShare(3, "Cattle")).toBeCloseTo(0.25, 10);
    // Two months with 0.2 and 0.7 of the reserve spent.
    expect(takeSaltBirthFactor(3, "Cattle")).toBeCloseTo(1 - 0.3 * ((0.2 + 0.7) / 2), 10);
    // The count starts again after the renewal.
    expect(takeSaltBirthFactor(3, "Cattle")).toBe(1);
  });

  it("kills the share of the herd the want of salt runs past six reserves (S4)", () => {
    state.feed = { 3: {} };
    const row = state.feed[3];
    // Need 10 a month with none given: the limit is 6 × 5 = 30 kg, reached in the third month.
    expect(settleLivestockSaltDeficit(row, "Cattle", 10, 0)).toBe(0);
    expect(settleLivestockSaltDeficit(row, "Cattle", 10, 0)).toBe(0);
    expect(settleLivestockSaltDeficit(row, "Cattle", 10, 0)).toBe(0);
    // The fourth month owes 40, 10 past the limit: a third of the herd dies and the rest keep 20.
    expect(settleLivestockSaltDeficit(row, "Cattle", 10, 0)).toBeCloseTo(1 / 3, 10);
    expect(row.saltDeficitKg.Cattle).toBeCloseTo(20, 10);
  });
});
