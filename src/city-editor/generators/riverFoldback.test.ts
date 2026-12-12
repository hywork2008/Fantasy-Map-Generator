import { expect, it } from "vitest";
import { createGridDocument } from "./document";
import { generateStageOnDocument } from "./generation/previews";
import { defaultGenerationSettings } from "./generation/settings";

it("does not fold a generated river back through v105 and v106", () => {
  const input = createGridDocument({
    size: "small",
    grid: "evolution",
    seed: "962ux8",
    patchParams: { nPatches: 15, relaxCount: 4, relaxPasses: 3 }
  });
  const settings = defaultGenerationSettings();
  settings.config = {
    ...settings.config,
    coast: "none",
    rivers: ["beside", "greatBend"],
    relief: true,
    features: { walls: false, citadel: true, plaza: true, temple: true, port: false, shanty: false },
    wall: { envelope: "auto", coast: "auto", line: "auto" },
    layout: "auto"
  };
  settings.layout = "organic";
  settings.walledAreaShare = 1;
  settings.historicalPeriod = "ageOfExploration";

  const city = generateStageOnDocument(input, settings, "11ak2my", 2)!;
  const river = city.featureGroups.find(group => group.id === "gc:river-1");
  expect(river?.kind).toBe("river");
  if (river?.kind !== "river") return;
  expect(new Set(river.vertices).size).toBe(river.vertices.length);
  expect(river.vertices).not.toContain("v106");
  // The river no longer passes v105 at all; it must still never turn back on itself.
  const points = river.vertices.map(id => city.mesh.vertices[id].point);
  for (let i = 2; i < points.length; i++) {
    const [a, b, c] = [points[i - 2], points[i - 1], points[i]];
    const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
    const turn = Math.acos(dot / Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.hypot(c[0] - b[0], c[1] - b[1]));
    expect((turn * 180) / Math.PI, river.vertices[i - 1]).toBeLessThan(120);
  }
});
