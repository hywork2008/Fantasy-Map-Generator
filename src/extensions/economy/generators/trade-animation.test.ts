import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";

vi.mock("@/extensions/economy/renderers/draw-trade-animation", () => ({
  draw: vi.fn(),
  clear: vi.fn(),
  highlight: vi.fn(),
  clearHighlight: vi.fn()
}));

vi.mock("./markets-generator", () => ({
  Markets: {
    get: vi.fn((id: number) => {
      if (id === 1) return { centerBurgId: 1 };
      if (id === 2) return { centerBurgId: 2 };
      return undefined;
    })
  }
}));

import { clearEconomyContext, initEconomyContext } from "@/extensions/economy/economyContext";
import * as drawTrade from "@/extensions/economy/renderers/draw-trade-animation";
import { TradeAnimationModule } from "./trade-animation";

function makePack(
  cellRoutes: Record<number, Record<number, number>> = {},
  routeData: Array<{ i: number; group: "roads" | "trails" | "searoutes" }> = [],
  points: [number, number][] = [
    [0, 0],
    [10, 0],
    [20, 0],
    [30, 0]
  ],
  portCells: readonly number[] = []
) {
  return {
    cells: {
      h: [20, 20, 10, 10],
      burg: points.map((_, index) => index + 1),
      p: points,
      routes: cellRoutes
    },
    burgs: [
      null,
      ...points.map(([x, y], index) => ({
        i: index + 1,
        name: `Burg ${index}`,
        cell: index,
        x,
        y,
        port: portCells.includes(index) ? 1 : 0
      }))
    ],
    routes: routeData,
    deals: []
  };
}

let ta: TradeAnimationModule;
let layerIsOnMock: Mock<() => boolean>;

afterEach(() => {
  clearEconomyContext();
});

beforeEach(() => {
  initEconomyContext({ worldContext } as unknown as ExtensionAPI);
  vi.clearAllMocks();
  ta = new TradeAnimationModule();
  layerIsOnMock = vi.fn(() => true);
  ta.bind({
    draw: drawTrade.draw as Parameters<typeof ta.bind>[0]["draw"],
    clear: drawTrade.clear as Parameters<typeof ta.bind>[0]["clear"],
    isLayerOn: layerIsOnMock
  });
  worldContext.pack = makePack() as unknown as PackedGraph;
});

