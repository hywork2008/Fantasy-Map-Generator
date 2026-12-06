import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import type { SimulationContext } from "@/context/simulationContext";
import type { WorldContext } from "@/context/worldContext";
import { createUrbanMorphology } from "@/utils/urbanMorphology";
import { rewriteArchiveJson, withCurrentSimulationState } from "./fixtures/currentSimulationState";
import { createPresentationData } from "./presentationData";
import {
  ChunkedWorldCodecAdapter,
  createWorldDocument,
  LegacyMapCodecAdapter,
  WORLD_ARCHIVE_SCHEMA_VERSION
} from "./worldArchive";

function sampleWorld(): WorldContext {
  return {
    mapId: 42,
    seed: "archive-seed",
    pack: {
      cells: { i: new Uint16Array([0, 1]), state: new Uint16Array([1, 2]), pop: new Float32Array([1.5, 2.25]) },
      burgs: [],
      states: [{ i: 0 }, { i: 1 }, { i: 2 }]
    },
    grid: { cells: { h: new Uint8Array([20, 30]) } }
  } as unknown as WorldContext;
}

function sampleSimulation(): SimulationContext {
  return withCurrentSimulationState({ currentYear: 100, currentMonth: 2, currentDay: 3, tickCount: 4 }, 2);
}

