import { describe, expect, it } from "vitest";
import type { CityDocument } from "@/city-editor/types/document";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import {
  compoundResidentDots,
  evaluateCeDocumentCoverage,
  importMeshCityDocument,
  importVectorCityDocument,
  mapCeFacilityToShopType,
  parseAndImportCeJson
} from "./ceImport";
import { verifyCeImportFidelity } from "./ceImportVerify";

function makeMinimalVectorDoc(): VectorCityDocument {
  return {
    format: "fmg-vector-city",
    version: 8,
    revision: 1,
    frame: { extentMeters: 600 },
    context: { historicalPeriod: "highMedieval", targetPopulation: 400 },
    paths: {
      wall1: {
        id: "wall1",
        revision: 1,
        role: "wall",
        origin: "automatic",
        editPolicy: "editable",
        source: {
          kind: "preset",
          preset: "ellipse",
          center: [100, 50],
          widthMeters: 360,
          heightMeters: 360,
          bearingDegrees: 0
        },
        width: { leftMeters: 2, rightMeters: 2, stations: [] }
      },
      road1: {
        id: "road1",
        revision: 1,
        role: "road",
        origin: "automatic",
        editPolicy: "editable",
        source: {
          kind: "curve",
          closed: false,
          segments: [{ id: "s1", kind: "line", from: [-80, 50], to: [280, 50] }]
        },
        width: { leftMeters: 6, rightMeters: 6, stations: [] }
      }
    },
    connections: {
      nodes: {
        n0: { id: "n0", position: [-80, 50], anchors: [] },
        n1: { id: "n1", position: [100, 50], anchors: [] },
        n2: { id: "n2", position: [280, 50], anchors: [] }
      },
      edges: {
        e0: {
          id: "e0",
          pathId: "road1",
          fromNodeId: "n0",
          toNodeId: "n1",
          from: { pathId: "road1", segmentId: "s1", t: 0 },
          to: { pathId: "road1", segmentId: "s1", t: 0.5 }
        },
        e1: {
          id: "e1",
          pathId: "road1",
          fromNodeId: "n1",
          toNodeId: "n2",
          from: { pathId: "road1", segmentId: "s1", t: 0.5 },
          to: { pathId: "road1", segmentId: "s1", t: 1 }
        }
      },
      gates: {
        g0: {
          id: "g0",
          wallPathId: "wall1",
          nodeId: "n0",
          anchor: { pathId: "wall1", segmentId: "s0", t: 0 },
          widthMeters: 8,
          kind: "passage"
        }
      },
      circuits: { c0: { id: "c0", pathId: "wall1" } },
      bridges: {},
      wallRoads: {}
    },
    regions: {},
    placements: {
      pBakery: {
        id: "pBakery",
        modelId: "medieval-bakery",
        position: [105, 60],
        facingDegrees: 0,
        origin: "automatic",
        editPolicy: "editable",
        site: { outer: [], holes: [] },
        accesses: [],
        building: {
          kind: "facility",
          label: "Bakery",
          pool: "baking",
          districtId: "d1",
          provenance: "bv",
          dimensionSource: "bv",
          footprint: [],
          reserved: [],
          entrances: [],
          dwellings: 0,
          floorFootprintMeters2: 60,
          storeys: 1,
          residentialShare: 0
        }
      },
      pWell: {
        id: "pWell",
        modelId: "village-well",
        position: [95, 45],
        facingDegrees: 0,
        origin: "automatic",
        editPolicy: "editable",
        site: { outer: [], holes: [] },
        accesses: [],
        building: {
          kind: "facility",
          label: "Town Well",
          districtId: "d1",
          provenance: "bv",
          dimensionSource: "bv",
          footprint: [],
          reserved: [],
          entrances: [],
          dwellings: 0,
          floorFootprintMeters2: 12,
          storeys: 1,
          residentialShare: 0
        }
      },
      pHouse: {
        id: "pHouse",
        modelId: "townhouse",
        position: [120, 70],
        facingDegrees: 0,
        origin: "automatic",
        editPolicy: "editable",
        site: { outer: [], holes: [] },
        accesses: [],
        building: {
          kind: "housing",
          label: "House",
          districtId: "d1",
          provenance: "bv",
          dimensionSource: "bv",
          footprint: [],
          reserved: [],
          entrances: [],
          dwellings: 3,
          floorFootprintMeters2: 80,
          storeys: 2,
          residentialShare: 1
        }
      }
    },
    fabric: {
      algorithm: "vector-urban-v8",
      districts: {},
      cells: {
        cell1: {
          id: "cell1",
          hash: "h",
          districtId: "d1",
          origin: [100, 50],
          ring: [],
          lanes: { widths: [], offsets: [], coords: [] },
          attachments: [],
          mouths: [],
          houses: {
            offsets: [0, 4],
            coords: [0, 0, 1000, 0, 1000, 1000, 0, 1000, 2000, 0, 3000, 0, 3000, 1000, 2000, 1000],
            storeys: [2, 1],
            dwellings: [2, 1],
            entrances: [],
            draws: [0, 0]
          },
          detached: []
        }
      }
    },
    recipe: { algorithm: "vector-city-v1", seed: "test-seed" }
  };
}

