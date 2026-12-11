import { DEFAULT_AUTHOR } from "@/buildings/authors";
import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import cooperageHigh from "@/buildings/blender/models/trade-workshop.dedicated-cooperage.high.json";
import cooperageLow from "@/buildings/blender/models/trade-workshop.dedicated-cooperage.low.json";
import { variantId } from "@/buildings/modelVariants";
import { assembleDedicatedCooper, dedicatedCooperParts } from "./dedicatedCooper";
import type { MedievalModel } from "./modelKit";

const id = "trade-workshop.dedicated-cooperage",
  family = `medieval.${id}`;
export const models: MedievalModel[] = [
  {
    id,
    task: 54,
    author: DEFAULT_AUTHOR,
    name: "Dedicated cooperage and cask handling yard",
    size: [16, 13, 4.6],
    note: "T3-2d-1 shared full-size shaping, jointing, assembly, heading, hoops, outdoor heat-bending and allocated ready-seasoned stock. Planned one workshop, 2.5 labor and three workplaces, no dwelling. Empty upright casks only; loaded casks, carts, fire behavior, waste/water, process motion, supply and throughput remain unverified. Long-term seasoning is external. Explicit CE spatial reservation; automatic generation remains separate.",
    create: () => assembleDedicatedCooper("low"),
    variants: [
      ...(["low", "high"] as const).map(quality => ({
        id: variantId(family, quality, DEFAULT_AUTHOR),
        family,
        author: DEFAULT_AUTHOR,
        level: quality,
        label: quality === "low" ? "Low" : "High",
        create: () => assembleDedicatedCooper(quality)
      })),
      // The Blender cooperage (assets-src/models/cooperage.py, docs/plan/mv-blender-models.md §12) on the same contract.
      ...(["low", "high"] as const).map(quality => ({
        id: variantId(family, quality, "Claude Opus 5.5", "blender"),
        family,
        author: "Claude Opus 5.5" as const,
        edition: "blender",
        level: quality,
        label: quality === "low" ? "Blender Low" : "Blender High",
        credits: [
          { author: "Claude Opus 5.5" as const, date: "2026-12-10", note: "Built in Blender 5.3.1 from a bpy script" }
        ],
        create: () =>
          blenderModelMeshes((quality === "low" ? cooperageLow : cooperageHigh) as unknown as BlenderModelData)
      }))
    ],
    // The Blender edition is one baked mesh with no parts of its own to list.
    parts: selected =>
      selected?.includes("~blender") ? [] : dedicatedCooperParts(selected?.includes("@high#") ? "high" : "low"),
    assembleParts: parts => assembleDedicatedCooper(parts[0]?.quality === "high" ? "high" : "low", parts)
  }
];
