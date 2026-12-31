import { describe, expect, it } from "vitest";
import { historicLandmarkPrototypes } from "@/city-editor/assets/catalog";
import { syntheticVectorInput } from "@/city-editor/generators/vector/generation/input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "@/city-editor/generators/vector/generation/urban";
import { vectorLandmarkAssets } from "@/city-editor/generators/vector/placedLandmarks";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { parseVectorDocument, serializeVectorDocument } from "@/city-editor/services/io/vector/documentCodec";
import { restoreVectorFreeform, vectorFromFreeform } from "@/city-editor/services/io/vector/freeform";
import type { FreeformCity } from "@/city-editor/types/freeformCity";
import { moveVectorLandmark, placeVectorLandmark, removeVectorLandmark } from "./landmarks";
import {
  addVectorLedgerRiver,
  addVectorLedgerZone,
  ledgerRiverPathId,
  removeVectorLedgerRiver,
  removeVectorLedgerZone,
  vectorLedgerEntries
} from "./ledger";

const site = (): FreeformCity => ({
  format: "fmg-freeform-city",
  version: 1,
  frame: { extentMeters: 400 },
  ground: { version: 1, template: "dome", seed: 1, sampleMeters: 8, parts: [{ kind: "offset", meters: 10 }] },
  sculpt: [],
  plots: [
    {
      id: "pad",
      ownerId: "house",
      outline: [
        [60, 60],
        [76, 60],
        [76, 76],
        [60, 76]
      ],
      levelMeters: 10,
      edge: { kind: "wall" },
      marginMeters: 0
    }
  ],
  placements: [{ id: "house", modelId: "house:mediterranean", position: [68, 68], facingDegrees: 0, plotId: "pad" }],
  ways: [
    {
      id: "road",
      centerline: [
        [-190, 0],
        [190, 0]
      ],
      widthMeters: 6,
      profile: "slope",
      surface: "dirt"
    }
  ],
  rivers: [],
  zones: []
});

