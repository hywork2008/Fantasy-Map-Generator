import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import canopiedHigh from "@/buildings/blender/models/market-cross-canopied.high.json";
import canopiedLow from "@/buildings/blender/models/market-cross-canopied.low.json";
import steppedHigh from "@/buildings/blender/models/market-cross-stepped.high.json";
import steppedLow from "@/buildings/blender/models/market-cross-stepped.low.json";
import pilloryHigh from "@/buildings/blender/models/pillory-and-stocks.high.json";
import pilloryLow from "@/buildings/blender/models/pillory-and-stocks.low.json";
import { type ModelVariant, variantId } from "@/buildings/modelVariants";
import {
  createCanopiedMarketCross,
  createPilloryAndStocks,
  createSteppedMarketCross
} from "@/buildings/props/marketSquareProps";
import type { MedievalModel } from "./modelKit";
import { registerHighVariants } from "./qualityVariants";

/**
 * Furniture for the town square sized by population (`civicSizeForPopulation`, docs/plan/bv-town-church-tiers.md):
 * a village green gets the stocks, a market town a stone cross, a city the canopied cross. The civic centre places them (`civicFurniture.ts`).
 */
export const models: MedievalModel[] = [
  {
    author: "Claude Sonnet 5.5",
    id: "pillory-and-stocks",
    name: "Pillory and stocks",
    task: 59,
    size: [4.6, 2.8, 2.7],
    note: "A hinged three-hole pillory post and a two-leg stocks with a bench, on a low paved platform. Village-green scale (18 m square).",
    create: () => createPilloryAndStocks("low")
  },
  {
    author: "Claude Sonnet 5.5",
    id: "market-cross-stepped",
    name: "Stepped market cross",
    task: 59,
    size: [3.6, 3.6, 5.5],
    note: "A stone cross on a socket stone and three octagonal steps. Market-town scale (30 m square).",
    create: () => createSteppedMarketCross("low")
  },
  {
    author: "Claude Sonnet 5.5",
    id: "market-cross-canopied",
    name: "Canopied market cross",
    task: 59,
    size: [5.8, 5.8, 7.9],
    note: "An open eight-pier pavilion on three octagonal steps, with a vault rib ring, central column and tiled roof under an iron cross. Town and city scale (48 m square and up).",
    create: () => createCanopiedMarketCross("low")
  }
];

registerHighVariants(models, {
  "pillory-and-stocks": () => createPilloryAndStocks("high"),
  "market-cross-stepped": () => createSteppedMarketCross("high"),
  "market-cross-canopied": () => createCanopiedMarketCross("high")
});

// The Blender-built canopied cross (assets-src/models/marketcross.py, docs/plan/mv-blender-models.md §29): an octagon
// of buttressed piers and flat pointed arches with a battlemented parapet, ribs from a middle column over a round
// bench, and a leaded roof under a stone cross, on the same 5.8 m steps and 7.9 m high.
{
  const canopied = models.find(model => model.id === "market-cross-canopied")!;
  const family = "medieval.market-cross-canopied";
  canopied.variants = [
    ...(canopied.variants ?? []),
    ...(["low", "high"] as const).map((quality): ModelVariant & { label: string } => ({
      id: variantId(family, quality, "Claude Opus 5.6", "blender"),
      family,
      author: "Claude Opus 5.6",
      edition: "blender",
      level: quality,
      label: quality === "low" ? "Blender Low" : "Blender High",
      credits: [{ author: "Claude Opus 5.6", date: "2026-12-29", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: () => blenderModelMeshes((quality === "low" ? canopiedLow : canopiedHigh) as unknown as BlenderModelData)
    }))
  ];
}

// The Blender-built stepped market cross and pillory with stocks (assets-src/models/marketstepped.py,
// docs/plan/mv-blender-models.md §42): a tapering octagonal shaft in a broached socket on three square steps under a
// lantern head and cross; the pillory on its stage with the stocks and bench beside it. Same plans and heights.
const BLENDER_FURNITURE: Record<string, Record<"low" | "high", unknown>> = {
  "market-cross-stepped": { low: steppedLow, high: steppedHigh },
  "pillory-and-stocks": { low: pilloryLow, high: pilloryHigh }
};
for (const [id, data] of Object.entries(BLENDER_FURNITURE)) {
  const model = models.find(entry => entry.id === id)!;
  const family = `medieval.${id}`;
  model.variants = [
    ...(model.variants ?? []),
    ...(["low", "high"] as const).map((quality): ModelVariant & { label: string } => ({
      id: variantId(family, quality, "Claude Opus 5.5", "blender"),
      family,
      author: "Claude Opus 5.5",
      edition: "blender",
      level: quality,
      label: quality === "low" ? "Blender Low" : "Blender High",
      credits: [{ author: "Claude Opus 5.5", date: "2026-12-30", note: "Built in Blender 5.3.1 from a bpy script" }],
      create: () => blenderModelMeshes(data[quality] as BlenderModelData)
    }))
  ];
}
