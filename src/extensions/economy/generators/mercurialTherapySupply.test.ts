import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { simulationContext } from "@/context/simulationContext";
import {
  clearEconomyContext,
  getMercurialTherapySupply,
  initEconomyContext,
  setGoods,
  setMarkets
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { setTechnologyProgressForTests } from "@/generators/technologyProgress";
import { Goods } from "./goods-generator";
import { Markets } from "./markets-generator";
import {
  getMercurialTherapyTradeDemand,
  MercurialTherapySupply,
  mercurialUnitsPerPatient
} from "./mercurialTherapySupply";

const ON = { "fmg-technology-erroneous-knowledge": "on" };

/** A 100 000-people port of State 1 (full great-pox pressure), with `cinnabar` units in its market. */
function installWorld(cinnabar: number): void {
  worldContext.options = { year: 1550 } as typeof worldContext.options;
  worldContext.populationRate = 1000;
  worldContext.pack = {
    states: [{ i: 0 }, { i: 1, name: "Port", removed: false, contactMobility: 1 }],
    burgs: [{ i: 0 }, { i: 1, state: 1, market: 1, population: 100, port: 1, removed: false }]
  } as unknown as PackedGraph;
  simulationContext.currentYear = 1550;
  setGoods([{ i: 1, name: "Cinnabar", tags: [], value: 8, unit: "sack", icon: "good-stone", color: "#b33" }]);
  setMarkets([{ i: 1, centerBurgId: 1, color: "#111", goods: { 1: { stock: cinnabar, price: 8 } } }]);
  setTechnologyProgressForTests([
    { technologyId: "mercurialTherapy", scope: "state", ownerId: 1, stage: "diffused", diffusion: 0 }
  ]);
  Goods.sync();
  Markets.sync();
}

describe("MercurialTherapySupply (technology-tree-and-erroneous-knowledge.md §6.3 Phase 4)", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
  });

  afterEach(() => {
    clearEconomyContext();
    setTechnologyProgressForTests([]);
    simulationContext.worldSettings = undefined;
  });

  it("does nothing and writes nothing while erroneous knowledge is off", () => {
    simulationContext.worldSettings = {};
    installWorld(5);
    expect(MercurialTherapySupply.settleAnnual()).toBe(false);
    expect(getMercurialTherapySupply()).toEqual([]);
    expect(getMercurialTherapyTradeDemand().size).toBe(0);
  });

  it("fumigates with the market's cinnabar and asks trade for the need", () => {
    simulationContext.worldSettings = { ...ON };
    installWorld(5);
    expect(MercurialTherapySupply.settleAnnual()).toBe(true);
    const [row] = getMercurialTherapySupply();
    // 100 000 people × 1% at full pressure and full practice.
    expect(row).toMatchObject({ stateId: 1, marketId: 1, patients: 1000, goodName: "Cinnabar" });
    expect(row.suppliedPatients).toBeCloseTo(1000, 0);
    expect(row.cinnabarUsed).toBeCloseTo(1000 * mercurialUnitsPerPatient("Cinnabar"), 4);
    expect(getMercurialTherapyTradeDemand().get(1)?.get("Cinnabar")).toBeCloseTo(row.needUnits);
  });

  it("supplies only part of the need from a thin stock", () => {
    simulationContext.worldSettings = { ...ON };
    installWorld(0.01);
    MercurialTherapySupply.settleAnnual();
    const [row] = getMercurialTherapySupply();
    expect(row.suppliedPatients).toBeGreaterThan(0);
    expect(row.suppliedPatients).toBeLessThan(row.patients);
  });
});