describe("the Freeform ledger and landmark tools of the meshless editor (feature parity P9k-3)", () => {
  it("draws a river with a square bridge over the road, refuses skewed and pad crossings, and removes it", () => {
    const doc = vectorFromFreeform(site()),
      { document, riverId } = addVectorLedgerRiver(
        doc,
        [
          [-40, 150],
          [-40, -150]
        ],
        10
      ),
      corridor = document.environment!.terrain!.rivers.find(r => r.id === riverId)!;
    expect(document.paths[ledgerRiverPathId(riverId)].role).toBe("river");
    expect(
      Object.values(document.connections.bridges).filter(b => b.riverAnchor.pathId === ledgerRiverPathId(riverId))
    ).toHaveLength(1);
    // The bed lies its depth under the ground and falls downstream.
    expect(corridor.depthMeters).toBe(1.4);
    expect(corridor.bedMeters[1]).toBeLessThan(corridor.bedMeters[0]);
    expect(vectorTerrain(document).heightAt([-40, 100])).toBeLessThan(10 - 1);
    expect(restoreVectorFreeform(document)).toEqual(site());
    expect(parseVectorDocument(serializeVectorDocument(document))).toEqual(document);
    expect(vectorLedgerEntries(document).rivers).toEqual([riverId]);
    // A river across the road at a slant has no lawful bridge; one through the house's pad is refused.
    expect(() =>
      addVectorLedgerRiver(
        doc,
        [
          [-100, 60],
          [0, -60]
        ],
        8
      )
    ).toThrow("ledger-bridge");
    expect(() =>
      addVectorLedgerRiver(
        doc,
        [
          [68, 150],
          [68, 20]
        ],
        6
      )
    ).toThrow("ledger-plot");
    const removed = removeVectorLedgerRiver(document, riverId);
    expect(removed.paths[ledgerRiverPathId(riverId)]).toBeUndefined();
    expect(Object.keys(removed.connections.bridges)).toHaveLength(0);
    expect(removed.environment!.terrain!.rivers).toHaveLength(0);
  });

  it("draws and removes park, farm and forest zones, and needs hand-graded ground", () => {
    const doc = vectorFromFreeform(site()),
      { document, zoneId } = addVectorLedgerZone(doc, "forest", [
        [-150, 40],
        [-100, 40],
        [-100, 90],
        [-150, 90]
      ]);
    expect(document.regions[`freeform:zone:${zoneId}`].kind).toBe("forest");
    expect(vectorLedgerEntries(document).zones).toEqual([{ id: zoneId, kind: "forest" }]);
    expect(() =>
      addVectorLedgerZone(doc, "park", [
        [0, 0],
        [1, 0],
        [0, 1]
      ])
    ).toThrow("ledger-short");
    expect(() =>
      addVectorLedgerZone(doc, "park", [
        [0, 0],
        [300, 0],
        [0, 30]
      ])
    ).toThrow("ledger-frame");
    const removed = removeVectorLedgerZone(document, zoneId);
    expect(removed.regions[`freeform:zone:${zoneId}`]).toBeUndefined();
    const generated = structuredClone(doc);
    delete generated.environment!.terrain;
    expect(() =>
      addVectorLedgerZone(generated, "park", [
        [0, 0],
        [10, 0],
        [0, 10]
      ])
    ).toThrow("ledger-ground");
  });

  it("places a schematic landmark on free land with its way in from the road, moves it and removes it", () => {
    const doc = vectorFromFreeform(site()),
      sanVitale = historicLandmarkPrototypes.find(a => a.id === "san-vitale-prototype")!;
    // Its west narthex faces south (-y) towards the road, 30 m from it.
    const { document, placementId } = placeVectorLandmark(doc, sanVitale, {
      position: [-120, -60],
      rotationDegrees: 180
    });
    const placed = document.placements[placementId],
      instance = document.environment!.placedLandmarks!.instances[placementId];
    expect(placed.display?.kind).toBe("landmark");
    expect(instance.accessPathIds).toHaveLength(1);
    expect(document.paths[instance.accessPathIds[0]].role).toBe("road");
    expect(placed.accesses[0].pathId).toBe("freeform:way:road");
    expect(parseVectorDocument(serializeVectorDocument(document))).toEqual(document);
    expect(vectorRenderData(document).structures?.some(s => s.owner === placementId && s.kind === "landmark")).toBe(
      true
    );
    // Not over the road, another landmark or the house; not with its entrance turned from every road.
    expect(() => placeVectorLandmark(doc, sanVitale, { position: [-120, 0], rotationDegrees: 180 })).toThrow(
      "landmark-path"
    );
    expect(() => placeVectorLandmark(document, sanVitale, { position: [-150, -60], rotationDegrees: 180 })).toThrow(
      "landmark-occupied"
    );
    expect(() => placeVectorLandmark(doc, sanVitale, { position: [-120, -60], rotationDegrees: 0 })).toThrow(
      "landmark-access"
    );
    const moved = moveVectorLandmark(document, placementId, { position: [-120, 60], rotationDegrees: 0 });
    expect(moved.placements[placementId].position).toEqual([-120, 60]);
    expect(Object.keys(moved.paths).filter(id => id.startsWith(placementId))).toHaveLength(1);
    const removed = removeVectorLandmark(moved, placementId);
    expect(removed.placements[placementId]).toBeUndefined();
    expect(Object.keys(removed.paths).some(id => id.startsWith(placementId))).toBe(false);
    expect(removed.environment!.placedLandmarks!.assets).toHaveLength(1);
  });

  it("places a show castle as its own model, standing on the ground without a plinth or massing", () => {
    const doc = vectorFromFreeform(site()),
      asset = vectorLandmarkAssets(doc).find(a => a.id === "show-castle:culzean")!,
      { document, placementId } = placeVectorLandmark(doc, asset, { position: [-120, 60], rotationDegrees: 0 }),
      data = vectorRenderData(document);
    expect(document.placements[placementId].modelId).toBe("show-castle:culzean");
    expect(data.showCastles).toEqual([
      expect.objectContaining({ id: placementId, part: "show.culzean", position: [-120, 60], facingDegrees: 0 })
    ]);
    expect(data.structures?.some(s => s.owner === placementId)).toBe(false);
    // Chenonceau stands in a river, which the tool keeps landmarks out of.
    expect(vectorLandmarkAssets(doc).some(a => a.id === "show-castle:chenonceau")).toBe(false);
  });

  it("places a landmark beside a generated city, drawn with the finished city", () => {
    const city = generateVectorUrban(
        generateVectorSkeleton(syntheticVectorInput("m6", 100, false), { ...DEFAULT_VECTOR_GENERATION, branches: 4 })
          .document,
        { ...DEFAULT_VECTOR_URBAN, mode: "medieval", population: 200, maxLanes: 4 }
      ),
      asset = vectorLandmarkAssets(city).find(a => a.id === "show-castle:culzean")!,
      reach = city.frame.extentMeters / 2;
    let placed: ReturnType<typeof placeVectorLandmark> | undefined;
    const errors = new Set<string>();
    for (let radius = 60; radius < reach && !placed; radius += 40)
      for (let k = 0; k < 48 && !placed; k++) {
        const angle = (Math.floor(k / 4) * Math.PI) / 6;
        try {
          placed = placeVectorLandmark(city, asset, {
            position: [Math.round(Math.cos(angle) * radius), Math.round(Math.sin(angle) * radius)],
            rotationDegrees: (k % 4) * 90
          });
        } catch (error) {
          errors.add((error as Error).message);
        }
      }
    // Only the ground may refuse it, never the city's own ledger.
    expect([...errors].filter(message => !message.startsWith("landmark-"))).toEqual([]);
    expect(vectorRenderData(placed!.document).showCastles?.map(c => c.id)).toEqual([placed!.placementId]);
  });
});
