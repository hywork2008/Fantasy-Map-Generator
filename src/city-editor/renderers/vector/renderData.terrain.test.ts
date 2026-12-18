// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { generateVectorTerrain } from "@/city-editor/generators/vector/generation/terrainGeneration";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { renderVectorDocument } from "./documentSvg";
import { vectorRenderData } from "./renderData";

describe("Terrain-mode 3D cliff subdivision and 2D contours/hachures (Phase T3)", () => {
  it.each(["deep-gorge", "coastal-pass", "escarpment-cliff"] as const)(
    "subdivides natural cliffs into rock-shaded 3D triangles and 2D hachures/index contours for %s",
    archetype => {
      const { document: doc } = generateVectorTerrain(undefined, {
        seed: `t3-${archetype}`,
        terrainGeneration: { archetype }
      });
      const data = vectorRenderData(doc);
      const count = Math.max(64, Math.min(384, Math.ceil(data.extentMeters / 4)));
      const baseVertexCount = (count + 1) * (count + 1);

      expect(data.terrain).toBeDefined();
      expect(data.terrain!.points.length).toBeGreaterThan(baseVertexCount);

      const colors = data.terrain!.colors ?? [];
      let hasRockVertex = false;
      for (let i = 0; i < colors.length; i += 3) {
        if (colors[i] < 0.72) {
          hasRockVertex = true;
          break;
        }
      }
      expect(hasRockVertex).toBe(true);

      expect(data.cliffHachures?.length).toBeGreaterThan(0);
      expect(data.cliffHachures!.length).toBeLessThanOrEqual(1200);
      const terrain = vectorTerrain(doc);
      for (const [start] of data.cliffHachures!) {
        expect(terrain.waterAt(start)).toBeNull();
      }

      expect(data.contourIntervalMeters).toBeDefined();
      expect(data.contours?.length).toBeGreaterThan(0);

      const svg = renderVectorDocument(doc);
      expect(svg.querySelector("[data-vector-contours]")).not.toBeNull();
      expect(svg.querySelectorAll("[data-vector-contour]").length).toBeGreaterThan(0);
      expect(svg.querySelectorAll('[data-vector-contour-index="true"]').length).toBeGreaterThan(0);
      expect(svg.querySelector("[data-vector-cliff-hachures]")).not.toBeNull();
    }
  );

  it("uses 2 m contour interval and avoids spurious cliff hachures on alluvial-plain", () => {
    const { document: doc } = generateVectorTerrain(undefined, {
      seed: "t3-plain",
      terrainGeneration: { archetype: "alluvial-plain" }
    });
    const data = vectorRenderData(doc);
    expect(data.contourIntervalMeters).toBe(2);
    expect(data.contours?.length).toBeGreaterThan(0);
    expect(data.cliffHachures).toBeUndefined();
  });

  it("caps refined natural cliff vertices on mountain-range below 300,000 points", () => {
    const { document: doc } = generateVectorTerrain(undefined, {
      seed: "t3-mountain-cap",
      terrainGeneration: { archetype: "mountain-range", reliefClass: "mountain", reliefScale: 1.5 }
    });
    const data = vectorRenderData(doc);
    expect(data.terrain).toBeDefined();
    expect(data.terrain!.points.length).toBeLessThan(300_000);
  });

  it.each(["coastal-pass", "lakeside"] as const)("omits contour points inside standing water for %s", archetype => {
    const { document: doc } = generateVectorTerrain(undefined, {
      seed: `t3-water-contours-${archetype}`,
      terrainGeneration: { archetype }
    });
    const data = vectorRenderData(doc);
    const terrain = vectorTerrain(doc);
    expect(data.contours?.length).toBeGreaterThan(0);
    for (const line of data.contours ?? []) {
      for (const pt of line.points) {
        expect(terrain.waterAt(pt)).toBeNull();
      }
    }
  });
});
