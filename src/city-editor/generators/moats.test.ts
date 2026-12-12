import { describe, expect, it } from "vitest";
import { renderEditorSvg } from "@/city-editor/renderers/editorSvg";
import type { CityDocument, Point } from "@/city-editor/types/document";
import { buildBlockFabric } from "./blockInfill";
import { buildCityBuildings } from "./buildingLots";
import { createGridDocument } from "./document";
import { boundaryEdges } from "./fortifications";
import { generateCityOnDocument } from "./generation/generateCity";
import { defaultGenerationSettings } from "./generation/settings";
import { polygonCentroid } from "./geom";
import { FabricCache } from "./localInfill";
import { meshFromCells, validate } from "./mesh";
import { MoatReservation } from "./moats";
import { gateCrossingFrame, straightenGateCrossings } from "./passages";

function fixture(): CityDocument {
  const polygons: Point[][] = [
    [
      [-80, -80],
      [80, -80],
      [80, 80],
      [-80, 80]
    ],
    [
      [80, -80],
      [240, -80],
      [240, 80],
      [80, 80]
    ]
  ];
  const mesh = meshFromCells(
    polygons.map((polygon, id) => ({
      id,
      polygon,
      site: polygonCentroid(polygon),
      centroid: polygonCentroid(polygon),
      neighbors: [1 - id],
      onBorder: true
    }))
  );
  for (const face of Object.values(mesh.faces))
    Object.assign(face.properties, { ward: "craftsmen", settlement: "core", buildable: true });
  const wall = boundaryEdges(mesh, ["f0"]);
  const roadEdge = Object.values(mesh.edges).find(
    e => mesh.vertices[e.a].point[0] === 240 && mesh.vertices[e.b].point[0] === 240
  )!;
  return {
    format: "fmg-city-editor",
    version: 2,
    mesh,
    frame: { extentMeters: 600, cityRadiusMeters: 100, blockSizeMeters: 50 },
    featureGroups: [
      {
        id: "wall",
        kind: "wall",
        name: "Curtain",
        segments: wall,
        style: { widthMeters: 4, color: "black" },
        locked: false
      },
      {
        id: "road",
        kind: "road",
        name: "Entry",
        segments: [{ edgeId: roadEdge.id, forward: true }],
        style: { widthMeters: 8, color: "black" },
        locked: false
      }
    ],
    defenseCircuits: [
      {
        id: "town",
        scope: "town",
        areaFaceIds: ["f0"],
        wallGroupIds: ["wall"],
        naturalBarriers: [],
        locked: false,
        moat: { enabled: true, widthMeters: 24 }
      }
    ],
    gates: [],
    elements: []
  };
}
const rect = (x: number, y: number, w: number, h: number): Point[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h]
];

