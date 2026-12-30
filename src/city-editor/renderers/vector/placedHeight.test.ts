import { describe, expect, it } from "vitest";
import { placementHeight } from "@/buildings/placementModels";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { vectorInputFromEditor } from "@/city-editor/generators/vector/generation/editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "@/city-editor/generators/vector/generation/urban";
import { vectorWallChoice } from "@/city-editor/generators/vector/generation/wallShape";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { VectorCityDocument, VectorPlacement } from "@/city-editor/types/vector/document";
import { placedFullHeight, placedWallHeight } from "./placedHeight";
import { vectorRenderData } from "./renderData";
import { createVectorScene } from "./scene3d";

function town(): VectorCityDocument {
  const seed = "height",
    population = 1200,
    settings = {
      ...defaultGenerationSettings(),
      population: defaultPopulationSettings(population),
      historicalPeriod: "lateMedieval" as const
    };
  settings.config = { ...settings.config, coast: "none", rivers: [] };
  const input = vectorInputFromEditor({
    settings,
    seed,
    frame: { extentMeters: 800, cityRadiusMeters: 200, blockSizeMeters: 50 },
    lotOccupancy: 1
  });
  const wall = vectorWallChoice(settings, seed, "lateMedieval"),
    skeleton = generateVectorSkeleton(input, { ...DEFAULT_VECTOR_GENERATION, seed, ...wall }).document;
  return generateVectorUrban(skeleton, { ...DEFAULT_VECTOR_URBAN, mode: "medieval-facilities", population });
}
function drawn(doc: VectorCityDocument) {
  const scene = createVectorScene(vectorRenderData(doc, "housing"));
  try {
    const ids: string[] = [];
    scene.group.traverse(o => {
      if (o.userData.representation === "bv") ids.push(o.userData.id);
    });
    return { ids: ids.sort(), massing: scene.warnings.filter(w => w.startsWith("massing:")) };
  } finally {
    scene.dispose();
  }
}

describe("a building's height is its model's (docs/plan/ce-building-height-from-model.md)", () => {
  const doc = town(),
    modelled = (d: VectorCityDocument) =>
      Object.values(d.placements).filter(
        p => p.building?.provenance !== "provisional" && p.display?.provenance !== "massing"
      );

  it("saves no height for a building a model draws", () => {
    expect(modelled(doc).length).toBeGreaterThan(10);
    for (const p of modelled(doc)) {
      expect(p.building?.heightMeters, p.id).toBeUndefined();
      expect(p.display?.heightMeters, p.id).toBeUndefined();
    }
  });

  it("draws the same models in a town saved with other heights", () => {
    const old = structuredClone(doc);
    old.revision++;
    for (const p of modelled(old)) {
      if (p.building) p.building.heightMeters = 17.3;
      if (p.display) p.display.heightMeters = 17.3;
    }
    expect(validateVectorDocument(old)).toEqual([]);
    const now = drawn(doc);
    expect(now.massing).toEqual([]);
    expect(drawn(old)).toEqual(now);
  });

  it("reads a model's height from the model, and an outline's from the document", () => {
    const church = doc.placements["civic:church"];
    expect(placedFullHeight(church)).toBe(placementHeight(church.modelId, "low"));
    const outline: VectorPlacement = {
      ...church,
      display: { ...church.display!, provenance: "massing", heightMeters: 9 }
    };
    expect(placedFullHeight(outline)).toBe(9);
    const house = Object.values(doc.placements).find(p => p.modelId.startsWith("trade-workhome."));
    if (!house) throw Error("no workhome");
    // The eaves stand below the ridge.
    expect(placedWallHeight(house)).toBeLessThan(placedFullHeight(house));
  });
});
