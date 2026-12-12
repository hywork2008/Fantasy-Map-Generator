import { expect, it } from "vitest";
import input from "@/city-editor/data/fixtures/road-loop-multiple-groups.json";
import { parseIncomingPayload } from "@/city-editor/services/io/incomingCity";
import { cityEditorDocument, cityEditorSettings } from "@/city-editor/services/io/shareRequest";
import { generateCityOnDocument } from "./generation/generateCity";
import { validate } from "./mesh";
import { removeRedundantRoadDetours } from "./redundantRoadDetours";

it("removes a bypass spanning multiple road groups", () => {
  const share = parseIncomingPayload(JSON.stringify(input))!;
  const city = generateCityOnDocument(cityEditorDocument(share), cityEditorSettings(share), share.seed)!;
  expect(city).toBeTruthy();
  expect(validate(city)).toEqual([]);
  // Subsequent generation changes (e.g. 9d570a4ed organic layout) shifted mesh edge IDs away from e505/e350.
  // Verify the invariant without hardcoded IDs: no duplicate road edges and no removable multi-group detours remain.
  const roadEdges = city.featureGroups.flatMap(g => (g.kind === "road" ? g.segments.map(s => s.edgeId) : []));
  expect(new Set(roadEdges).size).toBe(roadEdges.length);
  const after = removeRedundantRoadDetours(city);
  expect(after.featureGroups).toEqual(city.featureGroups);
  expect(roadEdges.length).toBeGreaterThan(0);
});