describe("ChunkedWorldCodecAdapter", () => {
  it("round-trips typed arrays and unknown extension chunks without SVG", async () => {
    const world = sampleWorld();
    world.pack.settlementFoundation = {
      regions: [{ id: 0, kind: "river", center: 0, cells: [0, 1] }],
      nodes: [
        { id: 0, regionId: 0, cell: 0, role: "center", score: 10 },
        { id: 1, regionId: 0, cell: 1, role: "village", score: 5 }
      ],
      links: [{ fromNodeId: 0, toNodeId: 1, kind: "river" }]
    };
    const document = createWorldDocument(world, sampleSimulation(), createPresentationData(), [
      {
        extensionId: "uninstalled-extension",
        schemaVersion: 3,
        mediaType: "application/octet-stream",
        bytes: new Uint8Array([1, 2, 3, 255]),
        checksum: "3e6f9aae16382bf563d8991b6da1b92213911f0dd5deea3ecaccf2f35a56794a",
        coreReferences: "unknown"
      }
    ]);
    const codec = new ChunkedWorldCodecAdapter();
    const blob = await codec.encode(document);
    const header = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    const staged = await codec.decode({ header, blob });

    expect(staged.document.world.pack.cells.state).toEqual(new Uint16Array([1, 2]));
    expect(staged.document.world.pack.cells.pop).toEqual(new Float32Array([1.5, 2.25]));
    expect(staged.document.world.pack.settlementFoundation).toEqual(world.pack.settlementFoundation);
    expect(staged.document.opaqueExtensionChunks).toHaveLength(1);
    expect(staged.document.opaqueExtensionChunks[0]?.bytes).toEqual(new Uint8Array([1, 2, 3, 255]));

    const rewritten = await codec.encode(staged.document);
    const rewrittenStage = await codec.decode({
      header: new Uint8Array(await rewritten.slice(0, 4).arrayBuffer()),
      blob: rewritten
    });
    expect(rewrittenStage.document.opaqueExtensionChunks[0]?.bytes).toEqual(new Uint8Array([1, 2, 3, 255]));
  });

  it("preserves rural textile capacity and livestock feed ledgers across a save and reload", async () => {
    const simulation = sampleSimulation();
    simulation.extensions = {
      economy: {
        householdTextileWorkers: Float32Array.from([12.5, 0]),
        textileCommissions: {
          1: {
            marketId: 1,
            year: 1000,
            month: 4,
            garments: 0.1,
            blankets: 0,
            garmentSpending: 2,
            blanketSpending: 0,
            materialSpending: 1.5,
            serviceSpending: 0.5,
            jobs: [
              {
                burgId: 1,
                inputGoodId: 1,
                inputUnits: 0.1,
                productGoodId: 2,
                productUnits: 0.1,
                materialPayment: 1.5,
                servicePayment: 0.5,
                laborPoints: 0.0972,
                status: "delivered"
              }
            ]
          }
        },
        urbanCraftCapacity: {
          1: {
            burgId: 1,
            marketId: 1,
            year: 1000,
            month: 4,
            calibrated: true,
            populationRate: 1000,
            workforcePoints: 3,
            chargedPoints: 2,
            unusedPoints: 1,
            overusedPoints: 0,
            textilePoints: 0.5
          }
        },
        livestockFeed: {
          0: {
            hayKg: 1200,
            harvestPeriod: 240,
            feedPeriod: 240,
            coverage: 0.9,
            samples: [
              {
                period: 240,
                requiredKg: 100,
                fedKg: 90,
                purchasedKg: 20,
                soldKg: 0,
                harvestLossKg: 5,
                storageLossKg: 12
              }
            ]
          }
        },
        markets: [
          {
            i: 1,
            centerBurgId: 0,
            color: "",
            goods: {},
            textileLedger: { ruralHomeProduction: 0.25, cumulativeRuralHomeProduction: 2.5 },
            ruralTextileProduction: {
              garments: 0.25,
              blankets: 1,
              garmentSpending: 2,
              blanketSpending: 1,
              purchasedClothGarments: 0.1,
              purchasedClothBlankets: 0.5,
              purchasedClothSpending: 1,
              beddingDiagnostic: {
                householdBudget: 10,
                wardrobeNeedLots: 1,
                wardrobeHomeLots: 0.25,
                wardrobeSpending: 2,
                remainingWardrobeCost: 7.5,
                beddingBudget: 0.5,
                laborAfterGarments: 2.5,
                blanketNeedLots: 1,
                finishedBlanketStock: 0,
                routes: [
                  {
                    inputGoodId: 1,
                    weavesCloth: true,
                    inputPrice: 1,
                    inputStock: 1,
                    needLimitLots: 1,
                    cashLimitLots: 0.5,
                    stockLimitLots: 1,
                    laborLimitLots: 0.25,
                    producedLots: 0.25,
                    belowPaymentPrecision: false
                  }
                ]
              },
              laborUsed: 10,
              laborCapacity: 12.5
            }
          }
        ]
      }
    };
    const codec = new ChunkedWorldCodecAdapter();
    const blob = await codec.encode(createWorldDocument(sampleWorld(), simulation, createPresentationData(), []));
    const restored = await codec.decode({ header: new Uint8Array(await blob.slice(0, 4).arrayBuffer()), blob });
    expect(restored.document.simulation.extensions?.economy).toEqual(simulation.extensions.economy);
  });

  it("preserves converged route geometry and its source for bridge revalidation on load", async () => {
    const world = sampleWorld();
    const points: [number, number, number][] = [
      [0, 0, 0],
      [1, 0, 1]
    ];
    world.pack.routes = [
      {
        i: 0,
        group: "roads",
        feature: 0,
        points,
        cells: [0, 1],
        riverRoadConvergence: {
          originalPoints: structuredClone(points),
          pointsKey: JSON.stringify(points),
          burgIds: [1]
        }
      }
    ];
    const codec = new ChunkedWorldCodecAdapter();
    const blob = await codec.encode(createWorldDocument(world, sampleSimulation(), createPresentationData(), []));
    const restored = await codec.decode({ header: new Uint8Array(await blob.slice(0, 4).arrayBuffer()), blob });
    expect(restored.document.world.pack.routes).toEqual(world.pack.routes);
  });

  it("rejects an opaque extension chunk with a checksum that does not match its bytes", async () => {
    const document = createWorldDocument(sampleWorld(), sampleSimulation(), createPresentationData(), [
      {
        extensionId: "broken-extension",
        schemaVersion: 1,
        mediaType: "application/octet-stream",
        bytes: new Uint8Array([1]),
        checksum: "not-a-checksum",
        coreReferences: []
      }
    ]);

    await expect(new ChunkedWorldCodecAdapter().encode(document)).rejects.toThrow("checksum mismatch");
  });

  it("rejects malformed entity tables before encoding an archive", async () => {
    const document = createWorldDocument(sampleWorld(), sampleSimulation(), createPresentationData(), []);
    (document.world.pack as unknown as Record<string, unknown>).states = [{ i: 0 }, null];

    await expect(new ChunkedWorldCodecAdapter().encode(document)).rejects.toThrow("pack.states[1] must be a record");
  });

  it("rejects dense columns and foreign keys that do not match the topology", async () => {
    const document = createWorldDocument(sampleWorld(), sampleSimulation(), createPresentationData(), []);
    (document.world.pack.cells as unknown as Record<string, unknown>).biomeCode = new Uint8Array([1]);

    await expect(new ChunkedWorldCodecAdapter().encode(document)).rejects.toThrow("pack.cells.biomeCode has length 1");

    (document.world.pack.cells as unknown as Record<string, unknown>).biomeCode = new Uint8Array([1, 1]);
    (document.world.pack.cells as unknown as Record<string, unknown>).state = new Uint16Array([1, 9]);
    await expect(new ChunkedWorldCodecAdapter().encode(document)).rejects.toThrow(
      "pack.cells.state references missing entity 9"
    );
  });

  it("rejects entity records that point outside the topology", async () => {
    const document = createWorldDocument(sampleWorld(), sampleSimulation(), createPresentationData(), []);
    (document.world.pack as unknown as Record<string, unknown>).burgs = [{ i: 1, cell: 9, state: 1 }];

    await expect(new ChunkedWorldCodecAdapter().encode(document)).rejects.toThrow(
      "pack.burgs[0].cell references missing entity 9"
    );
  });

  it("rejects network records with invalid cell references", async () => {
    const document = createWorldDocument(sampleWorld(), sampleSimulation(), createPresentationData(), []);
    (document.world.pack as unknown as Record<string, unknown>).rivers = [{ i: 1, source: 0, mouth: 1, cells: [0, 8] }];

    await expect(new ChunkedWorldCodecAdapter().encode(document)).rejects.toThrow(
      "pack.rivers[0].cells references missing entity 8"
    );
  });

  it("round-trips harbours and rejects a harbour that names a missing burg", async () => {
    const harbour = {
      i: 0,
      burg: 1,
      kind: "estuary",
      waterFeature: null,
      cell: 1,
      quay: [1.5, 2.5],
      normal: [0, 1],
      vessels: ["sea", "river"],
      status: "valid",
      frontages: [],
      source: "port-flags"
    };
    const world = sampleWorld();
    (world.pack as unknown as Record<string, unknown>).burgs = [0, { i: 1, cell: 1, state: 1 }];
    (world.pack as unknown as Record<string, unknown>).harbours = [harbour];
    const codec = new ChunkedWorldCodecAdapter();
    const blob = await codec.encode(createWorldDocument(world, sampleSimulation(), createPresentationData(), []));
    const staged = await codec.decode({ header: new Uint8Array(await blob.slice(0, 4).arrayBuffer()), blob });
    expect(staged.document.world.pack.harbours).toEqual([harbour]);

    const broken = createWorldDocument(sampleWorld(), sampleSimulation(), createPresentationData(), []);
    (broken.world.pack as unknown as Record<string, unknown>).harbours = [{ ...harbour, burg: 7 }];
    await expect(codec.encode(broken)).rejects.toThrow("pack.harbours[0].burg references missing entity 7");
  });

  it("rejects malformed host-known extension slices before encoding", async () => {
    const document = createWorldDocument(sampleWorld(), sampleSimulation(), createPresentationData(), []);
    document.simulation.extensions = {
      economy: { good: new Uint16Array([1]) }
    };

    await expect(new ChunkedWorldCodecAdapter().encode(document)).rejects.toThrow(
      "simulation.extensions.economy.good has length 1; expected 2"
    );

    document.simulation.extensions = { nobility: { rulerIdByState: { 9: 1 } } };
    await expect(new ChunkedWorldCodecAdapter().encode(document)).rejects.toThrow(
      "simulation.extensions.nobility.rulerIdByState references missing entity 9"
    );
  });

  it("round-trips populationLoss, navalTechBonus, frontier state, and extension tick maps", async () => {
    const simulation = sampleSimulation();
    simulation.populationLoss = {
      simDay: 12.5,
      history: [
        {
          day: 12,
          byState: { 1: { combat: 10, famine: 0, natural: 2, other: 0, total: 12 } },
          combatByCell: { 0: 10 }
        }
      ]
    };
    simulation.navalTechBonus = { 1: 1.3 };
    simulation.frontier = {
      cellStages: new Uint8Array([1, 0]),
      projects: {
        0: { cellId: 0, stateId: 1, stage: 1, establishedYear: 100, supportYears: 1, failedSupportYears: 0 }
      },
      lastEvaluatedYear: 101,
      budgetByState: { 1: 80 },
      stateCooldownUntilYear: { 1: 102 },
      governanceByState: {},
      seaborneBeachheadsByState: { 1: [1] },
      resourceClaimsByCell: {},
      applicantPoolByState: { 1: { maleAdults: 2, femaleAdults: 3 } },
      incorporatedYearByCell: {}
    };
    simulation.extensions = {
      economy: { forestDepletion: { 0: 0.4, 1: 0.1 } },
      nobility: { voyageIntelBonus: { "1:2": 5 } }
    };

    const document = createWorldDocument(sampleWorld(), simulation, createPresentationData(), []);
    const codec = new ChunkedWorldCodecAdapter();
    const blob = await codec.encode(document);
    const staged = await codec.decode({
      header: new Uint8Array(await blob.slice(0, 4).arrayBuffer()),
      blob
    });

    expect(staged.document.simulation.populationLoss.simDay).toBe(12.5);
    expect(staged.document.simulation.populationLoss.history[0]?.byState[1]?.total).toBe(12);
    expect(staged.document.simulation.populationLoss.history[0]?.combatByCell[0]).toBe(10);
    expect(staged.document.simulation.navalTechBonus[1]).toBe(1.3);
    expect(staged.document.simulation.frontier.cellStages).toEqual(new Uint8Array([1, 0]));
    expect(staged.document.simulation.frontier.projects[0]?.stateId).toBe(1);
    expect(staged.document.simulation.frontier.seaborneBeachheadsByState[1]).toEqual([1]);
    expect(staged.document.simulation.frontier.applicantPoolByState[1]).toEqual({ maleAdults: 2, femaleAdults: 3 });
    expect((staged.document.simulation.extensions.economy as Record<string, unknown>).forestDepletion).toBeUndefined();
    expect(
      (staged.document.simulation.extensions.nobility as { voyageIntelBonus: Record<string, number> }).voyageIntelBonus
    ).toEqual({ "1:2": 5 });
  });

  it("fills state older archives lack on decode, and refuses to encode a document without it", async () => {
    const document = createWorldDocument(sampleWorld(), sampleSimulation(), createPresentationData(), []);
    const codec = new ChunkedWorldCodecAdapter();
    const current = await codec.encode(document);
    const withoutSimulationState = await rewriteArchiveJson(current, "simulation/core.json", simulation => {
      for (const key of ["populationLoss", "funeral", "navalTechBonus", "technology", "wilderness"])
        delete simulation[key];
      const frontier = simulation.frontier as Record<string, unknown>;
      delete frontier.governanceByState;
      delete frontier.seaborneBeachheadsByState;
      delete frontier.applicantPoolByState;
    });
    const blob = await rewriteArchiveJson(withoutSimulationState, "presentation.json", presentation => {
      delete presentation.layerOrder;
      delete presentation.overlays;
    });
    const staged = await codec.decode({
      header: new Uint8Array(await blob.slice(0, 4).arrayBuffer()),
      blob
    });

    expect(staged.document.simulation.populationLoss).toEqual({ simDay: 0, history: [] });
    expect(staged.document.simulation.funeral).toEqual({
      seeded: false,
      remainsByCell: {},
      pendingMaterialsByCell: {},
      raisedByCell: {}
    });
    expect(staged.document.simulation.navalTechBonus).toEqual({});
    expect(staged.document.simulation.technology).toEqual({ lastEvaluatedYear: null, progress: [] });
    expect(staged.document.simulation.wilderness.pestSuppressionByCell).toEqual({});
    expect(staged.document.simulation.frontier.cellStages).toEqual(new Uint8Array([0, 0]));
    expect(staged.document.simulation.frontier.governanceByState).toEqual({});
    expect(staged.document.simulation.frontier.seaborneBeachheadsByState).toEqual({});
    expect(staged.document.simulation.frontier.applicantPoolByState).toEqual({});
    expect(staged.document.presentation.layerOrder).toEqual([]);
    expect(staged.document.presentation.overlays).toEqual({});

    // A live document always carries them; one without them is refused, not filled, on save.
    delete (document.simulation as { populationLoss?: unknown }).populationLoss;
    await expect(codec.encode(document)).rejects.toThrow("Archive simulation.populationLoss must be a record");
  });

  it("migrates a v1 archive without a settlement pattern to standard", async () => {
    const world = sampleWorld();
    world.options = {
      pinNotes: false,
      winds: [0, 0, 0, 0, 0, 0],
      temperatureEquator: 0,
      temperatureNorthPole: 0,
      temperatureSouthPole: 0,
      stateLabelsMode: "auto",
      showBurgPreview: true,
      burgs: { groups: [] },
      initialSettlementPattern: "dense"
    };
    const codec = new ChunkedWorldCodecAdapter();
    const archive = await codec.encode(createWorldDocument(world, sampleSimulation(), createPresentationData(), []));
    const zip = await JSZip.loadAsync(await archive.arrayBuffer());
    const manifestFile = zip.file("manifest.json");
    const worldFile = zip.file("map/world.json");
    if (!manifestFile || !worldFile) throw new Error("test archive is incomplete");

    const manifest = JSON.parse(await manifestFile.async("text")) as Record<string, unknown>;
    manifest.schemaVersion = 1;
    zip.file("manifest.json", JSON.stringify(manifest));
    const serializedWorld = JSON.parse(await worldFile.async("text")) as { options: Record<string, unknown> };
    delete serializedWorld.options.initialSettlementPattern;
    zip.file("map/world.json", JSON.stringify(serializedWorld));
    const v1Archive = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });

    const staged = await codec.decode({
      header: new Uint8Array(await v1Archive.slice(0, 4).arrayBuffer()),
      blob: v1Archive
    });

    expect(WORLD_ARCHIVE_SCHEMA_VERSION).toBe(2);
    expect(staged.document.schemaVersion).toBe(WORLD_ARCHIVE_SCHEMA_VERSION);
    expect(staged.document.world.options.initialSettlementPattern).toBe("standard");
    expect(staged.document.world.options.frontierStartMode).toBe("landOrigin");
    expect(staged.document.world.options.frontierPolitySpacing).toBe("dispersed");
  });

  it("migrates a v2 archive's legacy option names before world.replace", async () => {
    const world = sampleWorld();
    world.options = { ...world.options, initialPolityScope: "capital" };
    delete world.options.initialPolityRealmSize;
    delete world.options.frontierStartMode;
    delete world.options.frontierPolitySpacing;
    const codec = new ChunkedWorldCodecAdapter();
    const blob = await codec.encode(createWorldDocument(world, sampleSimulation(), createPresentationData(), []));
    const staged = await codec.decode({ header: new Uint8Array(await blob.slice(0, 4).arrayBuffer()), blob });

    // Readers take these from the map as they are (load-migration.md M6).
    const options = staged.document.world.options;
    expect(options.initialPolityRealmSize).toBe(1);
    expect(options.initialPolityScope).toBeUndefined();
    expect(options.frontierStartMode).toBe("landOrigin");
    expect(options.frontierPolitySpacing).toBe("dispersed");
  });

  it("stages a legacy positional map without changing live state", async () => {
    const legacy = '1.0.0|license\r\nsettings\r\n<svg id="map">\r\n</svg>';
    const staged = await new LegacyMapCodecAdapter().decode({
      header: new Uint8Array([0]),
      blob: new Blob([legacy])
    });

    expect(staged.mapData).toEqual(["1.0.0|license", "settings", '<svg id="map">\n</svg>']);
  });
});

