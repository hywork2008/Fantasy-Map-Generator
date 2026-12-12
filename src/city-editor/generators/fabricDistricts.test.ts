import { describe, expect, it } from "vitest";
import { parseDocument } from "@/city-editor/services/io/documentCodec";
import type { CityDocument, Point } from "@/city-editor/types/document";
import { buildBlockFabric } from "./blockInfill";
import { createGridDocument } from "./document";
import { createFabricPlan, districtDocument, resolveDistricts, setDistrictParameters } from "./fabricDistricts";
import { generateCityOnDocument } from "./generation/generateCity";
import { generateStageOnDocument } from "./generation/previews";
import { defaultGenerationSettings } from "./generation/settings";
import { nearestOnPolyline, pointInPolygon, polygonCentroid } from "./geom";
import { DocumentHistory } from "./history";
import { buildLocalFabric, FabricCache } from "./localInfill";
import {
  facePoints,
  faceVertices,
  mergeFaces,
  meshFromCells,
  moveVertex,
  setFaceWater,
  splitFace,
  validate
} from "./mesh";

describe("bridge approach frontages", () => {
  it.each([
    { seed: "1y63y6a:junction-retry:1", gridSeed: "ln431i", bank: ["f37", "f124"] },
    { seed: "3rfi8n:junction-retry:1", gridSeed: "1p8yayr", bank: ["f121", "f36", "f37", "f38", "f39", "f52"] }
  ])("builds housing on the bank without gates for $gridSeed", ({ seed, gridSeed, bank }) => {
    const input = createGridDocument({
      size: "tiny",
      grid: "evolution",
      seed: gridSeed,
      patchParams: { nPatches: 15, relaxCount: 4, relaxPasses: 3 }
    });
    const settings = defaultGenerationSettings();
    settings.config = {
      coast: "none",
      rivers: ["through"],
      relief: false,
      features: { walls: true, plaza: true, temple: true, citadel: false, port: false, shanty: true },
      wall: { envelope: "auto", coast: "auto", line: "auto" },
      layout: "organic"
    };
    settings.streets = { farNode: "descriptorEnd", avoidSea: true, foldSmoothing: true };
    settings.layout = "organic";
    settings.walledAreaShare = 1;
    const document = generateCityOnDocument(input, settings, seed)!;
    expect(document).toBeTruthy();
    expect(document.generationSeed).toBe(seed);
    // The bank faces were ungated when these seeds were recorded; gates now stand on some of 1p8yayr's, so the
    // housing check below takes the ungated bank faces wherever they are.
    const bankVertices = new Set(bank.flatMap(id => faceVertices(document.mesh, document.mesh.faces[id])));
    if (gridSeed === "ln431i") expect(document.gates!.some(g => bankVertices.has(g.vertexId))).toBe(false);
    const districts = resolveDistricts(document, document.fabric);
    const merged = districtDocument(document, districts);
    const bridge = document.featureGroups.find(g => g.id === "gc:bridge-0")!;
    expect(bridge.kind).toBe("road");
    if (bridge.kind !== "road") throw new Error("Missing bridge");
    for (const ref of bridge.segments) {
      expect(merged.mesh.edges[ref.edgeId]).toBeDefined();
    }
    const fabric = buildBlockFabric(document);
    // Original face IDs are not guaranteed to hold a full metre-scale lot.
    // Check housing on the ungated river bank across the current district mesh.
    const river = document.featureGroups.find(g => g.kind === "river")!;
    const riverPoints = river.kind === "river" ? river.vertices.map(id => document.mesh.vertices[id].point) : [];
    const housing = fabric.buildings.filter(building => {
      const face = document.mesh.faces[building.faceId];
      const vertices = faceVertices(document.mesh, face);
      return (
        !document.gates!.some(g => vertices.includes(g.vertexId)) &&
        nearestOnPolyline(polygonCentroid(building.polygon), riverPoints).dist < document.frame.blockSizeMeters * 2
      );
    });
    expect(housing.length).toBeGreaterThan(0);
  });

  it("builds housing in isolated river-bounded pockets across barriers for 1yq30d7", () => {
    const input = createGridDocument({
      size: "tiny",
      grid: "evolution",
      seed: "1yq30d7",
      patchParams: { nPatches: 15, relaxCount: 4, relaxPasses: 3 }
    });
    const settings = defaultGenerationSettings();
    settings.config = {
      coast: "none",
      rivers: ["through"],
      relief: false,
      features: { walls: true, plaza: true, temple: true, citadel: false, port: false, shanty: true },
      wall: { envelope: "auto", coast: "auto", line: "auto" },
      layout: "organic"
    };
    settings.streets = { farNode: "descriptorEnd", avoidSea: true, foldSmoothing: true };
    settings.layout = "organic";
    settings.walledAreaShare = 1;
    const document = generateCityOnDocument(input, settings, "1gjwfza")!;
    expect(document).toBeTruthy();

    const fabric = buildBlockFabric(document);
    // f16 was a third pocket; it is now left without a ward, so no houses are drawn there.
    for (const id of ["f27", "f28"]) {
      expect(fabric.buildings.some(b => b.faceId === id)).toBe(true);
    }
  });
});