describe("findRoutePath", () => {
  it("returns null when a burg does not exist", () => {
    expect(ta.findRoutePath(1, 99)).toBeNull();
  });

  it("returns null when no route exists between the two cells", () => {
    expect(ta.findRoutePath(0, 3)).toBeNull();
  });

  it("returns points and a land segment when a roads route connects the burgs", () => {
    worldContext.pack = makePack({ 0: { 1: 0 }, 1: { 0: 0 } }, [{ i: 0, group: "roads" }]) as unknown as PackedGraph;
    const result = ta.findRoutePath(0, 1);
    expect(result).not.toBeNull();
    expect(result!.points).toHaveLength(2);
    expect(result!.segments).toHaveLength(1);
    expect(result!.segments[0].type).toBe("land");
  });

  it("prefers an all-water route before considering a shorter mixed route", () => {
    worldContext.pack = makePack(
      {
        0: { 1: 0, 2: 2 },
        1: { 0: 0, 3: 1 },
        2: { 0: 2, 3: 3 },
        3: { 1: 1, 2: 3 }
      },
      [
        { i: 0, group: "roads" },
        { i: 1, group: "roads" },
        { i: 2, group: "searoutes" },
        { i: 3, group: "searoutes" }
      ],
      [
        [0, 0],
        [15, 0],
        [0, 20],
        [30, 0]
      ],
      [0, 3]
    ) as unknown as PackedGraph;

    const result = ta.findRoutePath(0, 3);

    expect(result?.segments.map(segment => segment.type)).toEqual(["sea"]);
    expect(result?.points).toEqual([
      [0, 0],
      [0, 20],
      [30, 0]
    ]);
  });

  it("falls back to the fastest mixed route using travel days and port transfer time", () => {
    worldContext.pack = makePack(
      {
        0: { 1: 0, 2: 2 },
        1: { 0: 0, 3: 1 },
        2: { 0: 2, 3: 3 },
        3: { 1: 1, 2: 3 }
      },
      [
        { i: 0, group: "roads" },
        { i: 1, group: "roads" },
        { i: 2, group: "roads" },
        { i: 3, group: "searoutes" }
      ],
      [
        [0, 0],
        [100, 0],
        [10, 0],
        [200, 0]
      ],
      [2, 3]
    ) as unknown as PackedGraph;

    const result = ta.findRoutePath(0, 3);

    // 10km by land + 190km by sea + a two-day port transfer beats 200km by land.
    expect(result?.segments.map(segment => segment.type)).toEqual(["land", "sea"]);
    expect(result?.points).toEqual([
      [0, 0],
      [10, 0],
      [200, 0]
    ]);
  });

  it("prefers a paved road over a trail of the same length (economy-coupling-audit.md L8 stage 2)", () => {
    // Two equal-length two-hop paths from cell 0 to cell 3: via cell 1 on trails, via cell 2 on
    // roads. Only the surface differs, so the road has to win.
    worldContext.pack = makePack(
      {
        0: { 1: 0, 2: 2 },
        1: { 0: 0, 3: 1 },
        2: { 0: 2, 3: 3 },
        3: { 1: 1, 2: 3 }
      },
      [
        { i: 0, group: "trails" },
        { i: 1, group: "trails" },
        { i: 2, group: "roads" },
        { i: 3, group: "roads" }
      ],
      [
        [0, 0],
        [50, 50],
        [50, -50],
        [100, 0]
      ]
    ) as unknown as PackedGraph;

    const result = ta.findRoutePath(0, 3);

    expect(result?.points).toEqual([
      [0, 0],
      [50, -50],
      [100, 0]
    ]);
  });

  it("caches results for a (startCell, endCell) pair while the network stays the same", () => {
    worldContext.pack = makePack({ 0: { 1: 0 }, 1: { 0: 0 } }, [{ i: 0, group: "roads" }]) as unknown as PackedGraph;
    const first = ta.findRoutePath(0, 1);
    expect(first).not.toBeNull();
    expect(ta.findRoutePath(0, 1)).toBe(first);
  });

  it("searches again when a route has joined the network (reload-shipyards-and-routes-20261227.md)", () => {
    const pack = makePack({ 0: { 1: 0 }, 1: { 0: 0 } }, [{ i: 0, group: "roads" }]);
    worldContext.pack = pack as unknown as PackedGraph;
    expect(ta.findRoutePath(0, 2)).toBeNull();

    // As connectRoutes.ts adds one: into the same routes and links.
    pack.routes.push({ i: 1, group: "trails" });
    pack.cells.routes[1][2] = 1;
    pack.cells.routes[2] = { 1: 1 };
    expect(ta.findRoutePath(0, 2)).not.toBeNull();
  });

  it("clearRouteCache() forces the next call to recompute on the same network", () => {
    const pack = makePack({ 0: { 1: 0 }, 1: { 0: 0 } }, [{ i: 0, group: "roads" }]);
    worldContext.pack = pack as unknown as PackedGraph;
    expect(ta.findRoutePath(0, 1)).not.toBeNull();

    delete pack.cells.routes[0];
    expect(ta.findRoutePath(0, 1)).not.toBeNull();
    ta.clearRouteCache();
    expect(ta.findRoutePath(0, 1)).toBeNull();
  });

  it("uses a navigable river only in its downstream direction", () => {
    const pack = makePack({}, [], undefined, [0, 2]);
    pack.cells.r = [1, 1, 1, 0];
    pack.cells.fl = [100, 100, 100, 0];
    pack.cells.enclosure = [0, 0, 0, 0];
    (pack as { rivers?: unknown[] }).rivers = [{ i: 1, cells: [0, 1, 2] }];
    worldContext.pack = pack as unknown as PackedGraph;

    expect(ta.findRoutePath(0, 2)?.segments.map(segment => segment.type)).toEqual(["river"]);
    expect(ta.findRoutePath(2, 0)).toBeNull();
  });

  it("does not board a river at an unported burg", () => {
    const pack = makePack();
    pack.cells.r = [1, 1, 1, 0];
    pack.cells.fl = [100, 100, 100, 0];
    pack.cells.enclosure = [0, 0, 0, 0];
    (pack as { rivers?: unknown[] }).rivers = [{ i: 1, cells: [0, 1, 2] }];
    worldContext.pack = pack as unknown as PackedGraph;

    expect(ta.findRoutePath(0, 2)).toBeNull();
  });

  it("walks same-state land from a capital to its new village when no trail exists yet", () => {
    const pack = makePack(
      {},
      [],
      [
        [0, 0],
        [10, 0],
        [20, 0],
        [30, 0]
      ]
    );
    pack.cells.h = [25, 25, 25, 25];
    pack.cells.c = [[1], [0, 2], [1, 3], [2]];
    pack.cells.state = [1, 1, 1, 1];
    pack.cells.p = [
      [0, 0],
      [10, 0],
      [20, 0],
      [30, 0]
    ];
    worldContext.pack = pack as unknown as PackedGraph;
    worldContext.distanceScale = 1;

    const result = ta.findRoutePath(0, 3);
    expect(result).not.toBeNull();
    expect(result!.segments).toEqual([
      {
        type: "land",
        points: [
          [0, 0, 0],
          [10, 0, 1],
          [20, 0, 2],
          [30, 0, 3]
        ]
      }
    ]);
  });

  it("does not pioneer a wilderness path between different states", () => {
    const pack = makePack(
      {},
      [],
      [
        [0, 0],
        [10, 0],
        [20, 0],
        [30, 0]
      ]
    );
    pack.cells.h = [25, 25, 25, 25];
    pack.cells.c = [[1], [0, 2], [1, 3], [2]];
    pack.cells.state = [1, 1, 2, 2];
    worldContext.pack = pack as unknown as PackedGraph;

    expect(ta.findRoutePath(0, 3)).toBeNull();
  });

  it("does not invent a land path across open water", () => {
    const pack = makePack();
    pack.cells.h = [25, 10, 10, 25];
    pack.cells.c = [[1], [0, 2], [1, 3], [2]];
    worldContext.pack = pack as unknown as PackedGraph;

    expect(ta.findRoutePath(0, 3)).toBeNull();
  });
});
