import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import brewhouseHigh from "@/buildings/blender/models/ale-brewhouse.high.json";
import brewhouseLow from "@/buildings/blender/models/ale-brewhouse.low.json";
import { type ModelVariant, variantId } from "@/buildings/modelVariants";
import type { BreweryKind } from "./breweryComponents";
import { createHighBrewery } from "./breweryDetails";
import {
  assembleBreweryParts,
  BREWERY_PRESETS,
  type BreweryPreset,
  breweryPartFactories,
  createLowBrewery
} from "./breweryParts";
import type { MedievalModel } from "./modelKit";
import { registerHighVariants } from "./qualityVariants";

export const models: MedievalModel[] = [
  {
    author: "Codex GPT-6.1 Sol",
    id: "town-brewery",
    name: "Town brewery and copper yard",
    task: 15,
    size: [15, 12, 8],
    note: "Masonry brewery, open copper shelter, firebox, chimney, mash tun, cooling tray, paddle and casks. Gravity and hand work replace modern brewing machinery.",
    create: () => createLowBrewery("town-brewery")
  },
  {
    author: "Codex GPT-6.1 Sol",
    id: "ale-brewhouse",
    name: "Small ale brewhouse",
    task: 15,
    size: [14, 12, 6],
    note: "Small brewing house for an inn or communal use, with heated copper, staved mash tun and casks. Regional use of rural brewing varied.",
    create: () => createLowBrewery("ale-brewhouse")
  }
];

registerHighVariants(models, {
  "town-brewery": () => createHighBrewery("town-brewery"),
  "ale-brewhouse": () => createHighBrewery("ale-brewhouse")
});

// The Blender-built ale brewhouse (assets-src/models/brewhouse.py, docs/plan/mv-blender-models.md §7): a rubble-stone
// brewhouse with its furnace stack, a louvre over the brewing room and a lean-to for firewood and casks, on the same
// site rectangle as the Codex model at each level.
{
  const ale = models.find(model => model.id === "ale-brewhouse")!;
  const family = "medieval.ale-brewhouse";
  ale.variants = [
    ...(ale.variants ?? []),
    ...(["low", "high"] as const).map((quality): ModelVariant & { label: string } => ({
      id: variantId(family, quality, "Claude Opus 5.5", "blender"),
      family,
      author: "Claude Opus 5.5",
      edition: "blender",
      level: quality,
      label: quality === "low" ? "Blender Low" : "Blender High",
      credits: [{ author: "Claude Opus 5.5", date: "2026-12-10", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: () =>
        blenderModelMeshes((quality === "low" ? brewhouseLow : brewhouseHigh) as unknown as BlenderModelData)
    }))
  ];
}

for (const model of models) {
  model.partPresets = BREWERY_PRESETS;
  model.parts = (variantId, preset = "standard") =>
    // The Blender edition is one baked mesh with no parts of its own to list.
    variantId?.includes("~blender")
      ? []
      : breweryPartFactories(
          model.id as BreweryKind,
          model.variants?.find(variant => variant.id === variantId)?.level === "high" ? "high" : "low",
          preset as BreweryPreset
        );
  model.assembleParts = parts => assembleBreweryParts(model.id, parts);
}
