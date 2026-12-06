import { DEFAULT_AUTHOR } from "@/buildings/authors";
import {
  assembleMonasteryParts,
  createMonastery,
  monasteryPartFactories,
  monasteryPreviewPlan
} from "@/buildings/monasteries/friary";
import { MONASTERY_VARIANTS } from "@/buildings/siteVariants";
import { abbeyDomesticPartFactories, assembleDomesticParts, createHighAbbeyDomestic } from "./abbeyDomesticParts";
import { type MedievalModel, ModelKit } from "./modelKit";
import { registerHighVariants } from "./qualityVariants";

export function cloister(k: ModelKit, size = 10) {
  for (const side of [-1, 1]) {
    k.box("cloister-walk", [0, 0.08, (side * size) / 2], [size + 2.5, 0.16, 2], "stone");
    k.box("cloister-walk", [(side * size) / 2, 0.08, 0], [2, 0.16, size], "stone");
    k.roof(0, (side * size) / 2, size + 2.5, 2.3, 2.7, 0.55, "tile");
    const sideRoof = new ModelKit("cloister-side-roof");
    sideRoof.roof(0, 0, size, 2.3, 2.7, 0.55, "tile");
    sideRoof.group.rotation.y = Math.PI / 2;
    k.attach(sideRoof.finish(), [(side * size) / 2, 0, 0]);
    for (let i = 0; i < 6; i++) {
      const p = -size / 2 + (i * size) / 5;
      k.cylinder("cloister-column", [p, 1.35, side * (size / 2 - 0.65)], 0.13, 2.7, "stone");
      k.cylinder("cloister-column", [side * (size / 2 - 0.65), 1.35, p], 0.13, 2.7, "stone");
    }
  }
  k.box("cloister-garden", [0, 0.035, 0], [size - 2, 0.07, size - 2], "green");
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.box("herb-bed", [x * 1.8, 0.15, z * 1.8], [2, 0.3, 2], "earth");
}
export const models: MedievalModel[] = [
  {
    author: "Codex GPT-6.1 Sol",
    id: "abbey",
    name: "Abbey church, cloister and domestic ranges",
    task: 32,
    size: [105, 95, 22],
    note: "CE-fitted abbey with nave, choir, apse, transepts, stone crossing tower, domestic ranges, open cloister, garden, orchard, well and precinct entrance. BV and CE share the same assembly.",
    variants: MONASTERY_VARIANTS.filter(
      variant => variant.family === "monastery.abbey" && variant.level !== "default"
    ).map(variant => ({
      ...variant,
      label: variant.level === "high" ? "High" : "Low"
    })),
    create: () => createMonastery(monasteryPreviewPlan("abbey")),
    parts: variantId =>
      monasteryPartFactories(monasteryPreviewPlan("abbey"), 0, 0, {
        architectureQuality:
          MONASTERY_VARIANTS.find(variant => variant.id === variantId)?.level === "high" ? "high" : "low"
      }),
    assembleParts: parts => assembleMonasteryParts("abbey", parts)
  },
  {
    author: "Codex GPT-6.1 Sol",
    id: "abbey-domestic-range",
    name: "Abbey cloister and domestic ranges",
    task: 32,
    size: [31, 29, 11],
    note: "Cloister, upper dormitory, refectory, kitchen with chimney and service range around a planted court. Domestic monastery buildings; the main abbey church is deliberately separate.",
    create() {
      const k = new ModelKit("abbey-domestic-range");
      cloister(k, 11);
      k.hall(0, -9, 19, 5, 5.4, 2, { wall: "stone", storeys: 2 });
      k.hall(-10, 0, 12, 5, 4.2, 1.8, { wall: "stone", rotation: Math.PI / 2 });
      k.hall(10, 0, 12, 5, 4.8, 1.8, { wall: "stone", storeys: 2, rotation: -Math.PI / 2 });
      k.hall(-4, 9, 9, 5, 3.8, 1.5, { wall: "stone" });
      k.hall(5, 9, 6, 5, 3.5, 1.5, { wall: "stone" });
      k.chimney(-5, 9, 6.5);
      k.chimney(-3, 9, 6.2);
      k.table(-1, 9, 2.5, 1, 0.8);
      return k.finish();
    }
  }
];

const domestic = models.filter(model => model.id === "abbey-domestic-range");
registerHighVariants(domestic, { "abbey-domestic-range": createHighAbbeyDomestic });
for (const model of domestic) {
  model.parts = variantId =>
    model.variants?.find(v => v.id === variantId)?.level === "high"
      ? abbeyDomesticPartFactories()
      : [
          {
            id: "abbey-domestic:legacy",
            role: "legacy-assembly",
            quality: "low",
            author: DEFAULT_AUTHOR,
            create: () => model.create()
          }
        ];
  model.assembleParts = parts => assembleDomesticParts(model.id, parts);
}