describe("moat reservations", () => {
  it("reserves the exterior width and round corners without consuming interior land", () => {
    const moat = new MoatReservation(fixture());
    expect(moat.hitsPolygon(rect(81, -5, 4, 10))).toBe(true);
    expect(moat.hitsPolygon(rect(106.5, -5, 4, 10))).toBe(false);
    expect(moat.hitsPolygon(rect(93, 93, 3, 3))).toBe(true);
    expect(moat.hitsPolygon(rect(72, -5, 6, 10))).toBe(false);
    // Neither endpoints nor the footprint centre alone detect this overlap.
    expect(moat.hitsPolygon(rect(70, -2, 160, 4))).toBe(true);
  });

  it.each([undefined, "evolution"] as const)(
    "rejects overlapping buildings on %s grids and responds to edits with the same cache",
    gridKind => {
      const doc = fixture();
      doc.gridKind = gridKind;
      doc.defenseCircuits![0].moat!.enabled = false;
      const cache = new FabricCache();
      const before = gridKind ? buildBlockFabric(doc, cache).buildings : buildCityBuildings(doc);
      expect(before.length).toBeGreaterThan(0);
      doc.defenseCircuits![0].moat!.enabled = true;
      const moat = new MoatReservation(doc, 2);
      expect(before.some(b => moat.hitsPolygon(b.polygon))).toBe(true);
      const after = gridKind ? buildBlockFabric(doc, cache).buildings : buildCityBuildings(doc);
      expect(after.length).toBeLessThan(before.length);
      expect(after.length).toBeGreaterThan(0);
      expect(after.every(b => !moat.hitsPolygon(b.polygon))).toBe(true);
      if (gridKind)
        expect(
          buildBlockFabric(doc, cache).lanes.every(
            l => moat.roadParts(l.points).bridges.length === 0 && moat.dryRuns(l.points).length > 0
          )
        ).toBe(true);
      doc.defenseCircuits![0].moat!.enabled = false;
      expect(gridKind ? buildBlockFabric(doc, cache).buildings : buildCityBuildings(doc)).toEqual(before);
    }
  );

  it("keeps medieval parcel buildings and their displayed spaces out of the moat", () => {
    const doc = fixture();
    doc.gridKind = "evolution";
    doc.buildingPattern = "medieval";
    const moat = new MoatReservation(doc, 2);
    const fabric = buildBlockFabric(doc);
    expect(fabric.buildings.length).toBeGreaterThan(0);
    expect(fabric.buildings.every(b => !moat.hitsPolygon(b.polygon))).toBe(true);
    expect(fabric.parcels?.every(parcel => parcel.buildings.every(b => !moat.hitsPolygon(b.polygon)))).toBe(true);
  });

  it("blocks non-gate roads and preserves a gate-connected bridge aligned with the road", () => {
    const doc = fixture();
    const vertex = Object.values(doc.mesh.vertices).find(v => v.point[0] === 80 && v.point[1] === -80)!;
    doc.gates.push({ id: "gate", vertexId: vertex.id, locked: false, passageWidthMeters: 10 });
    const moat = new MoatReservation(doc, 5);
    expect(moat.roadAllowed([80, 0], [160, 0])).toBe(false);
    expect(moat.roadAllowed([0, 0], [0, 60])).toBe(true);
    expect(moat.roadAllowed(vertex.point, [160, -120])).toBe(true);
    const parts = moat.roadParts([vertex.point, [160, -120]]);
    expect(parts.bridges).toHaveLength(1);
    expect(parts.dry).toHaveLength(1);
    expect(parts.bridges[0][0][0]).toBeCloseTo(vertex.point[0]);
    expect(parts.bridges[0][0][1]).toBeCloseTo(vertex.point[1]);
    expect(
      moat.roadParts([
        [80, 0],
        [160, 0]
      ]).bridges
    ).toHaveLength(0);
  });

  it("squares every gn8tsm drawbridge while preserving the river approach and identical dry-city topology", () => {
    const settings = defaultGenerationSettings();
    settings.config = {
      coast: "none",
      rivers: ["through"],
      relief: false,
      features: { walls: true, plaza: true, temple: true, citadel: false, port: false, shanty: true },
      wall: { envelope: "auto", coast: "auto", line: "auto" },
      layout: "auto"
    };
    Object.assign(settings, {
      streets: { farNode: "descriptorEnd", avoidSea: true, foldSmoothing: true },
      buildingPattern: "medieval",
      layout: "circulade",
      walledAreaShare: 1,
      moats: { town: true, castle: true },
      historicalPeriod: "ageOfExploration"
    });
    const source = createGridDocument({
      grid: "evolution",
      size: "tiny",
      seed: "3bynwo",
      patchParams: { nPatches: 15, relaxCount: 4, relaxPasses: 3 }
    });
    const city = generateCityOnDocument(source, settings, "gn8tsm")!;
    expect(city).not.toBeNull();
    expect(city.generationSeed).toBe("gn8tsm");
    expect(validate(city)).toEqual([]);
    // 9d570a4ed blacklisted "circulade" (resolving to "organic"), shifting the gate vertex IDs away from v66;
    // verify square drawbridges across all generated gates rather than hardcoding a single vertex ID.
    expect(city.gates.length).toBeGreaterThan(0);
    expect(straightenGateCrossings(city).mesh).toEqual(city.mesh);
    const dry = generateCityOnDocument(source, { ...settings, moats: { town: false, castle: false } }, "gn8tsm")!;
    expect(dry.mesh).toEqual(city.mesh);
    const svg = renderEditorSvg(
      city,
      "select",
      { faceId: null, edgeId: null, vertexId: null, groupId: null },
      "-300 -300 600 600",
      1
    );
    for (const gate of city.gates) {
      const frame = gateCrossingFrame(city, gate.vertexId)!;
      expect(frame).not.toBeNull();
      const outside = frame.roads.filter(
        point => (point[0] - frame.point[0]) * frame.inward[0] + (point[1] - frame.point[1]) * frame.inward[1] < 0
      );
      expect(outside).toHaveLength(1);
      const delta: Point = [outside[0][0] - frame.point[0], outside[0][1] - frame.point[1]];
      expect(delta[0] * frame.tangent[0] + delta[1] * frame.tangent[1]).toBeCloseTo(0, 8);
      expect(Math.hypot(...delta)).toBeGreaterThanOrEqual(24 - 1e-8);
      const deck = svg.querySelector(`.ce-drawbridge[data-gate-id="${gate.id}"] .ce-drawbridge-deck`)!;
      expect(deck).not.toBeNull();
      const coordinates = deck
        .getAttribute("d")!
        .split(/[ML ,]+/)
        .filter(Boolean)
        .map(Number);
      for (let i = 0; i < coordinates.length; i += 2)
        expect(
          (coordinates[i] - frame.point[0]) * frame.tangent[0] +
            (-coordinates[i + 1] - frame.point[1]) * frame.tangent[1]
        ).toBeCloseTo(0, 8);
    }
  });

  it("keeps the aj6sr9 moat outside its perimeter and gate bridges outside", () => {
    const settings = defaultGenerationSettings();
    settings.config = {
      coast: "none",
      rivers: ["through"],
      relief: false,
      features: { walls: true, plaza: true, temple: true, citadel: false, port: false, shanty: true },
      wall: { envelope: "auto", coast: "auto", line: "auto" },
      layout: "organic"
    };
    Object.assign(settings, {
      streets: { farNode: "descriptorEnd", avoidSea: true, foldSmoothing: true },
      buildingPattern: "medieval",
      layout: "organic",
      walledAreaShare: 1,
      moats: { town: true, castle: true },
      historicalPeriod: "ageOfExploration"
    });
    const source = createGridDocument({
      grid: "evolution",
      size: "tiny",
      seed: "h43blt",
      patchParams: { nPatches: 15, relaxCount: 4, relaxPasses: 3 }
    });
    const city = generateCityOnDocument(source, settings, "aj6sr9")!;
    expect(city).not.toBeNull();
    expect(city.generationSeed).toBe("aj6sr9");
    expect(validate(city)).toEqual([]);
    const circuit = city.defenseCircuits!.find(c => c.scope === "town")!;
    const boundary = boundaryEdges(city.mesh, circuit.areaFaceIds);
    const edge = boundary
      .map(ref => city.mesh.edges[ref.edgeId])
      .find(
        edge =>
          edge.leftFace &&
          edge.rightFace &&
          [edge.leftFace, edge.rightFace].every(id => city.mesh.faces[id].properties.water === "land")
      )!;
    expect(edge).toBeDefined();
    expect(boundaryEdges(city.mesh, circuit.areaFaceIds).some(ref => ref.edgeId === edge.id)).toBe(true);
    const a = city.mesh.vertices[edge.a].point,
      b = city.mesh.vertices[edge.b].point;
    const midpoint: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const normal: Point = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
    const outsideId = [edge.leftFace!, edge.rightFace!].find(id => !circuit.areaFaceIds.includes(id))!;
    const outside = city.mesh.faces[outsideId].site!;
    const sign = (outside[0] - midpoint[0]) * normal[0] + (outside[1] - midpoint[1]) * normal[1] > 0 ? 1 : -1;
    const moat = new MoatReservation(city);
    expect(moat.hitsPoint([midpoint[0] + normal[0] * sign * 8, midpoint[1] + normal[1] * sign * 8])).toBe(true);
    expect(moat.hitsPoint([midpoint[0] - normal[0] * sign * 8, midpoint[1] - normal[1] * sign * 8])).toBe(false);
    const gate = city.gates.find(gate => gate.defenseCircuitId === circuit.id) ?? city.gates[0];
    const frame = gateCrossingFrame(city, gate.vertexId)!;
    const insideRoad = frame.roads.find(
      point => (point[0] - frame.point[0]) * frame.inward[0] + (point[1] - frame.point[1]) * frame.inward[1] > 0
    )!;
    expect(moat.roadParts([frame.point, insideRoad]).bridges).toHaveLength(0);
    const svg = renderEditorSvg(
      city,
      "select",
      { faceId: null, edgeId: null, vertexId: null, groupId: null },
      "-300 -300 600 600",
      1
    );
    const gateId = gate.id;
    expect(svg.querySelectorAll(`.ce-drawbridge[data-gate-id="${gateId}"]`)).toHaveLength(1);
  });

  it.each(["voronoi", "hex", "evolution"] as const)(
    "completes a %s city with both moats and keeps its buildings clear",
    grid => {
      const settings = defaultGenerationSettings();
      settings.config = {
        ...settings.config,
        coast: "none",
        rivers: [],
        features: { walls: true, citadel: true, plaza: true, temple: true, port: false, shanty: false }
      };
      settings.castle =
        grid === "hex" ? { size: "small" } : { size: "small", position: "central", relationship: "detached" };
      if (grid === "hex") settings.config.rivers = ["meander"];
      settings.moats = { town: true, castle: true };
      const doc = generateCityOnDocument(
        createGridDocument({
          size: "small",
          grid,
          hexSizeMeters: 50,
          seed: grid === "hex" ? "ce-urban-area" : "castle-mesh"
        }),
        settings,
        grid === "hex" ? "ce-urban-area" : "castle-test"
      );
      expect(doc).not.toBeNull();
      const moat = new MoatReservation(doc!, 2);
      const buildings = buildCityBuildings(doc!);
      expect(buildings.length).toBeGreaterThan(0);
      expect(buildings.every(b => !moat.hitsPolygon(b.polygon))).toBe(true);
      const invalidRoads = doc!.featureGroups.flatMap(group => {
        if (group.kind !== "road") return [];
        const reservation = new MoatReservation(doc!, group.style.widthMeters / 2 + 1);
        return group.segments
          .filter(ref => {
            const edge = doc!.mesh.edges[ref.edgeId];
            return !reservation.roadAllowed(doc!.mesh.vertices[edge.a].point, doc!.mesh.vertices[edge.b].point);
          })
          .map(ref => `${group.id}:${ref.edgeId}`);
      });
      expect(invalidRoads).toEqual([]);
      const svg = renderEditorSvg(
        doc!,
        "select",
        { faceId: null, edgeId: null, vertexId: null, groupId: null },
        "-600 -600 1200 1200",
        1
      );
      expect(svg.querySelectorAll(".ce-moat-road-bridge").length).toBeGreaterThan(0);
    },
    30000
  );
});
