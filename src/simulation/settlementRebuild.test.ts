// @vitest-environment node
import { expect, it } from "vitest";
import { buildSettlementIdMap, captureSettlements, type SettlementPack } from "./settlementRebuild";

/** A strip of 6 cells at x = 0..5, y = 0. */
function pack(
  burgs: { i: number; cell: number; state: number }[],
  states: { i: number; capital: number }[],
  provinces: { i: number; center: number }[],
  cellState: number[],
  cellProvince: number[]
): SettlementPack & { burgs: { i: number; cell: number; state: number; x: number; y: number }[] } {
  const burgRecords = burgs.map(b => ({ ...b, x: b.cell, y: 0 }));
  const cellBurg = new Array(6).fill(0);
  for (const b of burgRecords) cellBurg[b.cell] = b.i;
  return {
    burgs: [0, ...burgRecords],
    states: [{ i: 0 }, ...states.map(s => ({ ...s }))],
    provinces: [0, ...provinces.map(p => ({ ...p }))],
    cells: { burg: cellBurg, state: cellState, province: cellProvince, p: [] }
  } as never;
}

it("maps a locked town by its record, a town on the same cell as its successor, and a moved one by place only", () => {
  const old = pack(
    [
      { i: 1, cell: 0, state: 1 },
      { i: 2, cell: 2, state: 1 },
      { i: 3, cell: 4, state: 1 }
    ],
    [{ i: 1, capital: 1 }],
    [],
    [1, 1, 1, 1, 1, 1],
    [0, 0, 0, 0, 0, 0]
  );
  const before = captureSettlements(old);
  const locked = old.burgs[3] as { i: number };
  // After: the locked town 3 is now 1; a new town 2 sits on cell 2; no town on cell 0, the nearest is cell 2's.
  locked.i = 1;
  const after = pack(
    [
      { i: 2, cell: 2, state: 1 },
      { i: 3, cell: 5, state: 1 }
    ],
    [{ i: 1, capital: 1 }],
    [],
    [1, 1, 1, 1, 1, 1],
    [0, 0, 0, 0, 0, 0]
  );
  after.burgs[1] = locked as never;
  after.burgs[2] = { i: 2, cell: 2, state: 1, x: 2, y: 0 };
  after.burgs[3] = { i: 3, cell: 5, state: 1, x: 5, y: 0 };
  (after.cells.burg as number[]).splice(0, 6, 0, 0, 2, 0, 1, 3);

  const ids = buildSettlementIdMap(before, after);
  expect(ids.burgs.territory).toEqual({ 1: 2, 2: 2, 3: 1 });
  expect(ids.burgs.successor).toEqual({ 2: 2, 3: 1 });
});

it("gives a State that two old States fall in to the one that held its capital's cell", () => {
  const old = pack(
    [
      { i: 1, cell: 0, state: 1 },
      { i: 2, cell: 3, state: 2 }
    ],
    [
      { i: 1, capital: 1 },
      { i: 2, capital: 2 }
    ],
    [
      { i: 1, center: 0 },
      { i: 2, center: 3 }
    ],
    [1, 1, 1, 2, 2, 2],
    [1, 1, 1, 2, 2, 2]
  );
  const before = captureSettlements(old);
  // After: one State over all cells with its capital on cell 3 (old State 2's); one province centred on cell 1.
  const after = pack(
    [
      { i: 1, cell: 0, state: 1 },
      { i: 2, cell: 3, state: 1 }
    ],
    [{ i: 1, capital: 2 }],
    [{ i: 1, center: 1 }],
    [1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1]
  );

  const ids = buildSettlementIdMap(before, after);
  expect(ids.states.territory).toEqual({ 1: 1, 2: 1 });
  expect(ids.states.successor).toEqual({ 2: 1 });
  expect(ids.provinces.territory).toEqual({ 1: 1, 2: 1 });
  expect(ids.provinces.successor).toEqual({ 1: 1 });
});