function makeMinimalMeshDoc(): CityDocument {
  return {
    format: "fmg-city-editor",
    version: 6,
    frame: { extentMeters: 500, cityRadiusMeters: 200, blockSizeMeters: 40 },
    mesh: {
      vertices: {
        v0: { id: "v0", point: [0, 0], locked: false },
        v1: { id: "v1", point: [100, 0], locked: false },
        v2: { id: "v2", point: [100, 100], locked: false },
        v3: { id: "v3", point: [0, 100], locked: false }
      },
      edges: {
        e0: { id: "e0", a: "v0", b: "v1", leftFace: "f0", rightFace: null, locked: false },
        e1: { id: "e1", a: "v1", b: "v2", leftFace: "f0", rightFace: null, locked: false },
        e2: { id: "e2", a: "v2", b: "v3", leftFace: "f0", rightFace: null, locked: false },
        e3: { id: "e3", a: "v3", b: "v0", leftFace: "f0", rightFace: null, locked: false }
      },
      faces: {
        f0: {
          id: "f0",
          site: [50, 50],
          boundary: [
            { edgeId: "e0", forward: true },
            { edgeId: "e1", forward: true },
            { edgeId: "e2", forward: true },
            { edgeId: "e3", forward: true }
          ],
          properties: { elevation: 10, water: "land", ward: "craftsmen", buildable: true, locked: false }
        }
      }
    },
    featureGroups: [
      {
        id: "road0",
        kind: "road",
        name: "Main Street",
        segments: [{ edgeId: "e0", forward: true }],
        style: { widthMeters: 12, color: "#999" },
        locked: false
      },
      {
        id: "wall0",
        kind: "wall",
        name: "Outer Wall",
        segments: [
          { edgeId: "e0", forward: true },
          { edgeId: "e1", forward: true },
          { edgeId: "e2", forward: true },
          { edgeId: "e3", forward: true }
        ],
        style: { widthMeters: 4, color: "#444" },
        locked: false
      }
    ],
    gates: [{ id: "g0", vertexId: "v0", locked: false }],
    landmarks: [{ id: "population-facility:bakery-1", assetId: "bakery-workhome", position: [55, 20], rotation: 0 }],
    markets: [
      {
        id: "m0",
        boundary: [
          [35, 40],
          [55, 40],
          [55, 60],
          [35, 60]
        ],
        stallElementIds: []
      } as unknown as NonNullable<CityDocument["markets"]>[number]
    ],
    elements: []
  };
}

