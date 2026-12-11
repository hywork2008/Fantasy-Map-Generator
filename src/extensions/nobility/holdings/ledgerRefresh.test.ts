import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearNobilityContext,
  ensureHoldingGovernance,
  getHoldingGovernance,
  getHoldingsLedger,
  initNobilityContext
} from "@/extensions/nobility/nobilityContext";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import { refreshStateHoldings } from "./ledgerRefresh";

describe("refreshStateHoldings (P1 ID preservation)", () => {
  let api: SimulationExtensionAPI;

  beforeEach(() => {
    const cells = Array.from({ length: 12 }, (_, id) => ({
      id,
      c: [id - 1, id + 1].filter(n => n >= 0 && n < 12),
      state: id < 11 ? 1 : 2,
      province: id < 6 ? 1 : 2,
      area: 10,
      pop: 40,
      burg: id === 0 ? 1 : 0,
      h: 30
    }));
    api = {
      worldContext: {
        options: { year: 1000, historicalPeriod: "highMedieval" },
        populationRate: 1000,
        urbanization: 1,
        distanceScale: 10,
        pack: {
          states: [
            { i: 0 },
            { i: 1, name: "France", culture: 1, capital: 1, form: "Monarchy", formName: "Kingdom" },
            { i: 2, name: "Albion", culture: 2, capital: 0, form: "Monarchy", formName: "Kingdom" }
          ],
          cultures: [{ i: 0 }, { i: 1, base: 2 }, { i: 2, base: 1 }],
          provinces: [{ i: 0 }, { i: 1, state: 1, name: "West", burg: 1 }, { i: 2, state: 1, name: "East", burg: 0 }],
          burgs: [{ i: 0 }, { i: 1, state: 1, name: "Paris", population: 10, cell: 0 }],
          cells: {
            i: new Uint16Array(cells.map(c => c.id)),
            c: cells.map(c => c.c),
            state: new Uint16Array(cells.map(c => c.state)),
            province: new Uint16Array(cells.map(c => c.province)),
            area: new Uint16Array(cells.map(c => c.area)),
            pop: new Float32Array(cells.map(c => c.pop)),
            burg: new Uint16Array(cells.map(c => c.burg)),
            h: new Uint8Array(cells.map(c => c.h))
          },
          characters: []
        }
      },
      simulationContext: {
        currentYear: 1000,
        currentMonth: 1,
        currentDay: 1,
        extensions: { nobility: {} }
      },
      isExtensionEnabled: () => true,
      events: new EventTarget()
    } as unknown as SimulationExtensionAPI;
    initNobilityContext(api);
  });

  afterEach(() => {
    clearNobilityContext();
  });

  it("keeps existing holding IDs across single-cell border changes in frenchTerritorial and englishHonour", () => {
    const frenchState = api.worldContext.pack.states[1];
    const englishState = api.worldContext.pack.states[2];

    refreshStateHoldings(frenchState, []);
    refreshStateHoldings(englishState, []);

    const beforeFrench = getHoldingsLedger().filter(h => h.stateId === 1 && h.retiredYear === undefined);
    const beforeEnglish = getHoldingsLedger().filter(h => h.stateId === 2 && h.retiredYear === undefined);
    const frenchCrownId = beforeFrench.find(h => h.holderKind === "crown")!.id;
    const frenchOtherIds = new Set(beforeFrench.map(h => h.id));
    const englishIds = new Set(beforeEnglish.map(h => h.id));

    // Cell 10 flips from state 1 to state 2.
    (api.worldContext.pack.cells.state as Uint16Array)[10] = 2;
    api.simulationContext.currentYear = 1001;

    refreshStateHoldings(frenchState, []);
    refreshStateHoldings(englishState, []);

    const afterFrench = getHoldingsLedger().filter(h => h.stateId === 1 && h.retiredYear === undefined);
    const afterEnglish = getHoldingsLedger().filter(h => h.stateId === 2 && h.retiredYear === undefined);

    expect(afterFrench.some(h => h.id === frenchCrownId)).toBe(true);
    expect(afterFrench.every(h => frenchOtherIds.has(h.id))).toBe(true);
    const afterEnglishIds = new Set(afterEnglish.map(h => h.id));
    for (const id of englishIds) expect(afterEnglishIds.has(id)).toBe(true);
    expect(afterEnglish.some(h => (h.shares ?? []).some(s => s.cellId === 10))).toBe(true);
  });

  it("redistributes holdings when historicalPeriod changes and prunes retired governance entries", () => {
    const frenchState = api.worldContext.pack.states[1];
    refreshStateHoldings(frenchState, []);
    const initialIds = new Set(
      getHoldingsLedger()
        .filter(h => h.stateId === 1)
        .map(h => h.id)
    );
    for (const id of initialIds) ensureHoldingGovernance(id);

    api.worldContext.options.historicalPeriod = "lateMedieval";
    api.simulationContext.currentYear = 1002;
    refreshStateHoldings(frenchState, []);

    const retired = getHoldingsLedger().filter(h => h.stateId === 1 && h.retiredYear === 1002);
    const active = getHoldingsLedger().filter(h => h.stateId === 1 && h.retiredYear === undefined);
    expect(retired).toHaveLength(initialIds.size);
    expect(active.every(h => !initialIds.has(h.id))).toBe(true);
    for (const id of initialIds) {
      expect(getHoldingGovernance(id)).toBeUndefined();
    }
  });
});