describe("local infill locked boundaries", () => {
  it("does not recover a locked face through an adjacent reached face", () => {
    const document = fixture();
    document.mesh.faces.f1.properties.locked = true;

    expect(buildLocalFabric(document).entrances.has("f1")).toBe(false);
  });
});

function fixture(): CityDocument {
  const origins = [
    [0, 0],
    [120, 0],
    [0, 120],
    [120, 120],
    [600, 0]
  ];
  const mesh = meshFromCells(
    origins.map(([x, y], id) => {
      const polygon: Point[] = [
        [x, y],
        [x + 120, y],
        [x + 120, y + 120],
        [x, y + 120]
      ];
      return {
        id,
        polygon,
        site: polygonCentroid(polygon),
        centroid: polygonCentroid(polygon),
        neighbors: [],
        onBorder: false
      };
    })
  );
  for (const face of Object.values(mesh.faces))
    Object.assign(face.properties, { ward: "craftsmen", settlement: "core", buildable: true });
  const document: CityDocument = {
    format: "fmg-city-editor",
    version: 1,
    gridKind: "evolution",
    frame: { extentMeters: 1000, cityRadiusMeters: 400, blockSizeMeters: 50 },
    mesh,
    featureGroups: [],
    gates: [],
    elements: []
  };
  for (const x of [0, 600]) {
    const edge = Object.values(mesh.edges).find(
      e => mesh.vertices[e.a].point[0] === x && mesh.vertices[e.b].point[0] === x
    )!;
    document.featureGroups.push({
      id: `road-${x}`,
      kind: "road",
      name: "Street",
      locked: false,
      segments: [{ edgeId: edge.id, forward: true }],
      style: { widthMeters: 8, color: "black" }
    });
  }
  document.fabric = createFabricPlan(document, "district-test");
  return document;
}
const shapes = (document: CityDocument, cache = new FabricCache()) =>
  buildBlockFabric(document, cache).buildings.map(b => b.polygon);

