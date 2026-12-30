import { DEFAULT_AUTHOR } from "@/buildings/authors";
import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import printingHigh from "@/buildings/blender/models/early-printing-workshop.high.json";
import printingLow from "@/buildings/blender/models/early-printing-workshop.low.json";
import { type ModelVariant, variantId } from "@/buildings/modelVariants";
import { assembleCivicHallParts } from "./civicHallParts";
import { assemblyHall } from "./civicParts";
import { createHighGuildHall, guildHallPartFactories } from "./guildHallParts";
import { type MedievalModel, ModelKit } from "./modelKit";
import { printingWorkshopPartFactories } from "./printingParts";
import { registerHighVariants } from "./qualityVariants";

function press(k: ModelKit, x: number, z: number) {
  for (const s of [-1, 1]) k.box("press-upright", [x + s * 0.8, 1.5, z], [0.23, 3, 0.23]);
  k.box("press-head", [x, 2.8, z], [2, 0.3, 0.45]);
  k.cylinder("wooden-press-screw", [x, 2.1, z], 0.13, 1.2, "wood");
  const points = Array.from({ length: 97 }, (_, i) => {
    const a = (i * Math.PI) / 6;
    return [x + Math.cos(a) * 0.14, 1.65 + i * 0.01, z + Math.sin(a) * 0.14] as const;
  });
  k.tube("screw-thread", points, 0.025, "oak");
  k.beam("press-bar", [x - 0.75, 2.05, z], [x + 0.85, 2.05, z], 0.07, "wood", true);
  k.box("press-platen", [x, 1.45, z], [1.35, 0.18, 0.85], "wood");
  k.table(x, z + 0.55, 1.7, 1.8, 0.8);
  k.box("sliding-type-bed", [x, 0.96, z + 0.55], [1.3, 0.15, 1.5], "dark");
  k.box("printed-sheet", [x, 1.05, z + 0.65], [1.05, 0.012, 0.8], "white");
  for (let i = 0; i < 6; i++) k.box("type-row", [x, 1.06, z + 0.38 + i * 0.1], [0.8, 0.008, 0.02], "dark");
}
export const models: MedievalModel[] = [
  {
    author: "Codex GPT-6.1 Sol",
    id: "early-printing-workshop",
    name: "Early printing workshop",
    task: 38,
    size: [11, 10, 7],
    note: "Mid-fifteenth-century or later wooden screw press with platen, sliding type bed, paper shelves, type cases and drying sheets. An open workshop distinct from the printers' guild hall.",
    create() {
      const k = new ModelKit("early-printing-workshop");
      k.hall(0, -1, 8, 5, 3.4, 1.4, { open: true, roof: "wood" });
      press(k, -1, 0);
      for (const x of [2, 3.5]) k.box("paper-shelf-upright", [x, 1.5, -2.6], [0.12, 3, 0.12]);
      for (const y of [0.5, 1.3, 2.1]) {
        k.box("paper-shelf", [2.75, y, -2.6], [1.8, 0.1, 0.8], "wood");
        k.box("paper-stack", [2.75, y + 0.15, -2.6], [1.5, 0.2, 0.65], "white");
      }
      for (let i = 0; i < 4; i++) k.box("drying-sheet", [-2.5 + i * 1.3, 2.7, 1.7], [0.8, 0.6, 0.015], "white");
      k.beam("drying-cord", [-3.2, 3, 1.7], [2.8, 3, 1.7], 0.015, "cloth", true);
      return k.finish();
    }
  },
  {
    author: "Codex GPT-6.1 Sol",
    id: "printers-guild-hall",
    name: "Printers' guild hall",
    task: 38,
    size: [20, 14, 11],
    note: "Late-fifteenth/sixteenth-century printers' assembly hall with book and press emblems, paper inspection table and a demonstration screw press under the loggia. Not an early medieval model.",
    create() {
      const k = assemblyHall("printers-guild-hall", 12, 7);
      press(k, -2, 0);
      k.box("book-emblem-left", [-0.32, 5.5, 3.78], [0.6, 0.8, 0.06], "white");
      k.box("book-emblem-right", [0.32, 5.5, 3.78], [0.6, 0.8, 0.06], "white");
      k.beam("book-spine", [0, 5.05, 3.82], [0, 5.95, 3.82], 0.06, "wood");
      k.table(2, 0, 2.3, 1.2, 0.85);
      k.box("guild-paper-stack", [2, 1, 0], [1.5, 0.2, 0.8], "white");
      return k.finish();
    }
  }
];

registerHighVariants(models, {
  "early-printing-workshop": () => assembleCivicHallParts("printing-workshop-high", printingWorkshopPartFactories()),
  "printers-guild-hall": () => createHighGuildHall("printing")
});
// The Blender-built printing workshop (assets-src/models/printing.py, docs/plan/mv-blender-models.md §39): a framed
// workshop with open windows, the common press with its carriage, tympan and frisket, the ink block and balls, two
// compositors' frames, the paper bank and sheets drying overhead, after Jost Amman's "Buchdrucker" (1568).
{
  const workshop = models.find(model => model.id === "early-printing-workshop")!;
  const family = "medieval.early-printing-workshop";
  workshop.variants = [
    ...(workshop.variants ?? []),
    ...(["low", "high"] as const).map((quality): ModelVariant & { label: string } => ({
      id: variantId(family, quality, "Claude Opus 5.5", "blender"),
      family,
      author: "Claude Opus 5.5",
      edition: "blender",
      level: quality,
      label: quality === "low" ? "Blender Low" : "Blender High",
      credits: [{ author: "Claude Opus 5.5", date: "2026-12-30", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: () => blenderModelMeshes((quality === "low" ? printingLow : printingHigh) as unknown as BlenderModelData)
    }))
  ];
}

for (const model of models) {
  model.parts = variantId =>
    // The Blender edition is one baked mesh with no parts of its own to list.
    variantId?.includes("~blender")
      ? []
      : model.variants?.find(variant => variant.id === variantId)?.level === "high"
        ? model.id === "early-printing-workshop"
          ? printingWorkshopPartFactories()
          : guildHallPartFactories("printing")
        : [
            {
              id: `${model.id}:legacy`,
              role: "legacy-assembly",
              quality: "low",
              author: DEFAULT_AUTHOR,
              create: () => model.create()
            }
          ];
  model.assembleParts = parts => assembleCivicHallParts(model.id, parts);
}
