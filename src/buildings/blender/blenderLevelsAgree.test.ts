import { describe, expect, it } from "vitest";
import type { BlenderModelData } from "./blenderModel";

// The levels of a Blender model differ in polygons, not in shape: a town that switches quality must keep its skyline,
// and its feet must stay on the ground. CE no longer compares heights (docs/plan/ce-building-height-from-model.md).
const SKYLINE_METERS = 0.1;
const files = import.meta.glob<BlenderModelData>("./models/*.json", { eager: true, import: "default" });
const pairs = Object.keys(files)
  .filter(path => path.endsWith(".low.json"))
  .map(
    path => [path.replace(/^.*\/(.*)\.low\.json$/, "$1"), files[path], files[path.replace(".low.", ".high.")]] as const
  )
  // A bundle of parts (rear-works-parts) is not one model; its parts are placed and stretched by the game.
  .filter(([, low, high]) => high && low.bounds);

describe("Blender models with one plan at both levels keep one height", () => {
  it("has level pairs to compare", () => expect(pairs.length).toBeGreaterThan(5));
  it.each(pairs)("%s", (_, low, high) => {
    const plan = (d: BlenderModelData) => [d.bounds.min[0], d.bounds.min[2], d.bounds.max[0], d.bounds.max[2]];
    // Levels with different plans are drawn at their saved level; one plan must mean one height.
    if (plan(low).some((v, i) => Math.abs(v - plan(high)[i]) > 1e-4)) return;
    expect(Math.abs(low.bounds.max[1] - high.bounds.max[1])).toBeLessThanOrEqual(SKYLINE_METERS);
    expect(Math.abs(low.bounds.min[1] - high.bounds.min[1])).toBeLessThanOrEqual(0.01);
  });
});