describe("character expertise archive", () => {
  it("round-trips host languages and character expertise without rerolling or double storing practice", async () => {
    const world = sampleWorld();
    world.pack.cultures = [{ i: 1, name: "Shared culture", base: 1, shield: "round" }];
    world.pack.languageWorld = {
      version: 1,
      languages: [{ id: "trade", name: "Trade tongue", scriptIds: ["letters"] }],
      scripts: [{ id: "letters", name: "Letters" }],
      cultures: [
        {
          cultureId: 1,
          languages: [{ languageId: "trade", share: 1 }],
          literaryLanguageIds: [],
          liturgicalLanguageIds: []
        }
      ],
      states: [
        {
          stateId: 1,
          administrativeLanguageIds: ["trade"],
          courtLanguageIds: [],
          diplomaticLanguageIds: ["trade"],
          recognizedLanguageIds: []
        }
      ]
    };
    const simulation = sampleSimulation();
    simulation.extensions = {
      characters: {
        characters: [
          {
            i: 1,
            skills: { martial: 70 },
            specializations: {
              version: 1,
              domains: [
                { domainId: "martial.command", knowledge: 90, practice: 0 },
                {
                  domainId: "engineering.metallurgy.blacksmithing",
                  practiceRef: { owner: "economy", domain: "blacksmithing" }
                }
              ],
              languages: [
                {
                  languageId: "trade",
                  listening: 80,
                  speaking: 60,
                  literacy: [{ scriptId: "letters", reading: 70, writing: 20 }],
                  acquisition: "native"
                }
              ],
              familiarities: [],
              experience: [],
              experienceYears: {}
            }
          }
        ]
      }
    };
    const document = createWorldDocument(world, simulation, createPresentationData(), []);
    const codec = new ChunkedWorldCodecAdapter();
    const blob = await codec.encode(document);
    const result = await codec.decode({ header: new Uint8Array(await blob.slice(0, 4).arrayBuffer()), blob });
    expect(result.document.world.pack.languageWorld).toEqual(world.pack.languageWorld);
    expect(result.document.simulation.extensions.characters).toEqual(simulation.extensions.characters);
    const invalid = structuredClone(document);
    invalid.world.pack.languageWorld!.languages = [];
    await expect(codec.encode(invalid)).rejects.toThrow();
    const wrongCulture = structuredClone(document);
    wrongCulture.world.pack.languageWorld!.cultures[0].cultureId = 999;
    await expect(codec.encode(wrongCulture)).rejects.toThrow(/cultureId/);
  });
});

