import type { Author } from "@/buildings/authors";
import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import high from "@/buildings/blender/models/leper-hospital.high.json";
import low from "@/buildings/blender/models/leper-hospital.low.json";
import { variantId } from "@/buildings/modelVariants";
import type { MedievalModel } from "./modelKit";

const AUTHOR: Author = "Claude Opus 5.6";
const FAMILY = "medieval.leper-hospital";
const create = (level: "low" | "high") =>
  blenderModelMeshes((level === "low" ? low : high) as unknown as BlenderModelData);

/** The leper hospital by a road out of a northern town (assets-src/models/leperhospital.py,
 * docs/plan/ce-meshless-european-waysides.md §5). */
export const models: MedievalModel[] = [
  {
    id: "leper-hospital",
    name: "Leper hospital",
    task: 66,
    author: AUTHOR,
    size: [30, 24, 10.75],
    note: "A small leper hospital of a German town, 14th-16th century: a jettied house for the sick with a door for men and one for women, a farm building, a stone chapel with a bell turret, a well and a garden in a walled yard, and an alms box by the road. The parts follow the record (Scheutz and Weiss; the house of 1470 at Schaffhausen); the lay-out and most measures are assumptions. The gate faces +Z.",
    create: () => create("low"),
    variants: (["low", "high"] as const).map(level => ({
      id: variantId(FAMILY, level, AUTHOR),
      family: FAMILY,
      author: AUTHOR,
      level,
      label: level === "low" ? "Low" : "High",
      credits: [{ author: AUTHOR, date: "2027-01-02", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: () => create(level)
    }))
  }
];
