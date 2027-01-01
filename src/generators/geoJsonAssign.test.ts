import { describe, expect, it } from "vitest";
import type { ImportArea, ImportTown, PolygonRings } from "@/types/geoJsonImport";
import type { PackedGraph } from "@/types/PackedGraph";
import { assignAreas, buildStateImport, DEFAULT_STATE_IMPORT_OPTIONS, fillUnassigned } from "./geoJsonAssign";
import { projectParts } from "./geoJsonProjection";

const plain = { mode: "fit-bounds", kmPerPixel: 1, toMap: (x: number, y: number): [number, number] => [x, y] } as const;
const STEP = 10;

/** A map drawn with characters, a cell of 10 × 10 px (1 px = 1 km) each: `~` sea, `o` lake, the rest land. */
function createPack(rows: string[]): PackedGraph {
  const width = rows[0].length;
  const chars = rows.join("");
  const at = (x: number, y: number) => (x >= 0 && x < width && y >= 0 && y < rows.length ? y * width + x : -1);
  const c = [...chars].map((_, i) => {
    const [x, y] = [i % width, Math.floor(i / width)];
    return [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].filter(cell => cell >= 0);
  });
  const kind = (i: number) => (chars[i] === "~" || chars[i] === "o" ? chars[i] : "#");
  const f = new Uint16Array(chars.length);
  const features: unknown[] = [0];
  for (let start = 0; start < chars.length; start++) {
    if (f[start]) continue;
    const id = features.length;
    const stack = [start];
    f[start] = id;
    let cells = 0;
    for (let cell = stack.pop(); cell !== undefined; cell = stack.pop()) {
      cells++;
      for (const next of c[cell]) {
        if (f[next] || kind(next) !== kind(start)) continue;
        f[next] = id;
        stack.push(next);
      }
    }
    features.push({ i: id, type: { "~": "ocean", o: "lake", "#": "island" }[kind(start)], cells });
  }
  return {
    cells: {
      i: Uint32Array.from(chars, (_, i) => i),
      c,
      p: [...chars].map((_, i) => [(i % width) * STEP + 5, Math.floor(i / width) * STEP + 5]),
      h: Uint8Array.from(chars, (_, i) => (kind(i) === "#" ? 30 : 10)),
      f,
      haven: Uint32Array.from(chars, (_, i) => (kind(i) === "#" ? (c[i].find(n => kind(n) !== "#") ?? 0) : 0))
    },
    features
  } as unknown as PackedGraph;
}

/** A rectangle given in cells. */
const box = (x: number, y: number, w: number, h: number): PolygonRings => {
  const [x0, y0, x1, y1] = [x, y, x + w, y + h].map(value => value * STEP);
  return [
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0]
    ]
  ];
};
const area = (polygons: PolygonRings[], priority?: number): ImportArea => ({
  parts: projectParts(polygons, plain),
  priority
});
/** Owners as rows of digits, water as on the map. */
const draw = (owner: Uint16Array, rows: string[]) =>
  rows.map((row, y) => [...row].map((char, x) => (char === "#" ? owner[y * row.length + x] : char)).join(""));
const center = (x: number, y: number): [number, number] => [x * STEP + 5, y * STEP + 5];

function build(rows: string[], states: ImportArea[], towns: ImportTown[] = [], options = {}) {
  const map = { pack: createPack(rows), width: rows[0].length * STEP, height: rows.length * STEP, kmPerPixel: 1 };
  const result = buildStateImport(map, states, towns, { ...DEFAULT_STATE_IMPORT_OPTIONS, ...options });
  return { ...result, drawn: draw(result.owner, rows) };
}

describe("assignAreas", () => {
  const rows = ["######", "######", "~~####"];
  const pack = createPack(rows);

  it("gives overlaps to the smaller part, so an exclave of a large realm survives", () => {
    const realm = area([box(0, 0, 4, 3), box(5, 0, 1, 1)]);
    const neighbour = area([box(3, 0, 3, 3)]);
    expect(draw(assignAreas(pack, [realm, neighbour]), rows)).toEqual(["111221", "111222", "~~1222"]);
  });

  it("puts the priority before the size and keeps cells it may not own", () => {
    const large = area([box(0, 0, 6, 3)], 1);
    const small = area([box(0, 0, 2, 1)]);
    expect(draw(assignAreas(pack, [large, small]), rows)[0]).toBe("111111");
    // A province keeps to the cells of its state, here the left half.
    expect(
      draw(
        assignAreas(pack, [large, small], cell => cell % 6 < 3),
        rows
      )[1]
    ).toBe("111000");
  });
});

describe("fillUnassigned", () => {
  const rows = ["######~##", "######~##", "~~~~~~~~~", "#~~~~~~~~"];
  const left = area([box(0, 0, 2, 2)]);

  it("spreads over its own landmass up to the distance and never across a strait", () => {
    const pack = createPack(rows);
    const owner = assignAreas(pack, [left]);
    const fill = { ...DEFAULT_STATE_IMPORT_OPTIONS.fill, maxCoastFillKm: 30, fillIsolatedIslands: false };
    fillUnassigned(pack, [left], owner, 1, fill);
    expect(draw(owner, rows)).toEqual(["111110~00", "111110~00", "~~~~~~~~~", "0~~~~~~~~"]);
  });

  it("gives an unreached island to the nearest polygon within the distance", () => {
    const pack = createPack(rows);
    const owner = assignAreas(pack, [left]);
    const fill = { ...DEFAULT_STATE_IMPORT_OPTIONS.fill, maxCoastFillKm: 10, maxIslandFillKm: 20 };
    fillUnassigned(pack, [left], owner, 1, fill);
    // The island below is 15 km from the polygon, the one on the right 55 km.
    expect(draw(owner, rows)).toEqual(["111000~00", "111000~00", "~~~~~~~~~", "1~~~~~~~~"]);
  });

  it("leaves everything as it is in neutral mode", () => {
    expect(build(rows, [left], [], { fill: { ...DEFAULT_STATE_IMPORT_OPTIONS.fill, mode: "neutral" } })).toMatchObject({
      drawn: ["110000~00", "110000~00", "~~~~~~~~~", "0~~~~~~~~"],
      uncovered: 13,
      unclaimed: 13
    });
  });
});

