import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { nearestOnPolyline, pointInPolygon } from "@/city-editor/generators/geom";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { prepareVectorEdit, reconcileVectorEdit } from "@/city-editor/generators/vector/editing/dependencies";
import { replaceVectorPath } from "@/city-editor/generators/vector/editing/paths";
import { cellHouseCount, cellHouseRing } from "@/city-editor/generators/vector/fabric/pack";
import { bridgeGeometry } from "@/city-editor/generators/vector/geometry/network";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { parseVectorDocument, serializeVectorDocument } from "@/city-editor/services/io/vector/documentCodec";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { dispatchVectorGeneration } from "./dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "./editorCity";
import { TOWN_MOAT_ID } from "./townMoatIds";

function village(population: number, seed: string, river: boolean, lotOccupancy = 1) {
  const settings = {
    ...defaultGenerationSettings(),
    plotFabric: "jp-moated-village" as const,
    historicalPeriod: "lateMedieval" as const,
    settlementGroup: "auto" as const,
    facilityLayout: "population" as const,
    population: defaultPopulationSettings(population)
  };
  settings.config = { ...settings.config, rivers: river ? [{ placement: "through", form: "gentle" }] : [] };
  const input = { seed, settings, frame: { extentMeters: 1200, cityRadiusMeters: 300, blockSizeMeters: 50 } },
    request = vectorCityRequest(input, { ...defaultVectorCityChoices(input), lotOccupancy }, () => {
      throw new Error("unreachable");
    });
  return dispatchVectorGeneration(request.source, request.task).document;
}

const moatLine = (doc: VectorCityDocument) => samplePath(doc.paths[TOWN_MOAT_ID]).map(s => s.point);
const housesOutside = (doc: VectorCityDocument) => {
  const ring = moatLine(doc);
  return Object.values(doc.fabric!.cells).reduce(
    (n, c) =>
      n +
      Array.from({ length: cellHouseCount(c) }, (_, i) => cellHouseRing(c, i)).filter(
        house => !house.every(p => pointInPolygon(p, ring))
      ).length,
    0
  );
};
/** Roads reached from `start` over the road graph's nodes. */
function reached(doc: VectorCityDocument, start: string): Set<string> {
  const seen = new Set([start]);
  for (let grown = true; grown; ) {
    grown = false;
    for (const node of Object.values(doc.connections.nodes)) {
      const ids = node.anchors.map(a => a.pathId);
      if (!ids.some(id => seen.has(id))) continue;
      for (const id of ids)
        if (!seen.has(id)) {
          seen.add(id);
          grown = true;
        }
    }
  }
  return seen;
}

describe("Japanese moated village (docs/plan/ce-meshless-japanese-plot-patterns.md §5.2)", () => {
  it.each([
    [80, "a", false],
    [360, "b", true],
    [1000, "c", true]
  ] as const)(
    "houses %i people within the moat, with square bridges to the roads",
    (population, seed, river) => {
      const doc = village(population, seed, river);
      expect(validateVectorDocument(doc)).toEqual([]);
      expect(doc.urban!.algorithm).toBe("vector-urban-v79");
      expect(doc.urban!.report.unplacedPopulation).toBe(0);
      expect(housesOutside(doc)).toBe(0);

      const bridges = Object.values(doc.connections.bridges).filter(b => b.riverAnchor?.pathId === TOWN_MOAT_ID),
        waters = vectorWaterSurfaces(doc);
      expect(bridges.length).toBeGreaterThanOrEqual(2);
      expect(bridges.length).toBeLessThanOrEqual(4);
      for (const bridge of bridges) expect(bridgeGeometry(doc, bridge, waters).skewDegrees).toBeLessThan(1);
      // Every lane within the moat reaches the main road, by the street over the front bridge.
      const roads = reached(doc, "moated-street");
      for (const id of Object.keys(doc.paths).filter(id => id.startsWith("moated-lane:")))
        expect(roads.has(id), id).toBe(true);
      expect([...roads].some(id => !id.startsWith("moated-") && doc.paths[id]?.role === "road")).toBe(true);

      const surfaces = vectorRenderData(doc).surfaces;
      expect(surfaces.some(s => s.pieceRole === "moat-bank" && s.polygons.length)).toBe(true);
      expect(surfaces.some(s => s.pieceRole === "plot-wall")).toBe(false);
      expect(JSON.stringify(parseVectorDocument(serializeVectorDocument(doc)))).toBe(JSON.stringify(doc));
    },
    60000
  );

  it("fills the ring from the river, with a gate within each bridge", () => {
    const doc = village(400, "b", true),
      feeder = doc.paths[`${TOWN_MOAT_ID}:feeder`];
    expect(validateVectorDocument(doc)).toEqual([]);
    const [from, to] = [samplePath(feeder)[0].point, samplePath(feeder).at(-1)!.point];
    expect(nearestOnPolyline(from, moatLine(doc)).dist).toBeLessThan(0.1);
    expect(
      [...vectorWaterSurfaces(doc)].some(([id, { outer }]) => !id.includes("moat") && pointInPolygon(to, outer))
    ).toBe(true);
    const ring = moatLine(doc),
      gates = vectorRenderData(doc).streetWalls!.filter(w => w.model.part === "jp.kido"),
      bridges = Object.values(doc.connections.bridges).filter(b => b.riverAnchor?.pathId === TOWN_MOAT_ID);
    expect(gates).toHaveLength(bridges.length);
    for (const { model } of gates) expect(pointInPolygon(model.center, ring)).toBe(true);
  }, 60000);

  it("digs a wider ring for a village that builds on part of its plots", () => {
    const doc = village(360, "a", false, 0.7);
    expect(doc.urban!.report.unplacedPopulation).toBe(0);
    expect(housesOutside(doc)).toBe(0);
  });

  it("keeps its moat, lanes and houses when a road beside it is edited", () => {
    const doc = village(360, "b", false),
      id = Object.keys(doc.paths).find(
        k => doc.paths[k].role === "road" && !k.startsWith("moated-") && doc.paths[k].editPolicy === "editable"
      )!,
      path = structuredClone(doc.paths[id]);
    path.width.leftMeters += 0.3;
    const { document } = reconcileVectorEdit(doc, replaceVectorPath(prepareVectorEdit(doc), path));
    expect(validateVectorDocument(document)).toEqual([]);
    expect(moatLine(document)).toEqual(moatLine(doc));
    expect(housesOutside(document)).toBe(0);
    expect(document.urban!.report.unplacedPopulation).toBe(0);
  });
});
