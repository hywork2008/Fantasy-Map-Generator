import { gzipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { syntheticVectorInput } from "@/city-editor/generators/vector/generation/input";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "@/city-editor/generators/vector/generation/urban";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import saved from "../../../../../docs/analytics/ce-meshless-m5-synthetic-20261107.json";
import { parseVectorDocument, serializeVectorDocument } from "./documentCodec";
import { decodeVectorShare, encodeVectorShare, vectorRecipe } from "./share";

describe("meshless shares", () => {
  it("round trips a complete edited native document and the selected stage without regeneration", () => {
    const doc = parseVectorDocument(JSON.stringify(saved))!;
    doc.paths["urban-lane:0"].origin = "manual";
    doc.revision++;
    const share = {
      kind: "fmg-vector-city-share",
      version: 1,
      mode: "document",
      document: doc,
      stage: "facilities"
    } as const;
    expect(decodeVectorShare(encodeVectorShare(share))).toEqual(share);
    expect(() => vectorRecipe(doc)).toThrow("vector-recipe-edited");
  });
  it("refuses recipe links for output adopted by an older urban algorithm", () => {
    const doc = parseVectorDocument(JSON.stringify(saved))!;
    expect(doc.urban!.algorithm).toBe("vector-urban-v1");
    expect(() => vectorRecipe(doc)).toThrow("vector-recipe-outdated");
  });
  it("reproduces geometry from the explicit recipe input and rejects lossy recipe sharing of manual output", () => {
    // The town's people are known before its skeleton, as the editor plans it: the watermills (P9g-4) count them.
    const input = syntheticVectorInput("share-recipe", 120, true);
    input.context.targetPopulation = 300;
    const doc = generateVectorUrban(
        generateVectorSkeleton(input, {
          ...DEFAULT_VECTOR_GENERATION,
          branches: 4,
          wall: "ellipse"
        }).document,
        { ...DEFAULT_VECTOR_URBAN, population: 300 }
      ),
      recipe = vectorRecipe(doc),
      decoded = decodeVectorShare(
        encodeVectorShare({ kind: "fmg-vector-city-share", version: 1, mode: "recipe", recipe })
      );
    expect(decoded?.mode).toBe("recipe");
    expect(recipe.input.urban).toBeUndefined();
    expect(recipe.input.generation).toBeUndefined();
    const rebuilt = generateVectorUrban(generateVectorSkeleton(recipe.input, recipe.skeleton).document, recipe.urban);
    expect(Object.keys(rebuilt.paths)).toEqual(Object.keys(doc.paths));
    for (const id of Object.keys(doc.paths)) expect(rebuilt.paths[id].source).toEqual(doc.paths[id].source);
    // Generated districts, street blocks and houses are reproduced record for record.
    expect(rebuilt.fabric).toEqual(doc.fabric);
    const generated = Object.keys(doc.generation!.pathRevisions)[0];
    doc.paths[generated].editPolicy = "fixed";
    expect(() => vectorRecipe(doc)).toThrow();
  });
  it("rejects corrupted, oversized, future and decompression-bomb shares", () => {
    expect(decodeVectorShare("vector.?")).toBeNull();
    expect(decodeVectorShare(`vector.${"a".repeat(1500000)}`)).toBeNull();
    const bytes = gzipSync(strToU8("x".repeat(9 * 1024 * 1024)));
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    expect(
      decodeVectorShare(`vector.${btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")}`)
    ).toBeNull();
  });

  it("persists fortTerrain and two-tier lattices across save/load, document shares and recipe shares (Phase T5)", () => {
    const settings = {
      ...defaultGenerationSettings(),
      settlementGroup: "fort" as const,
      fortTerrain: "spur-fort" as const,
      elevationRelief: 2.5,
      population: defaultPopulationSettings(120)
    };
    const editorInput = {
      seed: "share-fort-t5",
      settings,
      frame: { extentMeters: 1200, cityRadiusMeters: 396, blockSizeMeters: 50 },
      lotOccupancy: 1,
      frameLimit: 1
    };
    const req = vectorCityRequest(
      editorInput,
      { ...defaultVectorCityChoices(editorInput), seed: "share-fort-t5", targetPopulation: 120, frameLimit: 1 },
      () => {
        throw new Error("editor input expected");
      }
    );
    const doc = dispatchVectorGeneration(req.source, req.task).document;
    expect(validateVectorDocument(doc)).toEqual([]);
    expect(doc.context.requestedSettings?.fortTerrain).toBe("spur-fort");
    expect(doc.generation?.settings.fortTerrain).toBe("spur-fort");

    // Save/load JSON round-trip.
    const reloaded = parseVectorDocument(serializeVectorDocument(doc))!;
    expect(reloaded).not.toBeNull();
    expect(reloaded.generation?.settings.fortTerrain).toBe("spur-fort");
    expect(reloaded.environment?.relief?.parts.filter(p => p.kind === "lattice")).toHaveLength(2);

    // Document share round-trip.
    const docDecoded = decodeVectorShare(
      encodeVectorShare({
        kind: "fmg-vector-city-share",
        version: 1,
        mode: "document",
        document: doc,
        stage: "housing"
      })
    );
    expect(docDecoded?.mode === "document" && docDecoded.document.generation?.settings.fortTerrain).toBe("spur-fort");

    // Recipe share round-trip & invalid/non-fort fortTerrain rejection.
    const recipe = {
      input: req.source,
      skeleton: doc.generation!.settings,
      urban: doc.urban!.settings
    };
    expect(recipe.skeleton.fortTerrain).toBe("spur-fort");
    expect(recipe.input.environment?.relief?.parts.filter(p => p.kind === "lattice")).toHaveLength(2);
    const recipeDecoded = decodeVectorShare(
      encodeVectorShare({ kind: "fmg-vector-city-share", version: 1, mode: "recipe", recipe })
    );
    expect(recipeDecoded?.mode === "recipe" && recipeDecoded.recipe.skeleton.fortTerrain).toBe("spur-fort");

    const rawShareHash = (payload: unknown) => {
      const gz = gzipSync(strToU8(JSON.stringify(payload)));
      let bin = "";
      for (const b of gz) bin += String.fromCharCode(b);
      return `vector.${btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")}`;
    };
    expect(
      decodeVectorShare(
        rawShareHash({
          kind: "fmg-vector-city-share",
          version: 1,
          mode: "recipe",
          recipe: { ...recipe, skeleton: { ...recipe.skeleton, fortTerrain: "bogus" } }
        })
      )
    ).toBeNull();
    const { settlement: _s, settlementGroup: _sg, ...nonFortSkeleton } = recipe.skeleton;
    expect(
      decodeVectorShare(
        rawShareHash({
          kind: "fmg-vector-city-share",
          version: 1,
          mode: "recipe",
          recipe: { ...recipe, skeleton: nonFortSkeleton }
        })
      )
    ).toBeNull();
  });
});
