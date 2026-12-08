import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearEconomyContext,
  getHarvestWeatherFactor,
  initEconomyContext,
  setIrrigationDevelopment
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { getMarketSettings, setMarketSettings } from "@/simulation/marketSettings";
import { advanceDisasterStage, ClimateDisasters } from "./climateDisasters";
import { takeReliefRemission } from "./famineRelief";

const shocks = (value: number) => (_seed: string, _year: number, neighbours: readonly (readonly number[])[]) =>
  new Float64Array(neighbours.length).fill(value);

describe("advanceDisasterStage", () => {
  it("walks calm -> watch -> active -> severe as the harvest shortfall grows", () => {
    expect(advanceDisasterStage("calm", 0.05, 0)).toBe("calm");
    expect(advanceDisasterStage("calm", 0.12, 0)).toBe("watch");
    expect(advanceDisasterStage("watch", 0.25, 0)).toBe("active");
    expect(advanceDisasterStage("active", 0.4, 0)).toBe("severe");
  });

  it("escalates a sustained active year to severe after 2 consecutive years", () => {
    expect(advanceDisasterStage("active", 0.25, 1)).toBe("active");
    expect(advanceDisasterStage("active", 0.25, 2)).toBe("severe");
  });

  it("lingers in recovering for at least a year before returning to calm", () => {
    expect(advanceDisasterStage("severe", 0.02, 3)).toBe("recovering");
    expect(advanceDisasterStage("recovering", 0.08, 0)).toBe("recovering");
    expect(advanceDisasterStage("recovering", 0.02, 0)).toBe("calm");
  });
});

