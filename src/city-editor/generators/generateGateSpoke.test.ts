import { expect, it } from "vitest";
import fixture from "@/city-editor/data/fixtures/gate-spoke-20261002.json";
import type { GenerationDebugPreview } from "@/city-editor/types/contracts/generationDebug";
import type { CityDocument, Point } from "@/city-editor/types/document";
import { generateCityAttempt } from "./generation/generateCity";
import { defaultGenerationSettings } from "./generation/settings";
import { polygonCentroid } from "./geom";
import { meshFromCells } from "./mesh";
import { vertexHasCrossing } from "./passages";

it("falls back from blacklisted bram layout to organic and connects gates cleanly", () => {
  const cells = fixture.polygons.map((polygon, id) => {
    const points = polygon as Point[];
    const center = polygonCentroid(points);
    return { id, polygon: points, site: center, centroid: center, neighbors: [], onBorder: false };
  });
  const source: CityDocument = {
    format: "fmg-city-editor",
    version: 1,
    frame: { extentMeters: 600, cityRadiusMeters: 198, blockSizeMeters: 50 },
    historicalPeriod: "ageOfExploration",
    gridKind: "evolution",
    mesh: meshFromCells(cells),
    featureGroups: [],
    gates: [],
    elements: []
  };
  const settings = defaultGenerationSettings();
  // Bram is blacklisted and must resolve to organic instead.
  settings.layout = "bram";
  settings.config.coast = "straight";
  settings.config.rivers = ["through"];
  settings.config.features = { walls: true, citadel: true, plaza: false, temple: true, port: true, shanty: true };
  const before = structuredClone(source);
  let preview: GenerationDebugPreview | undefined;
  const city = generateCityAttempt(
    source,
    settings,
    "kz6ecv",
    () => {},
    1,
    p => {
      preview = p;
    }
  );
  expect(preview?.sample.failure?.reason).not.toBe("unconnected-gates");
  const routed = city ?? preview!.document;
  expect(routed.layout).toBe("organic");
  const gates = routed.gates.filter(g => !g.ownerCastleId);
  expect(gates.length).toBeGreaterThan(0);
  for (const gate of gates) expect(vertexHasCrossing(routed, gate.vertexId, "wall", "road")).toBe(true);
  expect(source).toEqual(before);
});
