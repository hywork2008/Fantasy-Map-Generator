import type { Author } from "@/buildings/authors";
import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import crossHigh from "@/buildings/blender/models/wayside-cross.high.json";
import crossLow from "@/buildings/blender/models/wayside-cross.low.json";
import canopiedHigh from "@/buildings/blender/models/wayside-cross-canopied.high.json";
import canopiedLow from "@/buildings/blender/models/wayside-cross-canopied.low.json";
import shrineHigh from "@/buildings/blender/models/wayside-shrine.high.json";
import shrineLow from "@/buildings/blender/models/wayside-shrine.low.json";
import { variantId } from "@/buildings/modelVariants";
import type { MedievalModel } from "./modelKit";

const AUTHOR: Author = "Claude Opus 5.6";

const DEFINITIONS = [
  {
    id: "wayside-cross",
    name: "Wayside cross",
    size: [1.3, 1.3, 4],
    note: "A stone cross by a road out of a town, to the measures of the 15th-century boundary cross of Norwich at Hellesdon: a socket stone 0.68 m square, a tapering shaft and a cross, about 4 m high. The low step is the general form.",
    low: crossLow,
    high: crossHigh
  },
  {
    id: "wayside-shrine",
    name: "Wayside shrine (Bildstock)",
    size: [0.82, 0.64, 3.44],
    note: "A picture pillar of Franconia and Austria, to the measures of the one that stood before a gate of Heidingsfeld (1428 or 1432): a square pillar with a gabled housing. The Crucifixion in its niche is an assumption. The niche faces +Z.",
    low: shrineLow,
    high: shrineHigh
  },
  {
    id: "wayside-cross-canopied",
    name: "Canopied wayside cross",
    size: [3.3, 3.3, 5.33],
    note: "A cross under a vaulted stone canopy on four piers with a tiled roof, as by the roads of Provence, Languedoc and Valencia in the 14th and 15th centuries. An illustrative size.",
    low: canopiedLow,
    high: canopiedHigh
  }
] as const;

/** What stands by the roads out of a Christian town (assets-src/models/waysides.py,
 * docs/plan/ce-meshless-european-waysides.md). */
export const models: MedievalModel[] = DEFINITIONS.map(({ id, name, size, note, low, high }) => {
  const family = `medieval.${id}`,
    create = (level: "low" | "high") =>
      blenderModelMeshes((level === "low" ? low : high) as unknown as BlenderModelData);
  return {
    id,
    name,
    task: 65,
    author: AUTHOR,
    size: [...size],
    note,
    create: () => create("low"),
    variants: (["low", "high"] as const).map(level => ({
      id: variantId(family, level, AUTHOR),
      family,
      author: AUTHOR,
      level,
      label: level === "low" ? "Low" : "High",
      credits: [{ author: AUTHOR, date: "2027-01-02", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: () => create(level)
    }))
  };
});