it("migrates saved infantry recruitment into infantry and spearmen on archive decode", async () => {
  const world = sampleWorld();
  world.options = {
    military: [{ name: "infantry", icon: "", rural: 0.15, urban: 0.12, power: 1, crew: 1, type: "melee", separate: 0 }]
  } as never;
  const codec = new ChunkedWorldCodecAdapter();
  const document = createWorldDocument(world, sampleSimulation(), createPresentationData(), []);
  const encoded = await codec.encode(document);
  const staged = await codec.decode({ blob: encoded, header: new Uint8Array(await encoded.slice(0, 4).arrayBuffer()) });
  const units = staged.document.world.options.military!;
  expect(units.map(u => u.name)).toEqual(["infantry", "spearmen"]);
  expect(units.reduce((n, u) => n + u.rural, 0)).toBeCloseTo(0.15);
  expect(units.reduce((n, u) => n + u.urban, 0)).toBeCloseTo(0.12);
});

describe("non-economic urban history archive", () => {
  it("round-trips lore and observed yearly populations in the host simulation", async () => {
    const profile = createUrbanMorphology({
      seed: "archive-seed",
      burgId: 1,
      year: 100,
      population: 1000,
      capital: false,
      walls: true,
      polityAge: null,
      generationYears: 30,
      polityPower: 0.5,
      defensePressure: 0.2,
      period: "lateMedieval",
      religious: false,
      extramuralBurial: true,
      plaza: false
    });
    const simulation = {
      ...sampleSimulation(),
      burgs: {
        1: {
          urbanMorphology: profile,
          urbanPopulationHistory: [{ year: 100, people: 1000, source: "observed" as const }]
        }
      }
    };
    const codec = new ChunkedWorldCodecAdapter();
    const document = createWorldDocument(sampleWorld(), simulation, createPresentationData(), []);
    const blob = await codec.encode(document);
    const decoded = await codec.decode({ blob, header: new Uint8Array(await blob.slice(0, 4).arrayBuffer()) });
    expect(decoded.document.simulation.burgs[1].urbanMorphology).toEqual(profile);
    expect(decoded.document.simulation.burgs[1].urbanPopulationHistory).toEqual(
      simulation.burgs[1].urbanPopulationHistory
    );
  });
});
