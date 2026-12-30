import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import crossHigh from "@/buildings/blender/models/churchyard-cross.high.json";
import crossLow from "@/buildings/blender/models/churchyard-cross.low.json";
import lychHigh from "@/buildings/blender/models/lych-gate.high.json";
import lychLow from "@/buildings/blender/models/lych-gate.low.json";
import { type ModelVariant, variantId } from "@/buildings/modelVariants";
import { createChurchyardCross, createLychGate } from "@/buildings/props/churchyardProps";
import type { MedievalModel } from "./modelKit";
import { registerHighVariants } from "./qualityVariants";

/**
 * Furniture of a Christian churchyard (docs/plan/bv-town-church-tiers.md). The churchyard's depth grows with
 * the town (20 / 30 / 40 m, `vectorCivicLayout`). The civic centre places them (`civicFurniture.ts`).
 */
export const models: MedievalModel[] = [
  {
    author: "Claude Sonnet 5.5",
    id: "churchyard-cross",
    name: "Churchyard cross",
    task: 60,
    size: [2.4, 2.4, 5.4],
    note: "A stone cross on three square steps and a socket stone, with a tapering shaft and a knop. Stands south of the church in the churchyard.",
    create: () => createChurchyardCross("low")
  },
  {
    author: "Claude Sonnet 5.5",
    id: "lych-gate",
    name: "Lych-gate",
    task: 60,
    size: [3.3, 5.1, 4.2],
    note: "A timber-framed roofed gate at the churchyard entrance with a bier slab in the middle, benches and two plank gates. The roof ridge runs along the path; the street side is +Z.",
    create: () => createLychGate("low")
  }
];

registerHighVariants(models, {
  "churchyard-cross": () => createChurchyardCross("high"),
  "lych-gate": () => createLychGate("high")
});

// The Blender-built pieces (assets-src/models/churchyard_cross.py and lychgate.py, docs/plan/mv-blender-models.md
// §26-27): a stepped cross with a broached socket stone and a tapering octagonal shaft, and a two-bay crown-post
// lych-gate whose way through stays open, its bench and coffin rest along the sides.
for (const [id, low, high] of [
  ["churchyard-cross", crossLow, crossHigh],
  ["lych-gate", lychLow, lychHigh]
] as const) {
  const model = models.find(entry => entry.id === id)!;
  const family = `medieval.${id}`;
  model.variants = [
    ...(model.variants ?? []),
    ...(["low", "high"] as const).map((quality): ModelVariant & { label: string } => ({
      id: variantId(family, quality, "Claude Opus 5.6", "blender"),
      family,
      author: "Claude Opus 5.6",
      edition: "blender",
      level: quality,
      label: quality === "low" ? "Blender Low" : "Blender High",
      credits: [{ author: "Claude Opus 5.6", date: "2026-12-29", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: () => blenderModelMeshes((quality === "low" ? low : high) as unknown as BlenderModelData)
    }))
  ];
}
