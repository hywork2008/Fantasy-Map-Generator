import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JAPAN_ISLANDS_REGION } from "@/data/earthRegions";
import {
  clearEconomyContext,
  getMineralDeposits,
  getMineralDistricts,
  getMineralGeologicalProvinces,
  initEconomyContext,
  setMineralDeposits
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { ECONOMY_REGION_DATA } from "@/simulation/economyRegionData";
import {
  applyHistoricalOutputRatios,
  getGroundwaterPressureForCell,
  getMinedGoodName,
  HISTORICAL_1300_OUTPUT_TONS,
  isMineSuppliedGoodName,
  type MineralDeposit,
  MineralResources,
  migrateDepositYieldScales
} from "./mineralResources";

describe("MineralResourcesModule", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    const cells = Array.from({ length: 240 }, (_, i) => i);
    worldContext.seed = "mineral-phase-1";
    worldContext.pack = {
      cells: {
        i: cells,
        h: Uint8Array.from(cells, cell => [76, 61, 43, 32, 26][cell % 5]),
        r: Uint16Array.from(cells, cell => (cell % 5 === 4 ? 1 : 0))
      }
    } as unknown as PackedGraph;
  });

  afterEach(() => {
    clearEconomyContext();
  });

  it("is deterministic and independent of biome catalog changes", () => {
    MineralResources.generate();
    const initial = {
      provinces: structuredClone(getMineralGeologicalProvinces()),
      districts: structuredClone(getMineralDistricts()),
      deposits: structuredClone(getMineralDeposits())
    };

    worldContext.biomesData = { name: ["changed"], habitability: [0] } as typeof worldContext.biomesData;
    MineralResources.generate();

    expect(getMineralGeologicalProvinces()).toEqual(initial.provinces);
    expect(getMineralDistricts()).toEqual(initial.districts);
    expect(getMineralDeposits()).toEqual(initial.deposits);
  });

  it("sets copper and tin to iron and gold to silver at the 1300 output ratios, or keeps the draw (mineral-earth-composition.md §15)", () => {
    const capacity = (commodity: string) =>
      getMineralDeposits()
        .flatMap(deposit => deposit.yields)
        .filter(y => y.commodity === commodity)
        .reduce((sum, y) => sum + y.annualCapacityTons, 0);
    const history = HISTORICAL_1300_OUTPUT_TONS;
    MineralResources.generate();
    expect(capacity("copper")).toBeGreaterThan(0);
    expect(capacity("iron") / capacity("copper")).toBeCloseTo(history.iron / history.copper, 0);
    const shallowCopper = getMineralDeposits().filter(d => d.commodities.includes("copper") && d.depth !== "deep");
    expect(shallowCopper.length).toBeGreaterThan(0);
    for (const deposit of shallowCopper) expect(deposit.surveyEvidence).toContain("copperOxideOutcrop");

    worldContext.options.mineralDepositMode = "random";
    try {
      MineralResources.generate();
      expect(capacity("iron") / capacity("copper")).not.toBeCloseTo(history.iron / history.copper, 0);
    } finally {
      delete worldContext.options.mineralDepositMode;
    }

    const deposits = [
      { yields: [{ commodity: "silver", annualCapacityTons: 3, reserveTons: 600 }] },
      { yields: [{ commodity: "gold", annualCapacityTons: 0.2, reserveTons: 30 }] }
    ] as unknown as MineralDeposit[];
    applyHistoricalOutputRatios(deposits);
    const gold = deposits[1]!.yields[0]!;
    expect(3 / gold.annualCapacityTons).toBeCloseTo(history.silver / history.gold, 2);
    expect(gold.reserveTons / gold.annualCapacityTons).toBeCloseTo(150, 2);
  });

  it("maps extracted metals to Ore while excluding both Ore and Ingot from natural production", () => {
    expect(getMinedGoodName("iron")).toBe("iron ore");
    expect(getMinedGoodName("coal")).toBe("coal");
    expect(isMineSuppliedGoodName("Iron Ore")).toBe(true);
    expect(isMineSuppliedGoodName("Iron Ingot")).toBe(true);
    expect(isMineSuppliedGoodName("Coal")).toBe(true);
    expect(isMineSuppliedGoodName("Tools")).toBe(false);
  });

  it("supports the chromium, nickel, molybdenum, and silicon inputs needed for stainless steel", () => {
    for (const commodity of ["chromium", "nickel", "molybdenum", "silicon"] as const) {
      expect(getMinedGoodName(commodity)).toBe(`${commodity} ore`);
      expect(isMineSuppliedGoodName(`${commodity} ore`)).toBe(true);
      expect(isMineSuppliedGoodName(`${commodity} ingot`)).toBe(true);
    }
  });

  // docs/plan/electrolytic-industry-vertical-slice.md §3.2, same "bypasses smelting" shape as coal/
  // phosphate rock above.
  it("rescales a saved laterite's nickel and chromite's iron to their ores' grades once (iron-supply.md §26.23)", () => {
    const deposit = (type: "nickelLaterite" | "chromite", primary: "nickel" | "chromium", yields: number[][]) => ({
      i: 1,
      districtId: 1,
      cell: 0,
      type,
      primaryCommodity: primary,
      commodities: [primary, "iron" as const],
      yields: [
        { commodity: primary, annualCapacityTons: yields[0][0], reserveTons: yields[0][1] },
        { commodity: "iron" as const, annualCapacityTons: yields[1][0], reserveTons: yields[1][1] }
      ],
      richness: 4,
      depth: "shallow" as const,
      accessibility: 1,
      discovered: true,
      exhausted: false
    });
    setMineralDeposits([
      // Saved at the default shares: nickel and chromium primary (1), iron secondary (0.25).
      deposit("nickelLaterite", "nickel", [
        [64, 6400],
        [180, 18000]
      ]),
      deposit("chromite", "chromium", [
        [80, 8000],
        [180, 18000]
      ]),
      // Generated after the change: left alone.
      deposit("nickelLaterite", "nickel", [
        [8.96, 896],
        [180, 18000]
      ])
    ]);
    expect(migrateDepositYieldScales()).toBe(true);
    const [laterite, chromite, current] = getMineralDeposits();
    expect(laterite.yields.map(y => [y.annualCapacityTons, y.reserveTons])).toEqual([
      [8.96, 896],
      [180, 18000]
    ]);
    expect(chromite.yields.map(y => [y.annualCapacityTons, y.reserveTons])).toEqual([
      [80, 8000],
      [40.32, 4032]
    ]);
    expect(current.yields[0].annualCapacityTons).toBe(8.96);
    expect(migrateDepositYieldScales()).toBe(false);
  });

  it("maps bauxite to a directly mine-supplied Good, same as phosphate rock", () => {
    expect(getMinedGoodName("bauxite")).toBe("bauxite");
    expect(isMineSuppliedGoodName("Bauxite")).toBe(true);
  });

  // docs/plan/cinnabar-mercury-vertical-slice.md §3.2, same "bypasses smelting" shape as coal/
  // phosphate rock/bauxite above.
  it("maps cinnabar to a directly mine-supplied Good, same as bauxite", () => {
    expect(getMinedGoodName("cinnabar")).toBe("cinnabar");
    expect(isMineSuppliedGoodName("Cinnabar")).toBe(true);
  });

  // docs/plan/petroleum-and-internal-combustion-vertical-slice.md §3.2, same "bypasses smelting"
  // shape as coal/phosphate rock/bauxite/cinnabar above.
  it("maps crude oil to a directly mine-supplied Good, same as cinnabar", () => {
    expect(getMinedGoodName("crude oil")).toBe("crude oil");
    expect(isMineSuppliedGoodName("Crude Oil")).toBe(true);
  });

  // docs/plan/natural-gas-lng-power-generation.md §3.2, same "bypasses smelting" shape as crude
  // oil above — natural gas is crude oil's associated-commodity sibling in the same oilField
  // district.
  it("maps natural gas to a directly mine-supplied Good, same as crude oil", () => {
    expect(getMinedGoodName("natural gas")).toBe("natural gas");
    expect(isMineSuppliedGoodName("Natural Gas")).toBe(true);
  });

  it("derives greater groundwater pressure from rainfall and a river, without using it to relocate deposits", () => {
    const priorGrid = worldContext.grid;
    worldContext.pack.cells.g = Uint16Array.from([0, 1]);
    worldContext.pack.cells.r = Uint16Array.from([0, 1]);
    worldContext.grid = { cells: { prec: Uint8Array.from([15, 70]) } } as typeof worldContext.grid;

    try {
      expect(getGroundwaterPressureForCell(1)).toBeGreaterThan(getGroundwaterPressureForCell(0));
    } finally {
      worldContext.grid = priorGrid;
    }
  });

  it("keeps tin in granite or placer districts and primarily pairs silver with lead", () => {
    MineralResources.generate();
    const deposits = getMineralDeposits();
    const tinDeposits = deposits.filter(deposit => deposit.commodities.includes("tin"));
    const silverDeposits = deposits.filter(deposit => deposit.commodities.includes("silver"));

    expect(tinDeposits).not.toHaveLength(0);
    expect(tinDeposits.every(deposit => deposit.type === "graniteTin" || deposit.type === "placer")).toBe(true);
    expect(silverDeposits).not.toHaveLength(0);
    expect(silverDeposits.filter(deposit => deposit.commodities.includes("lead")).length).toBeGreaterThanOrEqual(
      Math.ceil(silverDeposits.length / 2)
    );
  });

  it("never classifies a province as volcanic without a real volcanic-tagged biome (old height+hash heuristic removed)", () => {
    // Same fixture as the top-level beforeEach: height cycles include 76 (>=75) on 1/5 of cells,
    // which the old independent hash-roll heuristic would sometimes tag "volcanic". cells.biomeCode
    // is absent here, so classifyProvince() now has no volcanic signal at all (docs/plan/
    // volcanic-biome-goods.md §3.1) and must never produce a "volcanic" province.
    MineralResources.generate();

    // The "volcanic" province entry always exists (PROVINCE_ORDER is a fixed list), but its
    // cell set must stay empty when no cell carries a real volcanic biome tag.
    expect(getMineralGeologicalProvinces().find(province => province.kind === "volcanic")?.cells).toEqual([]);
  });

  it("classifies a cell into the volcanic province from its real biome tag, independent of height", () => {
    const cells = Array.from({ length: 10 }, (_, i) => i);
    worldContext.seed = "volcano-tag-test";
    worldContext.pack = {
      cells: {
        i: cells,
        // Cell 0 is a low, non-mountain height (25) that would otherwise land in "basin"/"carbonate".
        h: Uint8Array.from(cells, cell => (cell === 0 ? 25 : [76, 61, 43, 32, 26][cell % 5])),
        r: Uint16Array.from(cells, () => 0),
        // Cell 0 = lavaField (code 1, tagged "volcanic"); every other cell = grassland (code 0).
        biomeCode: Uint8Array.from(cells, cell => (cell === 0 ? 1 : 0))
      }
    } as unknown as PackedGraph;
    worldContext.biomesData = {
      keys: ["grassland", "lavaField"],
      tags: [[], ["dry", "mountain", "volcanic"]]
    } as unknown as typeof worldContext.biomesData;

    MineralResources.generate();

    const volcanicProvince = getMineralGeologicalProvinces().find(province => province.kind === "volcanic");
    expect(volcanicProvince?.cells).toEqual([0]);
  });

  it("keeps scaling district count with land area well past the old 40-district cap", () => {
    // Regression for docs/plan/mineral-resource-circulation-fixes.md Fix 1: districtCount
    // used to be Math.min(40, ...), so any map with >4,400 land cells produced exactly 40
    // districts no matter how much larger it got.
    const largeCells = Array.from({ length: 20000 }, (_, i) => i);
    worldContext.pack = {
      cells: {
        i: largeCells,
        h: Uint8Array.from(largeCells, cell => [76, 61, 43, 32, 26][cell % 5]),
        r: Uint16Array.from(largeCells, cell => (cell % 5 === 4 ? 1 : 0))
      }
    } as unknown as PackedGraph;

    MineralResources.generate();

    expect(getMineralDistricts().length).toBeGreaterThan(40);
  });

  it("tops up iron-bearing deposits to the state-scaled Generation option without changing their geology", () => {
    const cells = Array.from({ length: 1000 }, (_, i) => i);
    worldContext.options.ironDepositsPerState = 0.8;
    worldContext.pack = {
      cells: {
        i: cells,
        h: Uint8Array.from(cells, cell => [76, 61, 43, 32, 26][cell % 5]),
        r: Uint16Array.from(cells, () => 0)
      },
      states: Array.from({ length: 11 }, (_, i) => ({ i, removed: false }))
    } as unknown as PackedGraph;

    MineralResources.generate();

    const ironDeposits = getMineralDeposits().filter(deposit => deposit.commodities.includes("iron"));
    expect(ironDeposits.length).toBeGreaterThanOrEqual(8);
    expect(
      ironDeposits.every(deposit => ["bandedIron", "skarn", "chromite", "nickelLaterite"].includes(deposit.type))
    ).toBe(true);
  });

  it("adds mines in iron-bearing rock until the States' ore meets the people's use (iron-price-europe-20261226.md §4)", () => {
    const { cells } = worldContext.pack;
    const saved = { rate: worldContext.populationRate, urbanization: worldContext.urbanization };
    // The upper half of the cells is claimed.
    cells.state = Uint16Array.from(cells.i, cell => (cell < 120 ? 0 : 1)) as typeof cells.state;
    const generate = (people: number) => {
      cells.pop = Float32Array.from(cells.i, () => people / cells.i.length / 1000) as typeof cells.pop;
      MineralResources.generate();
      return structuredClone(getMineralDeposits());
    };
    const known = (deposits: MineralDeposit[]) =>
      deposits
        .filter(deposit => deposit.depth !== "deep" && deposit.cell >= 120)
        .flatMap(deposit => deposit.yields)
        .reduce((sum, y) => (y.commodity === "iron" ? sum + y.annualCapacityTons : sum), 0);
    try {
      worldContext.populationRate = 1000;
      worldContext.urbanization = 1;
      const drawn = generate(0);
      const people = ((known(drawn) + 2000) / ECONOMY_REGION_DATA.europe1300.ironOreKgPerPerson!) * 1000;
      const topped = generate(people);
      const target = known(drawn) + 2000;
      expect(Math.abs(known(topped) - target)).toBeLessThanOrEqual(180);

      const key = (deposit: MineralDeposit) => `${deposit.type}:${deposit.cell}`;
      const before = new Set(drawn.map(key));
      const added = topped.filter(deposit => !before.has(key(deposit)));
      expect(added.length).toBeGreaterThan(2);
      const rocks = new Map(getMineralGeologicalProvinces().flatMap(p => p.cells.map(cell => [cell, p.kind])));
      for (const deposit of added.filter(d => d.type === "skarn")) expect(rocks.get(deposit.cell)).toBe("orogen");
      for (const deposit of added.filter(d => d.type === "bandedIron")) expect(rocks.get(deposit.cell)).toBe("shield");
      expect(new Set(topped.map(deposit => deposit.cell)).size).toBe(topped.length);

      // A map whose drawn iron is enough stays as drawn.
      expect(generate(1000).map(key)).toEqual(drawn.map(key));
    } finally {
      worldContext.populationRate = saved.rate;
      worldContext.urbanization = saved.urbanization;
    }
  });

  it("puts Japan's iron in its known sand districts alone, leaving the other metals as drawn (iron-production-japan.md §3)", () => {
    const { west, east, south, north } = JAPAN_ISLANDS_REGION;
    const [columns, rows] = [40, 40];
    const cells = Array.from({ length: columns * rows }, (_, i) => i);
    worldContext.graphWidth = columns;
    worldContext.graphHeight = rows;
    worldContext.mapCoordinates = {
      lonW: west,
      lonE: east,
      lonT: east - west,
      latS: south,
      latN: north,
      latT: north - south
    };
    worldContext.pack = {
      cells: {
        i: cells,
        h: Uint8Array.from(cells, cell => [76, 61, 43, 32, 26][cell % 5]),
        r: Uint16Array.from(cells, cell => (cell % 5 === 4 ? 1 : 0)),
        p: cells.map(cell => [(cell % columns) + 0.5, Math.floor(cell / columns) + 0.5])
      }
    } as unknown as PackedGraph;
    const otherMetals = () =>
      getMineralDeposits()
        .flatMap(({ cell, yields }) => yields.map(yieldInfo => ({ cell, ...yieldInfo })))
        .filter(({ commodity }) => commodity !== "iron");
    const options = worldContext.options;
    worldContext.options = { ...options, economyRegionProfile: "japanSengoku" } as typeof options;
    MineralResources.generate();
    const drawn = otherMetals();

    worldContext.options = { ...worldContext.options, earthRegion: { id: "japan-islands" } } as typeof options;
    MineralResources.generate();
    worldContext.options = options;

    const deposits = getMineralDeposits();
    const iron = deposits.filter(deposit => deposit.commodities.includes("iron"));
    expect(iron.length).toBeGreaterThan(5);
    expect(
      iron.every(({ type, surveyEvidence }) => type === "ironSand" && surveyEvidence?.[0] === "workedIronSand")
    ).toBe(true);
    expect(iron.reduce((sum, deposit) => sum + deposit.yields[0].annualCapacityTons, 0)).toBeCloseTo(
      ECONOMY_REGION_DATA.japanSengoku.ironSandOreTons ?? 0,
      0
    );
    // The volcanoes' sulfur moves to its real places too.
    const metals = (rows: typeof drawn) => rows.filter(({ commodity }) => commodity !== "sulfur");
    expect(metals(otherMetals())).toEqual(metals(drawn));
    expect(deposits.map(deposit => deposit.i)).toEqual(deposits.map((_, index) => index + 1));
    expect(getMineralDistricts().map(district => district.depositIds)).toEqual(deposits.map(deposit => [deposit.i]));
  });

  it("generates river iron sand downstream from a reachable primary iron deposit", () => {
    const cells = Array.from({ length: 50 }, (_, i) => i);
    worldContext.pack = {
      cells: {
        i: cells,
        h: Uint8Array.from(cells, () => 55),
        r: Uint16Array.from(cells, () => 1),
        c: cells.map(cell => [cell - 1, cell + 1].filter(neighbor => neighbor >= 0 && neighbor < cells.length))
      },
      rivers: [{ i: 1, cells }],
      states: Array.from({ length: 6 }, (_, i) => ({ i, removed: false }))
    } as unknown as PackedGraph;

    MineralResources.generate();

    const deposits = getMineralDeposits();
    const ironSand = deposits.filter(deposit => deposit.type === "ironSand");
    expect(ironSand).not.toHaveLength(0);
    expect(ironSand.every(deposit => deposit.surveyEvidence?.includes("riverIronSand"))).toBe(true);
    expect(
      ironSand.every(deposit =>
        deposits.some(source => source.i === deposit.secondarySourceDepositId && source.commodities.includes("iron"))
      )
    ).toBe(true);
  });
});
