import { describe, expect, it } from "vitest";
import { allocateEuropeanHoldings, reconcileEuropeanHoldings } from "./allocateEuropean";
import { type AllocateGaelicInput, FEUDAL_REGIMES } from "./types";

const input: AllocateGaelicInput = {
  stateId: 1,
  period: "highMedieval",
  capitalCellId: 0,
  capitalBurgId: 1,
  provinces: [
    { id: 1, name: "West", seatBurgId: 1, seatCellId: 0 },
    { id: 2, name: "East", seatBurgId: 2, seatCellId: 7 }
  ],
  threatenedProvinceIds: [2],
  cells: Array.from({ length: 16 }, (_, id) => ({
    id,
    provinceId: id < 8 ? 1 : 2,
    areaKm2: 1000,
    ruralPeople: 50000,
    urbanPeople: id % 4 === 0 ? 10000 : 0,
    burgId: id % 4 === 0 ? id + 1 : 0,
    burgName: `Seat ${id}`,
    height: 30,
    neighborIds: [id - 1, id + 1].filter(n => n >= 0 && n < 16)
  }))
};
describe("population-based European holding ledgers", () => {
  it.each(FEUDAL_REGIMES.filter(r => r !== "gaelicProvincial"))(
    "accounts for every land right in %s without NPC creation",
    regime => {
      const holdings = allocateEuropeanHoldings(input, regime);
      const sums = new Map<number, number>();
      for (const h of holdings) {
        expect(h.holderCharacterId).toBeUndefined();
        for (const id of h.cellIds) sums.set(id, (sums.get(id) ?? 0) + 10000);
        for (const share of h.shares ?? []) sums.set(share.cellId, (sums.get(share.cellId) ?? 0) + share.basisPoints);
      }
      expect([...sums.values()]).toEqual(Array(16).fill(10000));
      expect(new Set(holdings.map(h => h.id)).size).toBe(holdings.length);
    }
  );
  it("keeps shires administrative and distributes English honours across multiple shires", () => {
    const holdings = allocateEuropeanHoldings(input, "englishHonour");
    expect(holdings.filter(h => h.office === "sheriff")).toHaveLength(2);
    expect(holdings.filter(h => h.dignity === "baron")).toHaveLength(Math.floor(840000 / 17500));
    expect(holdings.some(h => h.dignity && h.provinceIds.length > 1)).toBe(true);
  });
  it("does not turn Nordic odal land into French hereditary counties", () => {
    const holdings = allocateEuropeanHoldings(input, "nordicOfficer");
    expect(holdings.filter(h => h.office === "sysselman")).toHaveLength(2);
    expect(holdings.filter(h => h.holderKind === "odal").every(h => h.dignity === null)).toBe(true);
  });

  it("creates earlyMedieval German dukes, weighted English earls over barons, and continental barons", () => {
    const earlyGerman = allocateEuropeanHoldings(
      {
        ...input,
        period: "earlyMedieval",
        threatenedProvinceIds: [],
        cells: input.cells.map(c => ({ ...c, areaKm2: 2000 }))
      },
      "germanImmediate"
    );
    expect(earlyGerman.some(h => h.dignity === "duke")).toBe(true);

    const english = allocateEuropeanHoldings(input, "englishHonour");
    const earls = english.filter(h => h.dignity === "count");
    const barons = english.filter(h => h.dignity === "baron");
    expect(earls.length).toBeGreaterThan(0);
    expect(barons.length).toBeGreaterThan(0);
    const meanBp = (list: typeof english) =>
      list.reduce((sum, h) => sum + (h.shares ?? []).reduce((s, sh) => s + sh.basisPoints, 0), 0) / list.length;
    expect(meanBp(earls)).toBeGreaterThan(meanBp(barons) * 2);

    const french = allocateEuropeanHoldings(input, "frenchTerritorial");
    expect(french.some(h => h.dignity === "count")).toBe(true);
    expect(french.some(h => h.dignity === "baron")).toBe(true);
  });

  it.each(FEUDAL_REGIMES.filter(r => r !== "gaelicProvincial"))(
    "reconciles %s holdings in place on cell additions and losses without churning surviving IDs",
    regime => {
      const initial = allocateEuropeanHoldings(input, regime).map((h, idx) => ({
        ...h,
        holderCharacterId: h.holderKind === "character" ? 100 + idx : undefined
      }));
      const grownCells = [
        ...input.cells,
        {
          id: 16,
          provinceId: 2,
          areaKm2: 1000,
          ruralPeople: 50000,
          urbanPeople: 0,
          burgId: 0,
          burgName: "",
          height: 30,
          neighborIds: [15]
        },
        {
          id: 17,
          provinceId: 2,
          areaKm2: 1000,
          ruralPeople: 50000,
          urbanPeople: 0,
          burgId: 0,
          burgName: "",
          height: 30,
          neighborIds: []
        }
      ];
      // Remove cell 15 (keep 0..14) and add connected cell 16 + disconnected cell 17.
      const nextCells = grownCells
        .filter(c => c.id !== 15)
        .map(c => ({ ...c, neighborIds: c.neighborIds.filter(n => n !== 15) }));
      const nextInput: AllocateGaelicInput = { ...input, cells: nextCells };

      const result = reconcileEuropeanHoldings(nextInput, regime, initial, 1000);
      const sums = new Map<number, number>();
      for (const h of result.holdings) {
        for (const id of h.cellIds) sums.set(id, (sums.get(id) ?? 0) + 10000);
        for (const s of h.shares ?? []) sums.set(s.cellId, (sums.get(s.cellId) ?? 0) + s.basisPoints);
      }
      expect(sums.size).toBe(nextCells.length);
      for (const cell of nextCells) expect(sums.get(cell.id)).toBe(10000);

      // Surviving holdings keep their original IDs and holderCharacterId links.
      const survivingOldIds = new Set(initial.map(h => h.id));
      for (const id of result.retiredIds) survivingOldIds.delete(id);
      const resultIds = new Set(result.holdings.map(h => h.id));
      for (const keptId of survivingOldIds) {
        expect(resultIds.has(keptId)).toBe(true);
        const before = initial.find(h => h.id === keptId)!;
        const after = result.holdings.find(h => h.id === keptId)!;
        expect(after.holderCharacterId).toBe(before.holderCharacterId);
      }
      expect(new Set(result.holdings.map(h => h.id)).size).toBe(result.holdings.length);
    }
  );

  it("maintains balanced count/duke vs baron cadence on large continental states", () => {
    const gridW = 12;
    const gridH = 12;
    const largeCells = Array.from({ length: gridW * gridH }, (_, idx) => {
      const x = idx % gridW;
      const y = Math.floor(idx / gridW);
      const neighborIds: number[] = [];
      if (x > 0) neighborIds.push(idx - 1);
      if (x < gridW - 1) neighborIds.push(idx + 1);
      if (y > 0) neighborIds.push(idx - gridW);
      if (y < gridH - 1) neighborIds.push(idx + gridW);
      return {
        id: idx,
        provinceId: y < 6 ? 1 : 2,
        areaKm2: 4000,
        ruralPeople: 30_000,
        urbanPeople: idx === 0 ? 40_000 : 0,
        burgId: idx === 0 ? 1 : 0,
        burgName: idx === 0 ? "Capital" : "",
        height: 30,
        neighborIds
      };
    });
    const largeInput: AllocateGaelicInput = {
      stateId: 1,
      period: "highMedieval",
      capitalCellId: 0,
      capitalBurgId: 1,
      provinces: [
        { id: 1, name: "North", seatBurgId: 1, seatCellId: 0 },
        { id: 2, name: "South", seatBurgId: 0, seatCellId: 72 }
      ],
      cells: largeCells
    };
    const french = allocateEuropeanHoldings(largeInput, "frenchTerritorial");
    const counts = french.filter(h => h.dignity === "count").length;
    const barons = french.filter(h => h.dignity === "baron").length;
    expect(counts).toBeGreaterThan(2);
    expect(barons).toBeGreaterThan(0);
    expect(counts).toBeGreaterThanOrEqual(barons);

    const earlyGerman = allocateEuropeanHoldings({ ...largeInput, period: "earlyMedieval" }, "germanImmediate");
    const dukes = earlyGerman.filter(h => h.dignity === "duke").length;
    expect(dukes).toBeGreaterThan(2);
  });

  it("bounds border absorption on large territorial conquest and avoids bogus barons or duplicate abbeys", () => {
    const makeGrid = (cols: number, rows: number) =>
      Array.from({ length: cols * rows }, (_, idx) => {
        const x = idx % cols;
        const y = Math.floor(idx / cols);
        const neighborIds: number[] = [];
        if (x > 0) neighborIds.push(idx - 1);
        if (x < cols - 1) neighborIds.push(idx + 1);
        if (y > 0) neighborIds.push(idx - cols);
        if (y < rows - 1) neighborIds.push(idx + cols);
        return {
          id: idx,
          provinceId: x < 4 ? 1 : 2,
          areaKm2: 2000,
          ruralPeople: 25_000,
          urbanPeople: idx === 0 ? 20_000 : 0,
          burgId: idx === 0 ? 1 : 0,
          burgName: idx === 0 ? "Seat" : "",
          height: 30,
          neighborIds
        };
      });

    const initialCells = makeGrid(4, 4);
    const expandedCells = makeGrid(14, 14);
    const baseInput: AllocateGaelicInput = {
      stateId: 1,
      period: "highMedieval",
      capitalCellId: 0,
      capitalBurgId: 1,
      provinces: [
        { id: 1, name: "Old", seatBurgId: 1, seatCellId: 0 },
        { id: 2, name: "Conquered", seatBurgId: 0, seatCellId: 10 }
      ],
      cells: initialCells
    };
    const expandedInput: AllocateGaelicInput = { ...baseInput, cells: expandedCells };

    const frenchBefore = allocateEuropeanHoldings(baseInput, "frenchTerritorial");
    const frenchAfter = reconcileEuropeanHoldings(expandedInput, "frenchTerritorial", frenchBefore, 1000);
    expect(frenchAfter.holdings.length).toBeGreaterThan(frenchBefore.length + 5);
    expect(frenchAfter.holdings.filter(h => h.holderKind === "abbey")).toHaveLength(1);
    const maxCellsOnBorderHolding = Math.max(...frenchAfter.holdings.map(h => h.cellIds.length));
    expect(maxCellsOnBorderHolding).toBeLessThan(60);

    const nordicBefore = allocateEuropeanHoldings(baseInput, "nordicOfficer");
    const nordicAfter = reconcileEuropeanHoldings(expandedInput, "nordicOfficer", nordicBefore, 1000);
    expect(nordicAfter.holdings.filter(h => h.dignity === "baron")).toHaveLength(0);
    expect(nordicAfter.holdings.filter(h => h.holderKind === "abbey")).toHaveLength(1);

    const englishBefore = allocateEuropeanHoldings(baseInput, "englishHonour");
    const englishAfter = reconcileEuropeanHoldings(expandedInput, "englishHonour", englishBefore, 1000);
    const englishEarlsBefore = englishBefore.filter(h => h.dignity === "count").length;
    const englishEarlsAfter = englishAfter.holdings.filter(h => h.dignity === "count").length;
    expect(englishEarlsAfter).toBeGreaterThan(englishEarlsBefore);
  });
});
