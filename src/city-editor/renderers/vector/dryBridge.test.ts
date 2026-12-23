/** Bridges over a ditch or a valley (docs/plan/ce-meshless-dry-bridge.md §6). */
import { Box3 } from "three";
import { describe, expect, it } from "vitest";
import segovia from "@/city-editor/data/references/castles/alcazar-segovia.json";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import { createDryBridge } from "@/city3d/three/bridgeMeshes";
import { vectorRenderData } from "./renderData";

const path = (id: string, role: VectorPath["role"], points: Point[], halfWidth: number): VectorPath => ({
  id,
  revision: 0,
  role,
  origin: "manual",
  editPolicy: "editable",
  source: curveSource(points, "polyline", false),
  width: { leftMeters: halfWidth, rightMeters: halfWidth, stations: [] }
});

/** A road along x over a ditch 10 m wide and `depth` deep, on level ground at 0 m, bridged from -8 to 8. */
function ditched(depth: number, deckMeters: [number, number] = [0.2, 1]): VectorCityDocument {
  const doc = createVectorDocument("dry-bridge", 400);
  doc.paths.road = path(
    "road",
    "road",
    [
      [-50, 0],
      [50, 0]
    ],
    2
  );
  doc.environment = {
    features: {},
    hidden: [],
    relief: {
      version: 1,
      source: "settings",
      seed: 1,
      parts: [{ kind: "offset", id: "level", meters: 0 }],
      earthworks: [
        {
          kind: "ditch",
          id: "ditch",
          line: [
            [0, -40],
            [0, 40]
          ],
          closed: false,
          widthMeters: 10,
          floorWidthMeters: 6,
          floorMeters: -depth
        }
      ]
    }
  };
  doc.connections.bridges.dry = {
    id: "dry",
    roadPathId: "road",
    from: { pathId: "road", segmentId: "segment:0", t: 0.42 },
    to: { pathId: "road", segmentId: "segment:0", t: 0.58 },
    deckMeters,
    structure: "stone",
    dryLandingMeters: 1,
    editPolicy: "editable"
  };
  return doc;
}

describe("a dry bridge", () => {
  it("spans a ditch, and no river", () => {
    expect(validateVectorDocument(ditched(5))).toEqual([]);
    expect(validateVectorDocument(ditched(5, [0, 3]))).toEqual(["bridge:dry:bridge-grade"]);
    const wet = ditched(5);
    wet.paths.river = path(
      "river",
      "river",
      [
        [0, -40],
        [0, 40]
      ],
      3
    );
    expect(validateVectorDocument(wet)).toEqual(["bridge:dry:bridge-dry-river"]);
    const both = ditched(5);
    both.connections.bridges.dry.riverAnchor = { pathId: "road", segmentId: "segment:0", t: 0.5 };
    expect(validateVectorDocument(both)).toEqual(["bridge:dry:bridge-reference"]);
  });

  it("carries its road at its own heights over ground left as it lies, its piers down in the lowest of it", () => {
    const doc = ditched(5),
      terrain = vectorTerrain(doc),
      data = vectorRenderData(doc),
      owner = data.structures!.find(s => s.owner === "dry")!;
    expect(terrain.heightAt([0, 0])).toBeCloseTo(-5, 6);
    expect(terrain.heightAt([-9, 0])).toBeCloseTo(0, 6);
    for (const [x, level] of [
      [-7, 0.25],
      [0, 0.6],
      [7, 0.95]
    ]) {
      expect(terrain.roadLevelAt([x, 0])).toBeCloseTo(level, 6);
      expect(data.reliefRoads!.streets.roadAt([x, 0])).toBeCloseTo(level, 6);
    }
    expect(data.surfaces.filter(s => s.kind === "bridge").map(s => s.id)).toEqual(["dry"]);
    const model = createDryBridge(owner.bridgeSite!, owner.dryBridge!),
      box = new Box3().setFromObject(model.group);
    expect(box.min.y).toBeLessThan(-5);
    // The parapet stands 0.95 m over the deck's higher end.
    expect(box.max.y).toBeGreaterThan(1.8);
    expect(box.max.y).toBeLessThan(2.1);
    model.dispose();
  });

  it("is left out, and says so, where the ground was raised under it", () => {
    const data = vectorRenderData(ditched(1));
    expect(data.warnings).toContain("dry-bridge-low:dry");
    expect(data.surfaces.some(s => s.kind === "bridge")).toBe(false);
    expect(data.structures!.some(s => s.owner === "dry")).toBe(false);
  });

  it("joins the Alcazar of Segovia to its esplanade over open arches", () => {
    const doc = structuredClone(segovia) as unknown as VectorCityDocument,
      [bridge] = vectorTerrain(doc).dryBridges;
    expect(bridge.deckMeters).toEqual([977, 977]);
    expect(bridge.deckMeters[0] - bridge.lowestMeters).toBeGreaterThan(10);
    expect(
      vectorTerrain(doc).roadLevelAt([(bridge.from[0] + bridge.to[0]) / 2, (bridge.from[1] + bridge.to[1]) / 2])
    ).toBe(977);
  });
});
