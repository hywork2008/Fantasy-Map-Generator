import { describe, expect, it } from "vitest";
import goth from "@/city-editor/data/fixtures/gothengsfeld-20261012.json";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { validateVectorLandUse } from "@/city-editor/generators/vector/landUse";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { vectorInputFromDescriptor } from "./input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "./pipeline";
import { vectorApproachBands } from "./suburbs";
import { wallClearanceBand } from "./wallGround";

const town = (biome: string, wall: "ellipse" | "polygon" | "round" = "ellipse", castle = false) => {
  const d = structuredClone(goth.descriptor) as unknown as BurgSiteDescriptor;
  d.biome = { ...(d.biome ?? { id: 0, name: biome, color: "#000" }), key: biome };
  return generateVectorSkeleton(vectorInputFromDescriptor(d), {
    ...DEFAULT_VECTOR_GENERATION,
    seed: "w1",
    wall,
    ...(castle ? { castle: { position: "auto", size: "auto", placement: "inner-wall" } as const } : {})
  }).document;
};
const areaOf = (regions: VectorPolygon[]) => regions.reduce((n, r) => n + regionArea(r), 0);

// docs/plan/ce-meshless-wall-clearance-ground.md
describe("the open ground before the walls", () => {
  it("keeps the clearance everywhere and goes round the wall's corners without teeth", () => {
    const doc = town("temperateDeciduousForest", "polygon"),
      line = samplePath(Object.values(doc.paths).find(p => p.role === "wall")!).map(s => s.point),
      clearances = vectorApproachBands(doc).bands.map(b => b.clearance),
      outline = regionBoolean(wallClearanceBand(doc), [], "union")
        .flatMap(r => [r.outer, ...r.holes].flat())
        .map(p => nearestOnPolyline(p, line).dist);
    expect(outline.length).toBeGreaterThan(50);
    expect(Math.min(...outline)).toBeGreaterThanOrEqual(Math.min(...clearances) - 0.3);
    // A square piece per side of the wall reached 1.4 times as far at a corner, before any widening.
    expect(Math.max(...outline)).toBeLessThan(Math.max(...clearances) * 1.25);
  });

  it("is grass of its own, drawn as one with the riverside meadow, with worn earth at the wall's foot", () => {
    const doc = town("temperateDeciduousForest"),
      zones = new Map(doc.environment!.landUse!.zones.map(z => [z.kind, z.regions]));
    expect(validateVectorLandUse(doc)).toEqual([]);
    expect(areaOf(zones.get("clearance")!)).toBeGreaterThan(areaOf(zones.get("trodden")!));
    const data = vectorRenderData(doc),
      meadow = data.surfaces.filter(s => s.pieceRole === "land-use-meadow");
    expect(meadow).toHaveLength(1);
    expect(areaOf(meadow[0].polygons)).toBeCloseTo(
      areaOf([...(zones.get("meadow") ?? []), ...zones.get("clearance")!]),
      3
    );
    // It runs on under the wall, its towers and a dry ditch, so it is drawn before them.
    const order = data.surfaces.map(s => (s.pieceRole?.startsWith("land-use") ? "land" : s.kind));
    expect(order.lastIndexOf("land")).toBeLessThan(order.indexOf("wall"));
    expect(data.grassland).toEqual({ meadow: meadow[0].polygons, trodden: zones.get("trodden") });
  });

  it("runs up to a castle on the wall, with no more worn earth at its foot than at the wall's", () => {
    const doc = town("temperateDeciduousForest", "round", true),
      castle = Object.values(doc.environment!.features).find(f => f.kind === "castle")!,
      ring = samplePath(Object.values(doc.paths).find(p => p.id === "auto-wall")!).map(s => s.point),
      zone = (kind: string) => doc.environment!.landUse!.zones.find(z => z.kind === kind)!.regions,
      // The ground reserved for the castle, beyond the town wall that runs along its front.
      front = regionBoolean([castle.boundary], [{ outer: ring, holes: [] }], "difference"),
      wornFar = regionBoolean(zone("trodden"), front, "intersection")
        .flatMap(r => r.outer)
        .map(p => nearestOnPolyline(p, [...ring, ring[0]]).dist);
    expect(areaOf(regionBoolean(zone("clearance"), front, "intersection"))).toBeGreaterThan(50);
    expect(wornFar.length).toBeGreaterThan(0);
    expect(Math.max(...wornFar)).toBeLessThan(6);
  });

  it("lies as barren as the land round it in a desert", () => {
    const data = vectorRenderData(town("hotDesert"));
    expect(data.surfaces.some(s => s.pieceRole === "land-use-meadow")).toBe(false);
    expect(data.grassland!.meadow).toEqual([]);
  });
});
