import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import {
  clearEconomyContext,
  getOrCreateFaunaStockTable,
  initEconomyContext,
  setFishingWorkers,
  setGoods,
  setHouseholdTextileWorkers,
  setHuntingWorkers,
  setHusbandryWorkers,
  setMarketCellColumn,
  setMarkets,
  setViticultureWorkers
} from "@/extensions/economy/economyContext";
import type { WorldContext } from "@/extensions/hostCore";
import type { ExtensionAPI } from "@/extensions/hostTypes";
import { resolveStaticLandUseInputs } from "@/generators/landUse";
import { clearanceLabor } from "@/generators/landUseActivities";
import {
  IRON_TOOLS_TECHNOLOGY_ID,
  resetTechnologyProgress,
  setTechnologyProgressForTests
} from "@/generators/technologyProgress";
import {
  calculateFoodPotential,
  calculateSettlementDevelopmentPotential,
  DevelopmentPotentialModule,
  PASTURE_ANNUAL_EXPANSION,
  resolveAgTechStockByCell
} from "./developmentPotential";
import { Goods } from "./goods-generator";
import { calculateDesiredPastureAreaHectares } from "./husbandry";

function createWorld(): WorldContext {
  return {
    populationRate: 1000,
    biomesData: { habitability: [0, 80, 80] },
    pack: {
      cells: {
        i: new Uint16Array([0, 1, 2]),
        h: new Uint8Array([10, 30, 30]),
        biomeCode: new Uint8Array([0, 1, 2]),
        area: new Float32Array([1, 1, 1]),
        r: new Uint16Array([0, 1, 0]),
        conf: new Uint16Array([0, 0, 0]),
        fl: new Uint16Array([0, 100, 0]),
        harbor: new Uint8Array([0, 0, 1]),
        routes: { 1: { 2: 1 }, 2: { 1: 1, 0: 2 } },
        capacity: new Float32Array([0, 12, 12]),
        pop: new Float32Array([0, 1, 11])
      },
      burgs: [
        { cell: 0 },
        {
          i: 1,
          cell: 2,
          port: 1,
          plaza: 1,
          population: 2,
          demographics: { capacity: 3, children: 0, maleAdults: 1, femaleAdults: 1, elders: 0 }
        }
      ]
    }
  } as unknown as WorldContext;
}

describe("development potential", () => {
  it("derives food potential from environment, not cell population or carrying capacity", () => {
    const world = createWorld();
    const before = calculateFoodPotential(world);

    world.pack.cells.pop[1] = 999;
    world.pack.cells.capacity[1] = 0;
    const after = calculateFoodPotential(world);

    expect(before[0]).toBe(0);
    expect(before[1]).toBeGreaterThan(0);
    expect(after).toEqual(before);
  });

  it("rewards route access, ports, and mineral resources when scoring settlement development", () => {
    const potential = calculateSettlementDevelopmentPotential(createWorld(), [
      { cell: 1, richness: 6, exhausted: false },
      { cell: 2, richness: 50, exhausted: true }
    ]);

    expect(potential[0]).toBe(0);
    expect(potential[1]).toBeGreaterThan(10);
    expect(potential[2]).toBeGreaterThan(potential[1] - 6);
  });

  it("keeps non-agricultural settlements viable but lowers their development ceiling", () => {
    const world = createWorld();
    const baseline = calculateSettlementDevelopmentPotential(world, []);
    world.pack.cells.subsistenceCapacity = new Float32Array([0, 12, 3]);

    const potential = calculateSettlementDevelopmentPotential(world, []);

    expect(potential[2]).toBeGreaterThan(0);
    expect(potential[2]).toBeLessThan(baseline[2]);
  });
});

