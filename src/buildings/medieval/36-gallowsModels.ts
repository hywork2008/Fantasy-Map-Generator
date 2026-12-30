import { DEFAULT_AUTHOR } from "@/buildings/authors";
import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import gallowsHigh from "@/buildings/blender/models/permanent-town-gallows.high.json";
import gallowsLow from "@/buildings/blender/models/permanent-town-gallows.low.json";
import { type ModelVariant, variantId as makeVariantId } from "@/buildings/modelVariants";
import { assembleGallowsParts, createHighGallows, gallowsPartFactories } from "./gallowsParts";
import { type MedievalModel, ModelKit } from "./modelKit";
import { registerHighVariants } from "./qualityVariants";

export const models: MedievalModel[] = [
  {
    author: "Codex GPT-6.1 Sol",
    id: "permanent-town-gallows",
    name: "Permanent timber gallows",
    task: 36,
    size: [8, 7, 6],
    note: "Unoccupied permanent gallows for the outskirts of a town with judicial rights: stone post bases, braced timber frame, suspended ropes and an access ladder. High adds chamfered timbers, pegs and iron straps, masonry courses, rope relief and a fitted ladder. No people or remains.",
    create() {
      const k = new ModelKit("permanent-town-gallows");
      for (const x of [-2.4, 2.4]) {
        k.box("post-stone-socket", [x, 0.2, 0], [0.75, 0.4, 0.75], "stone");
        k.box("gallows-upright", [x, 2.2, 0], [0.28, 4.2, 0.28]);
        k.beam("gallows-knee-brace", [x, 3.2, 0], [x - Math.sign(x) * 1, 4.2, 0], 0.18);
      }
      k.box("gallows-crossbeam", [0, 4.3, 0], [5.6, 0.3, 0.3]);
      for (const x of [-1, 1]) {
        k.beam("hanging-rope", [x, 4.15, 0], [x, 2.7, 0], 0.025, "cloth", true);
        const loop = k.ring("empty-rope-loop", [x, 2.35, 0], 0.22, 0.024, "cloth", true);
        loop.scale.y = 1.4;
      }
      for (const x of [1.6, 2.15]) k.beam("ladder-rail", [x, 0.12, 2.3], [x, 4.1, 0.3], 0.08, "wood");
      for (let i = 0; i < 10; i++)
        k.beam(
          "ladder-rung",
          [1.6, 0.25 + i * 0.39, 2.23 - i * 0.196],
          [2.15, 0.25 + i * 0.39, 2.23 - i * 0.196],
          0.06,
          "wood",
          true
        );
      return k.finish();
    }
  }
];

registerHighVariants(models, { "permanent-town-gallows": createHighGallows });

// The Blender-built gallows (assets-src/models/gallows.py, docs/plan/mv-blender-models.md §35): three rubble pillars
// joined by low walls with oak beams across their heads, after the surviving Hochgerichte of Ernen and Messern. CE's
// default draws its High form.
{
  const model = models[0];
  const family = "medieval.permanent-town-gallows";
  const author = "Claude Opus 5.5";
  model.variants = [
    ...(model.variants ?? []),
    ...(["low", "high", "default"] as const).map((level): ModelVariant & { label: string } => ({
      id: makeVariantId(family, level, author, "blender"),
      family,
      author,
      edition: "blender",
      level,
      label: level === "low" ? "Blender Low" : level === "high" ? "Blender High" : "Blender",
      credits: [{ author, date: "2026-12-30", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: () => blenderModelMeshes((level === "low" ? gallowsLow : gallowsHigh) as unknown as BlenderModelData)
    }))
  ];
}

for (const model of models) {
  model.parts = variantId =>
    // The Blender edition is one baked mesh with no parts of its own to list.
    variantId?.includes("~blender")
      ? []
      : model.variants?.find(variant => variant.id === variantId)?.level === "high"
        ? gallowsPartFactories()
        : [
            {
              id: `${model.id}:legacy`,
              role: "legacy-assembly",
              quality: "low",
              author: DEFAULT_AUTHOR,
              create: () => model.create()
            }
          ];
  model.assembleParts = assembleGallowsParts;
}
