import { describe, expect, it } from "vitest";
import type { BlenderModelData } from "./blenderModel";

// A generated facility is sized and its height saved from its Low model, then drawn at the viewer's quality; CE's
// meshless 3D draws a plain box where the drawn model's height differs from the saved one by over 1 cm
// (vector/scene/placedModels.ts, `model-height-mismatch`). So the two levels of a Blender model must share one envelope.
const files = import.meta.glob<BlenderModelData>("./models/*.json", { eager: true, import: "default" });
const pairs = Object.keys(files)
  .filter(path => path.endsWith(".low.json"))
  .map(
    path => [path.replace(/^.*\/(.*)\.low\.json$/, "$1"), files[path], files[path.replace(".low.", ".high.")]] as const
  )
  .filter(([, , high]) => high);

describe("Blender models with one plan at both levels keep one height", () => {
  it("has level pairs to compare", () => expect(pairs.length).toBeGreaterThan(5));
  it.each(pairs)("%s", (_, low, high) => {
    const plan = (d: BlenderModelData) => [d.bounds.min[0], d.bounds.min[2], d.bounds.max[0], d.bounds.max[2]];
    // Levels with different plans are drawn at their saved level; one plan must mean one height.
    if (plan(low).some((v, i) => Math.abs(v - plan(high)[i]) > 1e-4)) return;
    expect(Math.abs(low.bounds.max[1] - high.bounds.max[1])).toBeLessThanOrEqual(0.01);
    expect(Math.abs(low.bounds.min[1] - high.bounds.min[1])).toBeLessThanOrEqual(0.01);
  });
});