describe("farm tool stock by cell", () => {
  afterEach(() => clearEconomyContext());

  it("spares the fields of a people without iron tools the shortfall (iron-distribution.md §5 J-1.8 option T1)", () => {
    onTestFinished(() => resetTechnologyProgress());
    const world = createWorld();
    (world.pack.cells as unknown as { state: Uint16Array }).state = new Uint16Array([0, 1, 2]);
    initEconomyContext({ worldContext: world, simulationContext: { extensions: {} } } as unknown as ExtensionAPI);
    setMarkets([{ i: 1, centerBurgId: 1, color: "#111", goods: {}, agTechStock: 0.6 }] as never);
    setMarketCellColumn(new Uint16Array([1, 1, 1]));
    const row = (ownerId: number, stage: "locked" | "known" | "diffused") => ({
      technologyId: IRON_TOOLS_TECHNOLOGY_ID,
      scope: "state" as const,
      ownerId,
      stage,
      diffusion: 0
    });
    setTechnologyProgressForTests([row(1, "locked"), row(2, "known")]);

    const stock = resolveAgTechStockByCell(3);
    // No state follows the period (all), locked bears none of the 0.4 shortfall, known a tenth of it.
    expect(stock[0]).toBeCloseTo(0.6, 6);
    expect(stock[1]).toBeCloseTo(1, 6);
    expect(stock[2]).toBeCloseTo(1 - 0.4 * 0.1, 6);
  });
});

describe("rural occupation labor in clearance planning", () => {
  afterEach(() => clearEconomyContext());

  it("moves pasture gradually toward the demand-based herd plan without removing animals", () => {
    const world = createWorld();
    world.options = {} as WorldContext["options"];
    world.grid = { cells: {} } as WorldContext["grid"];
    world.distanceScale = 10;
    world.biomesData.tags = [[], ["grassland"], ["grassland"]];
    world.pack.landUse = {
      cells: {
        1: { allocatedAreaHa: 0, diagnostics: ["resolved-livestock-land"], patches: [{ kind: "pasture", areaHa: 600 }] }
      }
    } as never;
    initEconomyContext({ worldContext: world, simulationContext: { extensions: {} } } as unknown as ExtensionAPI);
    setGoods([Goods.getDefaultGood("Cattle")!]);
    const stock = getOrCreateFaunaStockTable()!;
    stock["1:Cattle"] = { young: 10, breeding: 40, old: 10 };
    const module = new DevelopmentPotentialModule();
    // biome-ignore lint/complexity/useLiteralKeys: Exercise the private planning boundary without exposing a public API.
    const conditions = module["getAgriculturalConditions"](world);
    // The plan follows the herd target, not the sixty recorded cattle; one quarter of the gap closes a year.
    const planned = calculateDesiredPastureAreaHectares(world, 1, true);
    expect(planned).not.toBeCloseTo(600);
    expect(conditions.landUseByCell![1].livestock?.grazingAreaHa).toBeCloseTo(
      600 + (planned - 600) * PASTURE_ANNUAL_EXPANSION
    );
    expect(stock["1:Cattle"]).toEqual({ young: 10, breeding: 40, old: 10 });
  });

  it.each([1, 1000])("preserves available clearance labor at populationRate %s", populationRate => {
    const world = createWorld();
    world.populationRate = populationRate;
    world.grid = { cells: {} } as WorldContext["grid"];
    world.options = {} as WorldContext["options"];
    world.pack.cells.maleAdults = new Float32Array([0, 50 / populationRate, 0]);
    world.pack.cells.femaleAdults = new Float32Array([0, 50 / populationRate, 0]);
    initEconomyContext({ worldContext: world, simulationContext: { extensions: {} } } as unknown as ExtensionAPI);
    const setters = [
      setHuntingWorkers,
      setFishingWorkers,
      setViticultureWorkers,
      setHusbandryWorkers,
      setHouseholdTextileWorkers
    ];
    setters.forEach((set, index) => {
      set(new Float32Array([0, index + 1, 0]));
    });
    const module = new DevelopmentPotentialModule();
    // biome-ignore lint/complexity/useLiteralKeys: Exercise the private planning boundary without exposing a public API.
    const conditions = module["getAgriculturalConditions"](world);
    const input = resolveStaticLandUseInputs(world).find(input => input.id === 1)!;
    input.workforce = conditions.landUseByCell![1].workforce;

    // Fifteen real workers use 2,100 days; 100 residents can still spare a 10% clearance crew.
    expect(input.workforce!.otherOccupationDays).toBe(2100);
    expect(clearanceLabor(input)).toBeCloseTo(10, 5);

    // Fully occupied residents cannot also clear land.
    setHusbandryWorkers(new Float32Array([0, 100, 0]));
    // biome-ignore lint/complexity/useLiteralKeys: Exercise the private planning boundary without exposing a public API.
    input.workforce = module["getAgriculturalConditions"](world).landUseByCell![1].workforce;
    expect(clearanceLabor(input)).toBe(0);
  });
});
