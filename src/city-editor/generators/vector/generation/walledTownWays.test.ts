import { describe, expect, it } from "vitest";
import { createGridDocument } from "@/city-editor/generators/document";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import type { WallShape } from "@/city-editor/types/generation";
import type { ElevationPreset } from "@/city-editor/types/generationSettings";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { CASTLE_POSTERN_ID, isCastlePostern } from "./castleIds";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";

/** The skeleton of a walled medieval city on one bank of a gently winding river. */
function town(
  seed: string,
  population: number,
  wallShape: WallShape,
  elevationPreset: ElevationPreset,
  citadel = false,
  port?: "earlyMedieval"
) {
  const base = defaultGenerationSettings(),
    settings = {
      ...base,
      historicalPeriod: port ?? ("lateMedieval" as const),
      facilityLayout: "population" as const,
      plotFabric: "burgage" as const,
      population: defaultPopulationSettings(population),
      settlementGroup: "city" as const,
      elevationPreset,
      wallShape,
      config: {
        ...base.config,
        rivers: ["through" as const],
        riverForms: ["gentle" as const],
        layout: "organic" as const,
        features: { ...base.config.features, walls: true, plaza: true, temple: true, citadel, port: !!port }
      }
    },
    input = { seed, settings, frame: createGridDocument({ size: "medium", grid: "voronoi" }).frame, lotOccupancy: 1 },
    request = vectorCityRequest(input, defaultVectorCityChoices(input), () => {
      throw new Error("editor input expected");
    });
  if (request.task.kind !== "city") throw new Error("city expected");
  return dispatchVectorGeneration(request.source, { kind: "skeleton", settings: request.task.settings }).document;
}

/** The roads joined, node by node, to the road `from`. */
function joinedTo(doc: VectorCityDocument, from: string): Set<string> {
  const reached = new Set([from]);
  for (let grown = true; grown; ) {
    grown = false;
    for (const node of Object.values(doc.connections.nodes)) {
      const roads = node.anchors.map(a => a.pathId).filter(id => doc.paths[id]?.role === "road");
      if (!roads.some(id => reached.has(id))) continue;
      for (const id of roads)
        if (!reached.has(id)) {
          reached.add(id);
          grown = true;
        }
    }
  }
  return reached;
}

describe("ways through a closed town wall (docs/plan/ce-meshless-walled-city-medieval-fixes.md §3.3, §3.5)", () => {
  // sw-25: the river's bridge is the town's own. sw-37: an approach ends across the river and leads on over it.
  it.each([
    ["sw-25", 6000, "organic", "slope", false],
    ["sw-37", 6000, "polygon", "slope", true]
  ] as const)(
    "joins the bridge outside the wall to the town through a gate (%s)",
    (seed, population, shape, ground, far) => {
      const doc = town(seed, population, shape, ground),
        wall = doc.paths["auto-wall"],
        ring = samplePath(wall).map(s => s.point),
        bridge = Object.values(doc.connections.bridges)[0],
        joined = joinedTo(doc, bridge.roadPathId);
      expect(pathIsClosed(wall)).toBe(true);
      expect(pointInPolygon(evaluateAnchor(doc.paths[bridge.roadPathId], bridge.from), ring)).toBe(false);
      expect([...joined].some(id => id.startsWith("auto-road:"))).toBe(true);
      const approaches = Object.keys(doc.paths).filter(id => id.startsWith("input-road:"));
      expect(approaches.every(id => joined.has(id))).toBe(true);
      if (far) expect(Object.keys(doc.paths)).toContain("auto-bridge-approach:1");
    }
  );

  it("gives a castle on the town wall a postern of its own, joined to a road outside", () => {
    const doc = town("ap-1", 6000, "organic", "slope", true),
      postern = Object.values(doc.connections.gates).filter(g => isCastlePostern(doc, g)),
      ring = samplePath(doc.paths["auto-wall"]).map(s => s.point);
    expect(postern).toHaveLength(1);
    const end = samplePath(doc.paths[CASTLE_POSTERN_ID]).at(-1)!.point;
    expect(pointInPolygon(end, ring)).toBe(false);
    expect(joinedTo(doc, CASTLE_POSTERN_ID).size).toBeGreaterThan(1);
    // The castle's own curtain takes the door in 3D, and the town wall no gatehouse there.
    const data = vectorRenderData(doc);
    expect(data.castle!.input.gates.filter(g => g.postern)).toHaveLength(1);
    expect(data.structures!.flatMap(s => s.parts).some(p => p.id.startsWith(`gate:${postern[0].id}:`))).toBe(false);
  });
});

describe("an early medieval river port", () => {
  it("bridges its river in timber, with no ferry", () => {
    const doc = town("early-bridge-1", 5000, "round", "flat", false, "earlyMedieval"),
      bridges = Object.values(doc.connections.bridges);
    expect(bridges.length).toBeGreaterThan(0);
    expect(new Set(bridges.map(b => b.structure))).toEqual(new Set(["timber"]));
    expect(Object.keys(doc.environment?.ferries ?? {})).toHaveLength(0);
  });
});