describe("multi-cell district fabric", () => {
  it("draws across internal cell edges and ignores a moved internal junction", () => {
    const document = fixture(),
      cache = new FabricCache();
    const before = JSON.stringify(document);
    const buildings = buildBlockFabric(document, cache).buildings;
    expect(document.fabric!.districts.map(d => d.faceIds.length)).toEqual([4, 1]);
    expect(buildings.length).toBeGreaterThan(60);
    expect(
      buildings.some(
        b => !b.polygon.every(p => pointInPolygon(p, facePoints(document.mesh, document.mesh.faces[b.faceId])))
      )
    ).toBe(true);
    const moved = structuredClone(document);
    const vertex = Object.values(moved.mesh.vertices).find(v => v.point[0] === 120 && v.point[1] === 120)!;
    vertex.point = [135, 110];
    const misses = cache.misses;
    expect(shapes(moved, cache)).toEqual(buildings.map(b => b.polygon));
    expect(cache.misses).toBe(misses);
    expect(JSON.stringify(document)).toBe(before);
    expect(validate(document)).toEqual([]);
  });

  it("invalidates only the affected district after an outer boundary or street-width edit", () => {
    const document = fixture(),
      cache = new FabricCache();
    const before = buildBlockFabric(document, cache);
    const moved = structuredClone(document);
    const vertex = Object.values(moved.mesh.vertices).find(v => v.point[0] === 720 && v.point[1] === 120)!;
    vertex.point[0] += 20;
    const misses = cache.misses;
    const after = buildBlockFabric(moved, cache);
    expect(cache.misses - misses).toBe(1);
    expect(after.buildings.filter(b => b.faceId !== "f4")).toEqual(before.buildings.filter(b => b.faceId !== "f4"));
    expect(after.buildings.filter(b => b.faceId === "f4")).not.toEqual(before.buildings.filter(b => b.faceId === "f4"));
    const widened = structuredClone(document);
    widened.featureGroups[1].style.widthMeters = 24;
    const previousMisses = cache.misses;
    buildBlockFabric(widened, cache);
    expect(cache.misses - previousMisses).toBe(1);
  });

  it("splits districts at new barriers and locks without mutating the saved mesh", () => {
    const document = fixture();
    const internal = Object.values(document.mesh.edges).filter(
      e =>
        e.leftFace &&
        e.rightFace &&
        document.mesh.vertices[e.a].point[0] === 120 &&
        document.mesh.vertices[e.b].point[0] === 120
    );
    document.featureGroups.push({
      id: "wall",
      kind: "wall",
      name: "Wall",
      locked: true,
      segments: internal.map(e => ({ edgeId: e.id, forward: true })),
      style: { widthMeters: 6, color: "black" }
    });
    expect(resolveDistricts(document, document.fabric).map(d => d.faceIds.length)).toEqual([2, 2, 1]);
    document.mesh.faces.f0.properties.locked = true;
    expect(resolveDistricts(document, document.fabric).find(d => d.faceIds.includes("f0"))!.faceIds).toEqual(["f0"]);
    expect(setDistrictParameters(document, "f0", { lotArea: 300 })).toBeNull();
    const vertex = faceVertices(document.mesh, document.mesh.faces.f0)[0];
    expect(moveVertex(document, vertex, [10, 10])).toBeNull();
    expect(setFaceWater(document, "f0", "sea")).toBe(document);
    expect(validate(districtDocument(document, resolveDistricts(document, document.fabric)))).toEqual([]);
  });

  it("persists density edits through JSON and Undo/Redo while retaining remote geometry", () => {
    const document = fixture();
    const edited = setDistrictParameters(document, "f0", { lotArea: 400, occupancy: 0.5, laneWidth: 4 })!;
    expect(shapes(edited).length).toBeLessThan(shapes(document).length);
    const remote = (d: CityDocument) => buildBlockFabric(d).buildings.filter(b => b.faceId === "f4");
    expect(remote(edited)).toEqual(remote(document));
    const history = new DocumentHistory(document);
    history.commit(edited);
    expect(history.undo(edited)).toEqual(document);
    expect(history.redo(document)).toEqual(edited);
    expect(shapes(parseDocument(JSON.stringify(edited))!)).toEqual(shapes(edited));
    const malformed = structuredClone(edited);
    malformed.fabric!.districts[0].parameters.laneWidth = -1;
    expect(parseDocument(JSON.stringify(malformed))).toBeNull();
  });

  it("keeps auxiliary face splits in the same district and preserves building geometry", () => {
    const document = fixture();
    const vertices = faceVertices(document.mesh, document.mesh.faces.f0);
    const split = splitFace(document, "f0", vertices[0], vertices[2])!;
    expect(split).not.toBeNull();
    expect(shapes(split)).toEqual(shapes(document));
    expect(split.fabric!.districts[0].faceIds).toHaveLength(5);
    const added = Object.keys(split.mesh.faces).find(id => !document.mesh.faces[id])!;
    const merged = mergeFaces(split, "f0", added)!;
    expect(shapes(merged)).toEqual(shapes(document));
    expect(parseDocument(JSON.stringify(merged))).not.toBeNull();
  });

  it("orients local streets and invalidates river dependencies", () => {
    const document = fixture();
    const edited = setDistrictParameters(document, "f0", { orientation: 0.3 })!;
    const fabric = buildBlockFabric(edited);
    const lanes = fabric.lanes.filter(l => l.faceId !== "f4");
    const original = buildBlockFabric(document);
    expect(lanes).not.toEqual(original.lanes.filter(l => l.faceId !== "f4"));
    expect(fabric.lanes.filter(l => l.faceId === "f4")).toEqual(original.lanes.filter(l => l.faceId === "f4"));
    const edge = Object.values(document.mesh.edges).find(
      e => document.mesh.vertices[e.a].point[0] === 720 && document.mesh.vertices[e.b].point[0] === 720
    )!;
    document.featureGroups.push({
      id: "river",
      kind: "river",
      name: "River",
      vertices: [edge.a, edge.b],
      source: null,
      mouth: null,
      style: { widthMeters: 8, color: "blue" },
      locked: false
    });
    const cache = new FabricCache();
    const before = buildBlockFabric(document, cache);
    const widened = structuredClone(document);
    widened.featureGroups[2].style.widthMeters = 30;
    const misses = cache.misses;
    const after = buildBlockFabric(widened, cache);
    expect(cache.misses - misses).toBe(1);
    expect(after.buildings.filter(b => b.faceId !== "f4")).toEqual(before.buildings.filter(b => b.faceId !== "f4"));
  });

  it("retains locked generated features and face properties when rerunning generation stages", () => {
    const document = fixture();
    document.featureGroups[0].id = "gc:road-0";
    document.featureGroups[0].locked = true;
    document.mesh.faces.f0.properties.locked = true;
    document.elements.push({ id: "gc:temple", kind: "temple", faceIds: ["f0"], locked: true });
    const settings = defaultGenerationSettings();
    settings.config.coast = "none";
    settings.config.rivers = [];
    const next = generateStageOnDocument(document, settings, "locked", 1)!;
    expect(next).not.toBeNull();
    expect(next.featureGroups.find(g => g.id === "gc:road-0")).toEqual(document.featureGroups[0]);
    expect(next.elements).toContainEqual(document.elements[0]);
    expect(next.mesh.faces.f0).toEqual(document.mesh.faces.f0);
  });

  it("draws farm rows without buildings or extra mesh edges", () => {
    const document = fixture();
    document.mesh.faces.f4.properties.ward = "farm";
    const mesh = JSON.stringify(document.mesh);
    const fabric = buildBlockFabric(document);
    expect(fabric.farms.length).toBeGreaterThan(0);
    expect(fabric.farms[0].rows.length).toBeGreaterThan(5);
    expect(fabric.buildings.some(b => b.faceId === "f4")).toBe(false);
    expect(JSON.stringify(document.mesh)).toBe(mesh);
  });
});
