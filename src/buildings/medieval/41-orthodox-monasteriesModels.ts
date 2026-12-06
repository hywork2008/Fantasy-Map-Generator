import {
  assembleMonasteryParts,
  createMonastery,
  monasteryPartFactories,
  monasteryPreviewPlan
} from "@/buildings/monasteries/friary";
import { MONASTERY_VARIANTS } from "@/buildings/siteVariants";
import type { MedievalModel } from "./modelKit";

export const models: MedievalModel[] = [
  {
    author: "Codex GPT-6.1 Sol",
    id: "orthodox-monastery",
    name: "Eastern European Orthodox monastery",
    task: 41,
    size: [105, 95, 22],
    note: "CE-fitted eastern European monastery: cross-in-square church with a drum, bulbous dome and Orthodox cross, stone bell tower, residential ranges, enclosed court, trees and well. The roof form is regional, not universal to all Orthodox foundations. BV and CE share the same assembly.",
    variants: MONASTERY_VARIANTS.filter(
      variant => variant.family === "monastery.orthodoxMonastery" && variant.level !== "default"
    ).map(variant => ({
      ...variant,
      label: variant.level === "high" ? "High" : "Low"
    })),
    create: () => createMonastery(monasteryPreviewPlan("orthodoxMonastery")),
    parts: variantId =>
      monasteryPartFactories(monasteryPreviewPlan("orthodoxMonastery"), 0, 0, {
        architectureQuality: MONASTERY_VARIANTS.find(v => v.id === variantId)?.level === "high" ? "high" : "low"
      }),
    assembleParts: parts => assembleMonasteryParts("orthodox-monastery", parts)
  }
];