describe("CE import adapter", () => {
  it("maps CE facility hints to City Simulator shop types", () => {
    expect(mapCeFacilityToShopType({ pool: "baking" })).toBe("bakery");
    expect(mapCeFacilityToShopType({ pool: "butchery" })).toBe("butcher");
    expect(mapCeFacilityToShopType({ pool: "fishmongery" })).toBe("butcher");
    expect(mapCeFacilityToShopType({ modelId: "village-well" })).toBe("well");
    expect(mapCeFacilityToShopType({ label: "Market Plaza" })).toBe("market");
    expect(mapCeFacilityToShopType({ label: "Guild Market Hall" })).toBe("guild");
    expect(mapCeFacilityToShopType({ label: "Coaching Inn" })).toBe("tavern");
    expect(mapCeFacilityToShopType({ pool: "tailoring" })).toBe("craft");
    expect(mapCeFacilityToShopType({ id: "civic:church", modelId: "parish-church" })).toBe("church");
    expect(mapCeFacilityToShopType({ pool: "milling" })).toBe("mill");
    expect(mapCeFacilityToShopType({ label: "Port Warehouse" })).toBe("warehouse");
    expect(mapCeFacilityToShopType({ pool: "blacksmithing" })).toBe("smithy");
    // Tannery with "trade-workshop" in modelId must map to tannery, never market
    expect(
      mapCeFacilityToShopType({
        id: "urban:population-facility:workshop:tanning:0",
        modelId: "trade-workshop.dedicated-wet-tannery",
        label: "Wet Tannery"
      })
    ).toBe("tannery");
    expect(mapCeFacilityToShopType({ pool: "limeAndTile", modelId: "trade-workshop.dedicated-lime-tile-yard" })).toBe(
      "kiln"
    );
    expect(mapCeFacilityToShopType({ label: "Empty Monument" })).toBeNull();
  });

  it("imports VectorCityDocument with wall, roads, fabric houses, and mapped shops", () => {
    const doc = makeMinimalVectorDoc();
    const { imported, coverage } = evaluateCeDocumentCoverage(doc);

    expect(imported.summary.sourceFormat).toBe("vector-city");
    expect(imported.layout.wallPolygon.length).toBeGreaterThanOrEqual(16);
    expect(imported.layout.nodes.length).toBeGreaterThanOrEqual(3);
    expect(imported.layout.edges.length).toBeGreaterThanOrEqual(2);
    expect(imported.layout.houses.length).toBe(3); // 2 fabric houses + 1 housing placement
    expect(imported.shops.map(s => s.type).sort()).toEqual(["bakery", "well"]);
    // CE is Y-up (bakery y=60 > well y=45), so in Canvas Y-down bakery must have smaller y (further north/up)
    const bakery = imported.shops.find(s => s.type === "bakery")!;
    const well = imported.shops.find(s => s.type === "well")!;
    expect(bakery.y).toBeLessThan(well.y);
    expect(coverage.averageComfort).toBeGreaterThan(0.25);
  });

  it("extracts urban wells and environment facilities (tannery, guild, inn, mill, warehouse, church, market)", () => {
    const doc = makeMinimalVectorDoc();
    doc.placements.pTannery = {
      id: "urban:population-facility:workshop:tanning:0",
      modelId: "trade-workshop.dedicated-wet-tannery",
      position: [260, 40],
      facingDegrees: 0,
      origin: "automatic",
      editPolicy: "editable",
      site: { outer: [], holes: [] },
      accesses: [],
      building: {
        kind: "facility",
        label: "Wet Tannery",
        districtId: "tanners-row",
        provenance: "bv",
        dimensionSource: "bv",
        footprint: [],
        reserved: [],
        entrances: [],
        dwellings: 0,
        floorFootprintMeters2: 80,
        storeys: 1,
        residentialShare: 0
      }
    };
    doc.urban = {
      wells: [
        {
          id: "w1",
          kind: "well",
          name: "Square Well",
          center: [140, 55],
          radius: 2,
          footprint: [],
          access: [],
          placement: "neighborhood",
          use: "domestic"
        }
      ]
    } as unknown as VectorCityDocument["urban"];
    doc.environment = {
      features: {
        "feature:civic-plaza": {
          id: "feature:civic-plaza",
          kind: "market",
          boundary: {
            outer: [
              [90, 40],
              [110, 40],
              [110, 60],
              [90, 60]
            ],
            holes: []
          },
          access: { pathId: "road1", segmentId: "s1", t: 0.5 },
          entrance: [100, 50],
          connector: [],
          pathIds: [],
          placementIds: [],
          pieces: [],
          settings: { density: 1, heightMeters: 4, activity: "market-day", culture: "stone", moatWidthMeters: 0 },
          editPolicy: "editable"
        }
      },
      guilds: {
        halls: [
          {
            id: "gh1",
            domain: "textiles",
            name: "Weavers Hall",
            practitioners: 10,
            year: 1300,
            footprint: [
              [80, 50],
              [90, 50],
              [90, 60],
              [80, 60]
            ],
            ridge: [
              [80, 55],
              [90, 55]
            ]
          }
        ],
        yards: [
          {
            id: "gy1",
            domain: "masonry",
            kind: "limeKiln",
            name: "Lime Kiln",
            practitioners: 4,
            year: 1300,
            polygon: [
              [250, 70],
              [260, 70],
              [260, 80],
              [250, 80]
            ]
          }
        ]
      },
      inns: [
        {
          id: "inn1",
          kind: "inn",
          name: "Gate Inn",
          stableSpaces: 12,
          count: 1,
          year: 1300,
          footprint: [
            [-60, 45],
            [-50, 45],
            [-50, 55],
            [-60, 55]
          ],
          court: [],
          entrance: [
            [-55, 45],
            [-55, 50]
          ],
          stalls: []
        }
      ],
      commerce: {
        yards: [],
        warehouses: [
          {
            id: "wh1",
            layout: "quayRow",
            name: "Quay Store",
            footprint: [
              [220, 40],
              [230, 40],
              [230, 50],
              [220, 50]
            ],
            areaM2: 100,
            storeys: 2,
            mainGoods: [],
            queuedSlots: 2,
            year: 1300
          }
        ]
      },
      landmarks: {
        windmills: [
          {
            id: "wm1",
            kind: "post",
            name: "Hill Mill",
            center: [240, 90],
            baseRadius: 5,
            facing: 0,
            sailAngle: 0,
            sailLength: 8
          }
        ],
        gallows: []
      },
      hidden: []
    };

    const res = importVectorCityDocument(doc);
    const types = res.shops.map(s => s.type);
    expect(types).toContain("tannery");
    expect(types).toContain("kiln");
    expect(types).toContain("guild");
    expect(types).toContain("tavern");
    expect(types).toContain("market");
    expect(types).toContain("warehouse");
    expect(types).toContain("mill");
    expect(types.filter(t => t === "well").length).toBe(2);
    // Tannery must not be miscounted as market
    expect(types.filter(t => t === "market").length).toBe(1);
  });

  it("houses a compound's core people at its structures and keeps its camp off the shops (burg-group plan §6.3)", () => {
    const doc = makeMinimalVectorDoc();
    const barracks = { ...Object.values(doc.placements)[0], id: "urban:compound:camp:barracks:0" };
    barracks.position = [40, 56];
    barracks.modelId = "compound-facility.barracks";
    barracks.building = { ...barracks.building!, kind: "facility", pool: undefined, label: "Camp barracks" };
    doc.placements[barracks.id] = barracks;
    doc.environment = {
      features: {},
      hidden: [],
      inns: [
        {
          id: "compound-han-0",
          kind: "caravanserai",
          footprint: [
            [150, 60],
            [170, 60],
            [170, 80],
            [150, 80]
          ]
        }
      ]
    } as unknown as VectorCityDocument["environment"];
    const entries = [
      { id: barracks.id, role: "camp", capacity: 24, housed: 24 },
      { id: "compound-han-0", role: "caravanseraiMain", capacity: 380, housed: 2 }
    ];
    doc.urban = {
      report: { coreHousedPopulation: 26 },
      compound: { group: "fort", housingTargetPopulation: 0, entries }
    } as unknown as VectorCityDocument["urban"];

    const dots = compoundResidentDots(doc);
    // 26 people make five dots of five; the han's two people still get one.
    expect(dots.map(d => d.population).reduce((a, b) => a + b, 0)).toBe(25);
    expect(dots.filter(d => d.x === 40).length).toBe(4);
    expect(dots.filter(d => d.x === 160).length).toBe(1);
    expect(verifyCeImportFidelity(doc).facilities.unmappedPlacements).toEqual([]);
    expect(importVectorCityDocument(doc).shops.some(s => s.type === "tavern")).toBe(true);
  });

  it("imports mesh CityDocument via both direct call and JSON parser", () => {
    const doc = makeMinimalMeshDoc();
    const direct = importMeshCityDocument(doc);
    expect(direct.summary.sourceFormat).toBe("city-editor");
    expect(direct.layout.houses.length).toBe(1);
    expect(direct.shops.map(s => s.type).sort()).toEqual(["bakery", "market"]);

    const fromJson = parseAndImportCeJson(JSON.stringify(doc));
    expect(fromJson).not.toBeNull();
    expect(fromJson?.shops.length).toBe(2);
    expect(parseAndImportCeJson("{invalid")).toBeNull();
    expect(parseAndImportCeJson(JSON.stringify({ format: "unknown" }))).toBeNull();
  });

  it("handles VectorCityDocument JSON parsing round-trip", () => {
    const doc = makeMinimalVectorDoc();
    const res = parseAndImportCeJson(JSON.stringify(doc));
    expect(res).not.toBeNull();
    expect(res?.summary.sourceFormat).toBe("vector-city");
    expect(importVectorCityDocument(doc).layout.totalPopulation).toBe(res?.layout.totalPopulation);
  });

  it("excludes non-road water gate nodes, preserves nearest-node snapping, and connects T-junctions", () => {
    const doc = makeMinimalVectorDoc();
    // Add an isolated water gate node in the river (not referenced by connections.edges)
    doc.connections.nodes.nWaterGate = { id: "nWaterGate", position: [200, 120], anchors: [] };
    doc.connections.gates.gWater = {
      id: "gWater",
      wallPathId: "wall1",
      nodeId: "nWaterGate",
      anchor: { pathId: "wall1", segmentId: "s0", t: 0.25 },
      widthMeters: 10,
      kind: "water"
    };
    // Add two riverbank streets 11m and 13m away from the water gate (must NOT merge across the river)
    // plus a T-junction street touching road1 at [150, 50] (interior of edge n1[100,50] -> n2[280,50])
    doc.fabric!.districts = {
      dBank: {
        id: "dBank",
        origin: [0, 0],
        streets: {
          widths: [3, 3, 3],
          offsets: [0, 2, 4],
          coords: [
            // West bank ending 11m from nWaterGate(200,120)
            17000, 12000, 18900, 12000,
            // East bank ending 13m from nWaterGate(200,120)
            21300, 12000, 23000, 12000,
            // T-junction touching road1 at (150, 50) going north to (150, 90)
            15000, 5000, 15000, 9000
          ]
        }
      }
    };

    const res = importVectorCityDocument(doc);
    // West bank and east bank must remain disconnected (no phantom bridge through water gate)
    const adj = new Map<number, number[]>();
    for (const n of res.layout.nodes) adj.set(n.id, []);
    for (const e of res.layout.edges) {
      adj.get(e.a)!.push(e.b);
      adj.get(e.b)!.push(e.a);
    }
    const shiftX = (x: number) => x - 100;
    const findNode = (wx: number, wy: number) =>
      res.layout.nodes.find(n => Math.hypot(n.x - shiftX(wx), n.y - -(wy - 50)) < 2);

    const westBank = findNode(189, 120);
    const eastBank = findNode(213, 120);
    expect(westBank).toBeDefined();
    expect(eastBank).toBeDefined();

    // BFS from westBank must not reach eastBank
    const visited = new Set<number>([westBank!.id]);
    const queue = [westBank!.id];
    while (queue.length > 0) {
      const u = queue.pop()!;
      for (const v of adj.get(u) ?? []) {
        if (!visited.has(v)) {
          visited.add(v);
          queue.push(v);
        }
      }
    }
    expect(visited.has(eastBank!.id)).toBe(false);

    // T-junction node at (150, 50) must be connected to road1's n1 (100, 50) via split edge
    const tBase = findNode(150, 50);
    const roadN1 = findNode(100, 50);
    expect(tBase).toBeDefined();
    expect(roadN1).toBeDefined();
    expect(adj.get(tBase!.id)).toContain(roadN1!.id);
  });

  it("verifies CE-to-CS import fidelity including cell lanes and reports zero discrepancies on clean imports", () => {
    const doc = makeMinimalVectorDoc();
    doc.fabric!.cells.cell1.lanes = {
      widths: [3],
      offsets: [0],
      // Lane running south from road1 at (100, 50) to (100, 20)
      coords: [0, 0, 0, -3000]
    };

    const report = verifyCeImportFidelity(doc);
    expect(report.ok).toBe(true);
    expect(report.ceRoadSegments.lane).toBe(1);
    expect(report.missingRoads.count).toBe(0);
    expect(report.phantomEdges.count).toBe(0);
    expect(report.unbridgedRiverCrossings).toHaveLength(0);
    expect(report.wallWaterViolations).toHaveLength(0);
  });

  it("flags walls protruding over sea water while allowing shoreline sea-walls and short river crossings", () => {
    // 1. Wall protruding into sea (fmg-coast:0) must fail verification
    const seaDoc = makeMinimalVectorDoc();
    seaDoc.site = {
      domain: { outer: [], holes: [] },
      water: [
        {
          id: "fmg-coast:0",
          polygons: [
            {
              outer: [
                [150, -300],
                [500, -300],
                [500, 300],
                [150, 300]
              ],
              holes: []
            }
          ]
        }
      ],
      fixedPaths: []
    };
    const seaReport = verifyCeImportFidelity(seaDoc);
    expect(seaReport.ok).toBe(false);
    expect(seaReport.wallWaterViolations).toHaveLength(1);
    expect(seaReport.wallWaterViolations[0].kind).toBe("sea");
    expect(seaReport.wallWaterViolations[0].wallId).toBe("wall1");
    expect(seaReport.wallWaterViolations[0].maxDepthMeters).toBeGreaterThan(100);

    // 2. Sea boundary touching the outer wall edge within 1m must be allowed
    const shoreDoc = makeMinimalVectorDoc();
    shoreDoc.site = {
      domain: { outer: [], holes: [] },
      water: [
        {
          id: "fmg-coast:0",
          polygons: [
            {
              outer: [
                [399, -300],
                [600, -300],
                [600, 300],
                [399, 300]
              ],
              holes: []
            }
          ]
        }
      ],
      fixedPaths: []
    };
    const shoreReport = verifyCeImportFidelity(shoreDoc);
    expect(shoreReport.wallWaterViolations).toHaveLength(0);

    // 3. Narrow river crossing the wall perpendicularly must be allowed
    const riverDoc = makeMinimalVectorDoc();
    riverDoc.paths.river1 = {
      id: "river1",
      role: "river",
      revision: 0,
      origin: "automatic",
      editPolicy: "editable",
      width: { leftMeters: 8, rightMeters: 8, stations: [] },
      source: {
        kind: "curve",
        closed: false,
        segments: [{ id: "rs0", kind: "line", from: [100, -300], to: [100, 300] }]
      }
    };
    riverDoc.site = {
      domain: { outer: [], holes: [] },
      water: [
        {
          id: "river-water:0",
          riverPathId: "river1",
          polygons: [
            {
              outer: [
                [92, -300],
                [108, -300],
                [108, 300],
                [92, 300]
              ],
              holes: []
            }
          ]
        }
      ],
      fixedPaths: []
    };
    const riverReport = verifyCeImportFidelity(riverDoc);
    expect(riverReport.wallWaterViolations).toHaveLength(0);
  });

  it("preserves short fabric lanes (< 1.5m) instead of collapsing them onto their own start node", () => {
    const doc = makeMinimalVectorDoc();
    doc.fabric!.cells.cell1.lanes = {
      widths: [3],
      offsets: [0],
      // Isolated 1.0m lane at (180, 120) -> (181, 120), shorter than default 1.5m merge radius
      coords: [8000, 7000, 8100, 7000]
    };

    const report = verifyCeImportFidelity(doc);
    expect(report.ok).toBe(true);
    expect(report.missingRoads.count).toBe(0);
    expect(report.phantomEdges.count).toBe(0);
  });

  it("preserves L-shaped road path geometry even when connections.edges only links endpoints", () => {
    const doc = makeMinimalVectorDoc();
    // Add an L-shaped road path from (200, 50) -> (200, 150) -> (260, 150)
    doc.paths["urban-tanners-lane:0"] = {
      id: "urban-tanners-lane:0",
      role: "road",
      revision: 0,
      origin: "automatic",
      editPolicy: "editable",
      width: { leftMeters: 2, rightMeters: 2, stations: [] },
      source: {
        kind: "curve",
        closed: false,
        segments: [
          { id: "segment:0", kind: "line", from: [200, 50], to: [200, 150] },
          { id: "segment:1", kind: "line", from: [200, 150], to: [260, 150] }
        ]
      }
    };
    doc.connections.nodes.nTannerEnd = { id: "nTannerEnd", position: [260, 150], anchors: [] };
    doc.connections.edges.eTanner = {
      id: "eTanner",
      pathId: "urban-tanners-lane:0",
      fromNodeId: "n2",
      toNodeId: "nTannerEnd",
      lengthMeters: 160
    };

    const report = verifyCeImportFidelity(doc);
    expect(report.ok).toBe(true);
    expect(report.missingRoads.count).toBe(0);
    expect(report.phantomEdges.count).toBe(0);

    // Ensure the L-corner at CE(200, 150) exists in the imported CS graph
    const imported = importVectorCityDocument(doc);
    const corner = imported.layout.nodes.find(
      n => Math.hypot(n.x + imported.originOffset.x - 200, -n.y + imported.originOffset.y - 150) < 1
    );
    expect(corner).toBeDefined();
  });
});