describe("ClimateDisasters.settleAnnual", () => {
  const savedVariability = getMarketSettings().harvestVariability;

  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.options = { year: 1000 } as typeof worldContext.options;
    worldContext.seed = "test";
    worldContext.graphHeight = 100;
    worldContext.distanceScale = 1;
    worldContext.mapCoordinates = { latN: 60, latT: 10 } as typeof worldContext.mapCoordinates;
    worldContext.grid = {
      cells: {
        // Cells 0/1: dry state 1 (200 mm); cells 2/3: wet state 2 (2,000 mm). Two separate islands.
        prec: [2, 2, 20, 20],
        temp: [20, 20, 10, 10]
      }
    } as unknown as typeof worldContext.grid;
    worldContext.pack = {
      states: [
        { i: 0 },
        { i: 1, name: "Dryland", removed: false, treasury: 100, form: "Monarchy", rural: 10, pollTax: 0.5 },
        { i: 2, name: "Wetland", removed: false, treasury: 100, form: "Monarchy", rural: 10, pollTax: 0.5 }
      ],
      cells: {
        i: [0, 1, 2, 3],
        h: [30, 30, 30, 30],
        g: [0, 1, 2, 3],
        c: [[1], [0], [3], [2]],
        p: [
          [0, 50],
          [1, 50],
          [10, 50],
          [11, 50]
        ],
        area: [1, 1, 1, 1],
        state: { 0: 1, 1: 1, 2: 2, 3: 2 }
      }
    } as unknown as PackedGraph;
    setIrrigationDevelopment(new Float32Array(4));
  });

  afterEach(() => {
    setMarketSettings({ harvestVariability: savedVariability });
    clearEconomyContext();
  });

  it("does nothing the second time it is called in the same simulation year", () => {
    expect(ClimateDisasters.settleAnnual(shocks(1))).toBe(true);
    const stageAfterFirst = worldContext.pack.states[1].droughtStage;
    expect(ClimateDisasters.settleAnnual(shocks(-1))).toBe(false);
    expect(worldContext.pack.states[1].droughtStage).toBe(stageAfterFirst);
  });

  it("cuts a bad year's harvest far more on dry land, names the cause and spends relief", () => {
    ClimateDisasters.settleAnnual(shocks(1));
    const factor = getHarvestWeatherFactor();
    const [dryland, wetland] = [worldContext.pack.states[1], worldContext.pack.states[2]];

    expect(factor[2]).toBeCloseTo(1 - 0.18 * Math.sqrt(0.99), 3);
    expect(factor[0]).toBeLessThan(factor[2]);
    expect(dryland.droughtStage).toBe("severe");
    expect(dryland.disasterLog?.[0]?.kind).toBe("drought");
    expect(dryland.lastReliefByMeans?.remission).toBeGreaterThan(0);
    expect(dryland.reliefRemissionCredit).toBe(dryland.lastReliefByMeans?.remission);
    // No more than the year's poll tax (0.5 a head × 10 people × 12 collections) can be forgone.
    expect(dryland.lastReliefByMeans?.remission).toBeLessThanOrEqual(60);
    expect(wetland.droughtStage).toBe("watch");
    expect(wetland.disasterLog?.[0]?.kind).toBe("wetHarvest");
    expect(wetland.lastReliefByMeans?.remission ?? 0).toBe(0);
    expect(wetland.treasury).toBe(100);
  });

  it("gives a good year a harvest above normal and no disaster", () => {
    ClimateDisasters.settleAnnual(shocks(-1));
    const factor = getHarvestWeatherFactor();
    expect(factor[0]).toBeGreaterThan(1);
    expect(factor[2]).toBeGreaterThan(1);
    expect(worldContext.pack.states[1].droughtStage).toBe("calm");
    expect(worldContext.pack.states[1].disasterLog ?? []).toHaveLength(0);
  });

  it("relief leaves the harvest alone; without towns or markets only the remission is granted", () => {
    worldContext.pack.states[1].form = "Anarchy";
    ClimateDisasters.settleAnnual(shocks(1));
    const harvest = getHarvestWeatherFactor()[0];
    const anarchy = worldContext.pack.states[1];
    expect(anarchy.lastReliefByMeans?.remission ?? 0).toBe(0);
    expect(anarchy.climateFoodStress).toBe(anarchy.droughtSeverity);

    clearEconomyContext();
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    setIrrigationDevelopment(new Float32Array(4));
    worldContext.pack.states[1] = {
      i: 1,
      name: "Dryland",
      removed: false,
      treasury: 2,
      form: "Monarchy",
      rural: 10,
      pollTax: 0.5
    } as never;
    ClimateDisasters.settleAnnual(shocks(1));
    const dryland = worldContext.pack.states[1];
    expect(getHarvestWeatherFactor()[0]).toBe(harvest);
    // No grain could be bought or alms placed, so the treasury is kept and the stress is not eased.
    expect(dryland.treasury).toBe(2);
    expect(dryland.lastDisasterRelief).toBe(0);
    expect(dryland.climateFoodStress).toBe(dryland.droughtSeverity);
    const credit = dryland.reliefRemissionCredit ?? 0;
    expect(credit).toBeGreaterThan(0);
    expect(takeReliefRemission(dryland, credit / 2)).toBeCloseTo(credit / 2, 2);
    expect(takeReliefRemission(dryland, credit)).toBeCloseTo(credit / 2, 2);
    expect(dryland.reliefRemissionCredit).toBe(0);
  });

  it("irrigation and a zero harvestVariability setting calm the swing", () => {
    setIrrigationDevelopment(new Float32Array([1, 1, 0, 0]));
    ClimateDisasters.settleAnnual(shocks(1));
    const irrigated = getHarvestWeatherFactor()[0];
    expect(irrigated).toBeGreaterThan(1 - 0.6 * 0.2 * 1.01);

    clearEconomyContext();
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    setIrrigationDevelopment(new Float32Array(4));
    setMarketSettings({ harvestVariability: 0 });
    ClimateDisasters.settleAnnual(shocks(2));
    expect([...getHarvestWeatherFactor()]).toEqual([1, 1, 1, 1]);
  });
});
