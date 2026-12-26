import { describe, expect, it } from "vitest";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorRenderData } from "../renderDataTypes";
import { woodlandSpecies } from "./forestScene";

const square = (x: number, y: number, side: number): VectorPolygon => ({
  outer: [
    [x, y],
    [x + side, y],
    [x + side, y + side],
    [x, y + side]
  ],
  holes: []
});
const speciesOf = (regions: VectorPolygon[]) =>
  woodlandSpecies({
    seed: "woods",
    density: "standard",
    climate: {
      biome: "temperateDeciduousForest",
      temperatureC: 10,
      climateBiomeKey: "temperateDeciduousForest"
    },
    regions
  } as unknown as NonNullable<VectorRenderData["forest"]>);

describe("species sampled over the woodland", () => {
  it("samples small woods far apart as closely as one wood", () => {
    const count = speciesOf([square(-600, -600, 24), square(576, 576, 24), square(100, -300, 24)]).length;
    expect(count).toBeGreaterThan(300);
    expect(count).toBeLessThan(500);
  });

  it("does not miss a small wood beside a large one", () => {
    const large = square(0, 0, 1000);
    // Between the lines of the large wood's grid, whose points are about 50 m apart.
    expect(speciesOf([large, square(1210, 1210, 10)])).toHaveLength(speciesOf([large]).length + 1);
  });

  it("leaves out the clearings", () => {
    const clearing = square(10, 10, 80).outer;
    const count = speciesOf([{ outer: square(0, 0, 100).outer, holes: [clearing] }]).length;
    expect(count).toBeGreaterThan(300);
    expect(count).toBeLessThan(500);
  });
});
