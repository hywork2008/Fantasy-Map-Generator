import { afterEach, describe, expect, it } from "vitest";
import {
  clearEconomyContext,
  getAcademyKnowledgeStocks,
  getGreatLibraryProjects,
  getGuildKnowledgeStocks,
  getMarkets,
  initEconomyContext,
  setAcademyKnowledgeStocks,
  setGoods,
  setGreatLibraryProjects,
  setGuildKnowledgeStocks,
  setMarkets
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import {
  applyConquestDisruption,
  applyConquestPhysicalLoot,
  CONQUEST_BASE_LOOT_SHARE,
  CONQUEST_CONFISCATE_FRACTION,
  getConquestLootShare
} from "./conquestDisruption";
import { recordGoodFlow } from "./goodsBalanceLedger";
import type { GreatLibraryProject } from "./greatLibraryTypes";
import { getLivestockLotLedger } from "./livestockLots";
import type { Market } from "./marketTypes";

describe("applyConquestDisruption()", () => {
  afterEach(() => clearEconomyContext());

  it("disrupts both guild and academy stocks for the Burg when economy context is ready", () => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.pack = {} as unknown as PackedGraph;
    setGuildKnowledgeStocks([{ burgId: 1, domain: "metallurgy", stock: 0.8, treasury: 0 }]);
    setAcademyKnowledgeStocks([{ burgId: 1, domain: "administration", stock: 0.6 }]);

    applyConquestDisruption(1);

    expect(getGuildKnowledgeStocks()[0].stock).toBeLessThan(0.8);
    expect(getAcademyKnowledgeStocks()[0].stock).toBeLessThan(0.6);
  });

  it("is a no-op when economy's context has not been initialized (e.g. a Nobility unit test)", () => {
    expect(() => applyConquestDisruption(1)).not.toThrow();
  });

  describe("Great Library disruption (docs/plan/great-library.md §征服・占領)", () => {
    // Marker plumbing (docs/plan/great-library.md PR3.5/PR6) is exercised by
    // src/services/mapMarkerApi.test.ts; here it only needs to not throw.
    const api = {
      worldContext,
      createMapMarker: () => null,
      updateMapMarker: () => false,
      requestWebglRender: () => {}
    } as unknown as ExtensionAPI;

    function project(overrides: Partial<GreatLibraryProject>): GreatLibraryProject {
      return {
        id: 1,
        stateId: 1,
        burgId: 1,
        status: "building",
        phase: "structure",
        progress: 6,
        startedYear: 490,
        totalSpent: 100,
        endowment: 0,
        name: "Test Great Library",
        ...overrides
      };
    }

    it("cuts a building project's progress to 30%, keeping it alive on a non-ruin roll", () => {
      initEconomyContext(api);
      worldContext.pack = {} as unknown as PackedGraph;
      worldContext.options = { year: 500 };
      // id=1, year=500 lands above the 0.40 ruin threshold (see greatLibrary.ts's conquestRuinRoll).
      setGreatLibraryProjects([project({ id: 1, status: "building", progress: 6 })]);

      applyConquestDisruption(1);

      const result = getGreatLibraryProjects()[0];
      expect(result.status).toBe("building");
      expect(result.progress).toBeCloseTo(1.8, 4); // 6 * 0.3
    });

    it("can ruin a building project outright, zeroing its endowment", () => {
      initEconomyContext(api);
      worldContext.pack = {} as unknown as PackedGraph;
      worldContext.options = { year: 500 };
      // id=2, year=500 lands below the 0.40 ruin threshold.
      setGreatLibraryProjects([project({ id: 2, status: "building", progress: 6 })]);

      applyConquestDisruption(1);

      const result = getGreatLibraryProjects()[0];
      expect(result.status).toBe("ruined");
      expect(result.ruinedYear).toBe(500);
      expect(result.endowment).toBe(0);
    });

    it("cuts a completed project's endowment to 40%, and can ruin it outright", () => {
      initEconomyContext(api);
      worldContext.pack = {} as unknown as PackedGraph;
      worldContext.options = { year: 500 };
      // id=2, year=500 lands below the 0.25 completed-ruin threshold.
      setGreatLibraryProjects([project({ id: 2, status: "completed", endowment: 0.5, completedYear: 480 })]);

      applyConquestDisruption(1);

      const result = getGreatLibraryProjects()[0];
      expect(result.status).toBe("ruined");
      expect(result.endowment).toBe(0);
    });

    it("drops a planning project outright — no name/investment to disrupt", () => {
      initEconomyContext(api);
      worldContext.pack = {} as unknown as PackedGraph;
      worldContext.options = { year: 500 };
      setGreatLibraryProjects([project({ status: "planning", progress: 0 })]);

      applyConquestDisruption(1);

      expect(getGreatLibraryProjects()).toHaveLength(0);
    });

    it("only touches projects sited at the conquered Burg", () => {
      initEconomyContext(api);
      worldContext.pack = {} as unknown as PackedGraph;
      worldContext.options = { year: 500 };
      setGreatLibraryProjects([project({ id: 1, burgId: 2, status: "building", progress: 6 })]);

      applyConquestDisruption(1); // conquers Burg 1, not Burg 2

      expect(getGreatLibraryProjects()[0].progress).toBe(6);
    });

    it("leaves an already-ruined project untouched", () => {
      initEconomyContext(api);
      worldContext.pack = {} as unknown as PackedGraph;
      worldContext.options = { year: 500 };
      setGreatLibraryProjects([project({ status: "ruined", ruinedYear: 400, progress: 6 })]);

      applyConquestDisruption(1);

      expect(getGreatLibraryProjects()[0]).toEqual(project({ status: "ruined", ruinedYear: 400, progress: 6 }));
    });
  });

  describe("physical loot (docs/plan/economy-coupling-audit.md L9-c)", () => {
    it("shrinks loot share as occupying discipline rises", () => {
      expect(getConquestLootShare(1)).toBeCloseTo(CONQUEST_BASE_LOOT_SHARE, 4);
      expect(getConquestLootShare(1.5)).toBeLessThan(getConquestLootShare(1));
      expect(getConquestLootShare(0)).toBeCloseTo(CONQUEST_BASE_LOOT_SHARE, 4);
    });

    it("confiscates burg treasury to the conqueror and destroys the rest of the taken share", () => {
      initEconomyContext({ worldContext } as unknown as ExtensionAPI);
      const burg = { i: 1, state: 2, treasury: 100 } as PackedGraph["burgs"][number];
      const conqueror = { i: 2, treasury: 10 };
      worldContext.pack = {
        burgs: [{ i: 0 }, burg],
        states: [{ i: 0 }, { i: 1 }, conqueror]
      } as unknown as PackedGraph;
      setMarkets([]);
      setGoods([]);

      applyConquestDisruption(1);

      const share = CONQUEST_BASE_LOOT_SHARE;
      const confiscated = 100 * share * CONQUEST_CONFISCATE_FRACTION;
      const destroyed = 100 * share * (1 - CONQUEST_CONFISCATE_FRACTION);
      expect(burg.treasury).toBeCloseTo(100 - confiscated - destroyed, 6);
      expect(conqueror.treasury).toBeCloseTo(10 + confiscated, 6);
    });

    it("sacks the market-center stock and credits its confiscated value to the conqueror", () => {
      initEconomyContext({ worldContext } as unknown as ExtensionAPI);
      const burg = { i: 1, state: 2, treasury: 0 } as PackedGraph["burgs"][number];
      const conqueror = { i: 2, treasury: 0 };
      worldContext.pack = {
        burgs: [{ i: 0 }, burg],
        states: [{ i: 0 }, { i: 1 }, conqueror]
      } as unknown as PackedGraph;
      setGoods([{ i: 1, name: "Cloth", value: 4, tags: [], unit: "bolt", icon: "", color: "" }]);
      const market: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#000",
        goods: { 1: { stock: 20, price: 5 } }
      };
      setMarkets([market]);

      applyConquestDisruption(1);

      const taken = 20 * CONQUEST_BASE_LOOT_SHARE;
      expect(getMarkets()[0].goods[1].stock).toBeCloseTo(20 - taken, 6);
      expect(conqueror.treasury).toBeCloseTo(taken * CONQUEST_CONFISCATE_FRACTION * 5, 6);
    });

    it("ends looted live lots without creating a second herd for monetized confiscation", () => {
      initEconomyContext({
        worldContext,
        simulationContext: { currentYear: 1300, currentMonth: 1, extensions: {} }
      } as unknown as ExtensionAPI);
      worldContext.pack = {
        burgs: [{ i: 0 }, { i: 1, state: 2 }],
        states: [{ i: 0 }, { i: 1 }, { i: 2, treasury: 0 }]
      } as unknown as PackedGraph;
      setGoods([{ i: 1, name: "Pig", value: 5, tags: ["liveAnimal", "food"] }] as never);
      setMarkets([{ i: 1, centerBurgId: 1, goods: { 1: { stock: 20, price: 5 } } }] as never);
      recordGoodFlow({
        direction: "source",
        category: "ruralHarvest",
        goodId: 1,
        units: 20,
        marketId: 1,
        livestockSourceCellId: 7,
        livestockCohorts: { young: 0, breeding: 20, old: 0 }
      });
      applyConquestPhysicalLoot(1);
      const ledger = getLivestockLotLedger()!;
      expect(Object.values(ledger.lots).reduce((sum, lot) => sum + lot.heads, 0)).toBe(13);
      expect(Object.values(ledger.lots).every(lot => lot.status === "market" && lot.sourceCellId === 7)).toBe(true);
      expect(Object.values(ledger.exits).reduce((sum, row) => sum + (row.theft ?? 0), 0)).toBe(7);
      expect(worldContext.pack.states[2].treasury).toBe(21);
    });

    it("sacks less of the treasury when the occupying army is well led", () => {
      initEconomyContext({ worldContext } as unknown as ExtensionAPI);
      const burg = { i: 1, state: 2, treasury: 100 } as PackedGraph["burgs"][number];
      worldContext.pack = {
        burgs: [{ i: 0 }, burg],
        states: [{ i: 0 }, { i: 1 }, { i: 2, treasury: 0 }]
      } as unknown as PackedGraph;
      setMarkets([]);
      setGoods([]);

      applyConquestDisruption(1, { disciplineMultiplier: 2 });

      expect(burg.treasury).toBeGreaterThan(100 - 100 * CONQUEST_BASE_LOOT_SHARE);
    });
  });
});
