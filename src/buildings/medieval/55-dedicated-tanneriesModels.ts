import { DEFAULT_AUTHOR } from "@/buildings/authors";
import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import tanneryHigh from "@/buildings/blender/models/trade-workshop.dedicated-wet-tannery.high.json";
import tanneryLow from "@/buildings/blender/models/trade-workshop.dedicated-wet-tannery.low.json";
import { type ModelVariant, variantId } from "@/buildings/modelVariants";
import { assembleDedicatedTannery, dedicatedTanneryParts } from "./dedicatedTannery";
import type { MedievalModel } from "./modelKit";

const id = "trade-workshop.dedicated-wet-tannery",
  family = `medieval.${id}`;
export const models: MedievalModel[] = [
  {
    id,
    task: 55,
    author: DEFAULT_AUTHOR,
    name: "Dedicated wet tannery and separated water terminals",
    size: [18, 16, 4.6],
    note: "T3-2e-1 spatial study: 288 square meters, one planned workshop, three spatial workplaces, no dwelling. Manual filling and emptying, separate intake and effluent terminals, raw/dry stock, prepared materials and solid waste. Explicit CE spatial placement; water supply and production are unverified. Water supply, hydraulics, disposal, process motion, occupational split and production capacity remain unverified.",
    create: () => assembleDedicatedTannery("low"),
    variants: [
      ...(["low", "high"] as const).map(quality => ({
        id: variantId(family, quality, DEFAULT_AUTHOR),
        family,
        author: DEFAULT_AUTHOR,
        level: quality,
        label: quality === "low" ? "Low" : "High",
        create: () => assembleDedicatedTannery(quality)
      })),
      // The Blender-built tannery yard (assets-src/models/tannery.py, docs/plan/mv-blender-models.md §8): timber-lined
      // pits by the water, a beam house, a drying shed and a materials lean-to on the same spatial contract.
      ...(["low", "high"] as const).map((quality): ModelVariant & { label: string } => ({
        id: variantId(family, quality, "Claude Opus 5.5", "blender"),
        family,
        author: "Claude Opus 5.5",
        edition: "blender",
        level: quality,
        label: quality === "low" ? "Blender Low" : "Blender High",
        credits: [{ author: "Claude Opus 5.5", date: "2026-12-10", note: "Built in Blender 5.3.1 from a bpy script" }],
        create: () => blenderModelMeshes((quality === "low" ? tanneryLow : tanneryHigh) as unknown as BlenderModelData)
      }))
    ],
    // The Blender edition is one baked mesh with no parts of its own to list.
    parts: selected =>
      selected?.includes("~blender") ? [] : dedicatedTanneryParts(selected?.includes("@high#") ? "high" : "low"),
    assembleParts: parts => assembleDedicatedTannery(parts[0]?.quality === "high" ? "high" : "low", parts)
  }
];