describe("buildStateImport towns", () => {
  // Cell 0 is land: a haven of 0 means no water beside the cell.
  const rows = ["########", "~#####o#", "~#######"];
  const whole = area([box(0, 0, 8, 3)]);

  it("moves a town at sea, or a port inland, to the sea shore and not to a pond", () => {
    const { towns, townIssues } = build(
      rows,
      [whole],
      [{ point: [3, 12] }, { point: center(5, 1), port: true }, { point: center(5, 2) }]
    );
    expect(townIssues).toEqual([]);
    expect(towns).toMatchObject([
      { cell: 0, x: 5, y: 5, port: 0 },
      { cell: 9, port: 2, x: 15, y: 15, movedKm: 40 },
      { cell: 21, x: 55, y: 25, movedKm: 0 }
    ]);
  });

  it("gives one cell to one town, the larger first, and reports those it cannot place", () => {
    const narrow = ["##~~~~~~~~", "~~~~~~~~~~"];
    const { towns, townIssues } = build(
      narrow,
      [area([box(0, 0, 2, 1)])],
      [
        { point: center(0, 0), population: 100 },
        { point: [7, 7], population: 900 },
        { point: [2, 2], population: 10 },
        { point: [95, 15] },
        { point: [-1, 5] }
      ]
    );
    expect(towns.map(({ town, cell }) => [town, cell])).toEqual([
      [0, 1],
      [1, 0]
    ]);
    expect(towns[1]).toMatchObject({ x: 7, y: 7 });
    expect(new Map(townIssues.map(({ town, issue }) => [town, issue]))).toEqual(
      new Map([
        [2, "cell-occupied"],
        [3, "off-land"],
        [4, "outside-map"]
      ])
    );
  });

  it("reports a port without a shore and places the town", () => {
    const { towns, townIssues } = build(["###", "###"], [], [{ point: [5, 5], port: true }]);
    expect(towns).toMatchObject([{ cell: 0, port: 0 }]);
    expect(townIssues).toEqual([{ town: 0, issue: "no-shore" }]);
  });
});

describe("buildStateImport states", () => {
  const rows = ["########", "########"];
  const left = area([box(0, 0, 4, 2)]);
  const right = area([box(4, 0, 4, 2)]);

  it("keeps a capital in its state: moved there if near, else its cell is claimed", () => {
    const near = build(rows, [left, right], [{ point: center(4, 0), area: 0, capital: true }]);
    expect(near.towns[0].cell).toBe(3);
    expect(near.centers[0]).toBe(3);
    expect(near.drawn).toEqual(["11112222", "11112222"]);

    const far = build(rows, [left, right], [{ point: center(7, 0), area: 0, capital: true }], { maxBurgSnapKm: 20 });
    expect(far.towns[0].cell).toBe(7);
    expect(far.drawn).toEqual(["11112221", "11112222"]);
  });

  it("takes one capital for a state and makes the others ordinary towns", () => {
    const capital = { area: 0, capital: true };
    const { capitals, towns, townIssues } = build(
      rows,
      [left],
      [
        { point: center(0, 0), ...capital, population: 5 },
        { point: center(1, 0), ...capital, population: 9 },
        { point: center(2, 0), ...capital }
      ]
    );
    expect(capitals).toEqual([1]);
    expect(towns.map(town => town.capital)).toEqual([false, true, false]);
    expect(townIssues).toEqual([
      { town: 0, issue: "duplicate-capital" },
      { town: 2, issue: "duplicate-capital" }
    ]);
  });

  it("saves a state too small for any cell, by its capital or the middle of its polygon", () => {
    const speck = (x: number, y: number) => area([box(x + 0.1, y + 0.1, 0.2, 0.2)]);
    const states = [left, speck(6, 0), speck(1, 1), area([box(20, 20, 1, 1)])];
    const towns = [{ point: center(7, 1), area: 1, capital: true }];
    const saved = build(rows, states, towns);
    expect(saved.drawn).toEqual(["11111111", "13111112"]);
    expect(saved.areaIssues).toEqual([{ area: 3, issue: "no-cells" }]);
    expect(saved.centers).toMatchObject({ 1: 15, 2: 9, 3: -1 });
    const unsaved = build(rows, states, towns, { ensureCapitalCell: false });
    expect(unsaved.drawn).toEqual(["11111111", "11111111"]);
    expect(unsaved.capitals[1]).toBe(-1);
    expect(unsaved.areaIssues.map(({ area }) => area)).toEqual([1, 2, 3]);
  });

  it("leaves out states below the least size and lets the neighbours fill their land", () => {
    const corner = area([box(7, 1, 1, 1)]);
    const wide = area([box(4, 0, 3, 2), box(7, 0, 1, 1)]);
    const { drawn, areaIssues, towns } = build(
      rows,
      [left, wide, corner],
      [{ point: center(7, 1), area: 2, capital: true }],
      { minStateCells: 2 }
    );
    expect(drawn).toEqual(["11112222", "11112222"]);
    expect(areaIssues).toEqual([{ area: 2, issue: "below-min-cells" }]);
    expect(towns).toMatchObject([{ cell: 15, capital: false }]);
  });
});
