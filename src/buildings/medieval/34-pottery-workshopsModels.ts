import { DEFAULT_AUTHOR } from "@/buildings/authors";
import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import potteryHigh from "@/buildings/blender/models/potters-workshop.high.json";
import potteryLow from "@/buildings/blender/models/potters-workshop.low.json";
import { type ModelVariant, variantId } from "@/buildings/modelVariants";
import { type MedievalModel, ModelKit } from "./modelKit";
import { assemblePotteryParts, createHighPottery, potteryPartFactories } from "./potteryParts";
import { registerHighVariants } from "./qualityVariants";

export const models: MedievalModel[] = [
  {
    author: "Codex GPT-6.1 Sol",
    id: "potters-workshop",
    name: "Potter workshop, kiln, and drying shelves",
    task: 34,
    size: [15, 13, 7],
    note: "Open pottery workshop with a foot-powered wheel, clay stock, vessel drying shelves and a separate domed firing kiln. Pottery profiles have open mouths and inner walls.",
    create() {
      const k = new ModelKit("potters-workshop");
      k.hall(-2, -1, 7, 5, 3, 1.3, { open: true, roof: "wood" });
      k.cylinder("potters-wheel-pedestal", [-2, 0.4, 0], 0.18, 0.8, "wood");
      k.cylinder("kick-wheel", [-2, 0.25, 0], 0.65, 0.12, "wood");
      k.cylinder("wheel-head", [-2, 0.95, 0], 0.35, 0.1, "wood");
      k.vessel("pot-on-wheel", [-2, 1, 0], 0.22, 0.4, "tile");
      for (const x of [-4.5, -0.5]) k.box("shelf-upright", [x, 1.3, -2.8], [0.12, 2.6, 0.12]);
      for (const y of [0.5, 1.3, 2.1]) {
        k.box("pottery-drying-shelf", [-2.5, y, -2.8], [4.4, 0.1, 0.8], "wood");
        for (let i = 0; i < 6; i++) k.vessel("drying-pot", [-4.1 + i * 0.65, y + 0.05, -2.8], 0.2, 0.35, "tile");
      }
      k.box("kiln-base", [4, 0.35, 0], [3, 0.7, 3], "stone");
      k.sphere("pottery-kiln-dome", [4, 1.6, 0], [1.4, 1.1, 1.4], "tile");
      k.box("kiln-firemouth", [4, 0.65, 1.43], [0.7, 0.75, 0.05], "dark");
      k.chimney(4, -0.5, 3.1);
      k.sphere("covered-clay-stock", [-4, 0.4, 2.8], [1, 0.4, 0.8], "earth");
      return k.finish();
    }
  }
];

registerHighVariants(models, { "potters-workshop": createHighPottery });

// The Blender-built pottery (assets-src/models/pottery.py, docs/plan/mv-blender-models.md §43): a framed shed with the
// kick wheel, wedging bench and shelves of green pots, an updraught kiln with two flues and its stoke pit, fuel, a
// waster heap, the clay heap and soaking pit, and pots drying on boards; same plan and door.
{
  const pottery = models[0];
  const family = "medieval.potters-workshop";
  pottery.variants = [
    ...(pottery.variants ?? []),
    ...(["low", "high"] as const).map((quality): ModelVariant & { label: string } => ({
      id: variantId(family, quality, "Claude Opus 5.5", "blender"),
      family,
      author: "Claude Opus 5.5",
      edition: "blender",
      level: quality,
      label: quality === "low" ? "Blender Low" : "Blender High",
      credits: [{ author: "Claude Opus 5.5", date: "2026-12-30", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: () => blenderModelMeshes((quality === "low" ? potteryLow : potteryHigh) as unknown as BlenderModelData)
    }))
  ];
}

for (const model of models) {
  model.parts = variantId =>
    // The Blender edition is one baked mesh with no parts of its own to list.
    variantId?.includes("~blender")
      ? []
      : model.variants?.find(v => v.id === variantId)?.level === "high"
        ? potteryPartFactories()
        : [
            {
              id: "pottery:legacy",
              role: "legacy-assembly",
              quality: "low",
              author: DEFAULT_AUTHOR,
              create: () => model.create()
            }
          ];
  model.assembleParts = parts => assemblePotteryParts(model.id, parts);
}
