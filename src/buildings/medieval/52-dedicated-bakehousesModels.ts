import { DEFAULT_AUTHOR } from "@/buildings/authors";
import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import bakehouseHigh from "@/buildings/blender/models/trade-workshop.dedicated-bakehouse.high.json";
import bakehouseLow from "@/buildings/blender/models/trade-workshop.dedicated-bakehouse.low.json";
import { type ModelVariant, variantId } from "@/buildings/modelVariants";
import { assembleDetachedBakehouse, detachedBakehouseParts } from "./detachedBakehouse";
import type { MedievalModel } from "./modelKit";

const id = "trade-workshop.dedicated-bakehouse",
  family = `medieval.${id}`;
export const models: MedievalModel[] = [
  {
    id,
    task: 52,
    author: DEFAULT_AUTHOR,
    name: "Detached bread workshop and operating yard",
    size: [14.5, 10.5, 6.1],
    note: "T3-2a bread-only form v1. Shared kneading, oven, cooling, flour and fuel storage, three static workplaces and hand-carried delivery paths in both qualities. One planned workshop, no dwelling. Operating pad is included; throughput, supply and confectionery coverage are not verified. Available through explicit CE site reservations; automatic generation remains separate.",
    create: () => assembleDetachedBakehouse("low"),
    variants: [
      ...(["low", "high"] as const).map(quality => ({
        id: variantId(family, quality, DEFAULT_AUTHOR),
        family,
        author: DEFAULT_AUTHOR,
        level: quality,
        label: quality === "low" ? "Low" : "High",
        create: () => assembleDetachedBakehouse(quality)
      })),
      // The Blender-built bakehouse (assets-src/models/bakehouse.py, docs/plan/mv-blender-models.md): a limewashed
      // rubble-stone bakehouse with its domed oven outside the east gable and a faggot shed, on the same site.
      ...(["low", "high"] as const).map((quality): ModelVariant & { label: string } => ({
        id: variantId(family, quality, "Claude Opus 5.5", "blender"),
        family,
        author: "Claude Opus 5.5",
        edition: "blender",
        level: quality,
        label: quality === "low" ? "Blender Low" : "Blender High",
        credits: [{ author: "Claude Opus 5.5", date: "2026-12-10", note: "Built in Blender 5.3.1 from a bpy script" }],
        create: () =>
          blenderModelMeshes((quality === "low" ? bakehouseLow : bakehouseHigh) as unknown as BlenderModelData)
      }))
    ],
    // The Blender edition is one baked mesh with no parts of its own to list.
    parts: selected =>
      selected?.includes("~blender") ? [] : detachedBakehouseParts(selected?.includes("@high#") ? "high" : "low"),
    assembleParts: parts => assembleDetachedBakehouse(parts[0]?.quality === "high" ? "high" : "low", parts)
  }
];
