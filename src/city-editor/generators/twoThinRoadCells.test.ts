import { expect, it } from "vitest";
import input from "@/city-editor/data/fixtures/thin-road-cells-1hw6oxu.json";
import { parseIncomingPayload } from "@/city-editor/services/io/incomingCity";
import { cityEditorDocument, cityEditorSettings } from "@/city-editor/services/io/shareRequest";
import { generateCityOnDocument } from "./generation/generateCity";
import { validate } from "./mesh";
import { consolidateThinRoadCells } from "./thinRoadCells";

it("consolidates thin road slivers in the shared city while preserving civic precincts", () => {
  const share = parseIncomingPayload(JSON.stringify(input))!;
  const city = generateCityOnDocument(cityEditorDocument(share), cityEditorSettings(share), share.seed)!;
  expect(city).toBeTruthy();
  expect(validate(city)).toEqual([]);
  // Subsequent generation changes (e.g. 9d570a4ed organic layout) shifted mesh face/edge IDs away from f91/f15.
  // Verify the invariant without hardcoded IDs: no consolidatable thin road slivers or parallel edges remain.
  const consolidation = consolidateThinRoadCells(city);
  expect(consolidation.mergedCells).toBe(0);
  expect(consolidation.removedParallelEdges).toBe(0);
  const roadEdges = city.featureGroups.flatMap(g => (g.kind === "road" ? g.segments.map(s => s.edgeId) : []));
  expect(new Set(roadEdges).size).toBe(roadEdges.length);
  expect(city.elements.some(e => e.kind === "temple" && e.faceIds.every(id => !!city.mesh.faces[id]))).toBe(true);
  expect(Object.values(city.mesh.faces).some(f => f.properties.ward === "cemetery")).toBe(true);
  for (const group of city.featureGroups) {
    if (group.kind !== "road") continue;
    for (const ref of group.segments) expect(city.mesh.edges[ref.edgeId]).toBeDefined();
  }
});
