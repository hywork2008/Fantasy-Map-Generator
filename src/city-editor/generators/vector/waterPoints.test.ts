import { expect, it } from "vitest";
import { type DomesticWaterSite, layoutDomesticWater } from "@/city-editor/generators/domesticWater";
import type { PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { shownWaterPoints } from "./waterPoints";

const open: DomesticWaterSite = {
  inFrame: () => true,
  hitsWater: () => false,
  hitsRoutes: () => false,
  hitsBlocked: () => false,
  buildingsIn: () => [],
  hitsLanes: () => false,
  farmsIn: () => [],
  claim: () => {},
  hitsMoat: () => false,
  hitsFixedRoads: () => false
};
const square = (x: number): Point[] => [
  [x - 10, -10],
  [x + 10, -10],
  [x + 10, 10],
  [x - 10, 10]
];
const street: Point[] = [
  [-50, 8],
  [700, 8]
];
/** Six blocks along one street and a plaza, with water for six hundred buildings. */
const layout = (wellsOnly: boolean) =>
  layoutDomesticWater(
    open,
    [{ points: street, widthMeters: 2 }],
    600,
    {
      blocks: [1, 2, 3, 4, 5, 6].map(i => ({ polygon: square(i * 100), farm: false, outskirts: false })),
      plazas: [{ center: [0, 0], sizeMeters: 30 }],
      springs: []
    },
    { wellsOnly }
  );
const kinds = (points: { kind: string }[]) => [...new Set(points.map(p => p.kind))].sort();

it("digs wells alone where the town's region had no cisterns or basins", () => {
  expect(kinds(layout(false))).toEqual(["cistern", "publicBasin", "well"]);
  expect(kinds(layout(true))).toEqual(["well"]);
  expect(layout(true)).toHaveLength(layout(false).length);
});

it("shows the cisterns and basins of a saved Japanese town as wells, and a European town's as they are", () => {
  const saved = (plotFabric: PlotFabric) =>
    ({ urban: { settings: { plotFabric }, wells: layout(false) } }) as unknown as VectorCityDocument;
  const japanese = saved("jp-castle-town"),
    shown = shownWaterPoints(japanese);
  expect(kinds(shown)).toEqual(["well"]);
  expect(new Set(shown.map(w => w.radius)).size).toBe(1);
  expect(shown.map(w => w.center)).toEqual(japanese.urban!.wells!.map(w => w.center));
  expect(kinds(japanese.urban!.wells!)).toEqual(["cistern", "publicBasin", "well"]);
  expect(kinds(shownWaterPoints(saved("burgage")))).toEqual(["cistern", "publicBasin", "well"]);
});
