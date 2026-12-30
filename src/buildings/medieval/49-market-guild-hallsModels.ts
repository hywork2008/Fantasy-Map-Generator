import { DEFAULT_AUTHOR } from "@/buildings/authors";
import { type BlenderModelData, blenderModelsMerged } from "@/buildings/blender/blenderModel";
import hallHigh from "@/buildings/blender/models/guild-market-arcade.high.json";
import hallLow from "@/buildings/blender/models/guild-market-arcade.low.json";
import goodsBakingHigh from "@/buildings/blender/models/guild-market-arcade-goods.baking.high.json";
import goodsBakingLow from "@/buildings/blender/models/guild-market-arcade-goods.baking.low.json";
import goodsBookTradesHigh from "@/buildings/blender/models/guild-market-arcade-goods.book-trades.high.json";
import goodsBookTradesLow from "@/buildings/blender/models/guild-market-arcade-goods.book-trades.low.json";
import goodsBrewingHigh from "@/buildings/blender/models/guild-market-arcade-goods.brewing.high.json";
import goodsBrewingLow from "@/buildings/blender/models/guild-market-arcade-goods.brewing.low.json";
import goodsGlasswarePotteryHigh from "@/buildings/blender/models/guild-market-arcade-goods.glassware-pottery.high.json";
import goodsGlasswarePotteryLow from "@/buildings/blender/models/guild-market-arcade-goods.glassware-pottery.low.json";
import goodsLeatherHigh from "@/buildings/blender/models/guild-market-arcade-goods.leather.high.json";
import goodsLeatherLow from "@/buildings/blender/models/guild-market-arcade-goods.leather.low.json";
import goodsMasonryHigh from "@/buildings/blender/models/guild-market-arcade-goods.masonry.high.json";
import goodsMasonryLow from "@/buildings/blender/models/guild-market-arcade-goods.masonry.low.json";
import goodsMetallurgyHigh from "@/buildings/blender/models/guild-market-arcade-goods.metallurgy.high.json";
import goodsMetallurgyLow from "@/buildings/blender/models/guild-market-arcade-goods.metallurgy.low.json";
import goodsTextilesHigh from "@/buildings/blender/models/guild-market-arcade-goods.textiles.high.json";
import goodsTextilesLow from "@/buildings/blender/models/guild-market-arcade-goods.textiles.low.json";
import goodsVictuallingHigh from "@/buildings/blender/models/guild-market-arcade-goods.victualling.high.json";
import goodsVictuallingLow from "@/buildings/blender/models/guild-market-arcade-goods.victualling.low.json";
import goodsWoodworkingHigh from "@/buildings/blender/models/guild-market-arcade-goods.woodworking.high.json";
import goodsWoodworkingLow from "@/buildings/blender/models/guild-market-arcade-goods.woodworking.low.json";
import { type ModelVariant, variantId } from "@/buildings/modelVariants";
import { ENCLOSED_GUILD_TRADES, type EnclosedGuildRole } from "./enclosedGuildTrades";
import { assembleMarketGuildHall, MARKET_GUILD_HALL, marketGuildHallParts } from "./marketGuildHall";
import type { MedievalModel } from "./modelKit";

export const models: MedievalModel[] = ENCLOSED_GUILD_TRADES.map(({ id: role, name }) => {
  const id = `trade-hall.guild-market-arcade.${role}`,
    family = `medieval.${id}`;
  return {
    id,
    task: 49,
    name: name.replace("Enclosed ", "Market-side "),
    author: DEFAULT_AUTHOR,
    size: [17.2, 8.9, 9.2],
    note: "T1b guild-market-arcade v2: open inspection floor, east exterior stair and 36 assembly seats. Ground entrance is in the east outer bay. No workshop or dwelling capacity. Both qualities share body and ports; CE places it in an English-style town's market place as its guildhall (docs/plan/bv-workhome-facade-variation.md W5c).",
    create: () => assembleMarketGuildHall(role, "low"),
    variants: (["low", "high"] as const).map(quality => ({
      id: variantId(family, quality, DEFAULT_AUTHOR),
      family,
      level: quality,
      label: quality === "low" ? "Low" : "High",
      author: DEFAULT_AUTHOR,
      create: () => assembleMarketGuildHall(role, quality)
    })),
    parts: selected => marketGuildHallParts(role, selected?.includes("@high#") ? "high" : "low"),
    assembleParts: parts => assembleMarketGuildHall(role, parts[0]?.quality === "high" ? "high" : "low", parts)
  };
});

// The Blender-built market-side guildhall (assets-src/models/guildhall.py, docs/plan/mv-blender-models.md §37): a stone
// arcade of pointed arches under a close-studded hall with mullioned windows and a tiled roof, the outside stair at the
// east end, after Thaxted Guildhall; one hall for every trade, with that trade's goods on the inspection tables merged
// into it. Same body, doors, stair and plan as the earlier model.
const BLENDER_GOODS: Record<EnclosedGuildRole, Record<"low" | "high", unknown>> = {
  textiles: { low: goodsTextilesLow, high: goodsTextilesHigh },
  leather: { low: goodsLeatherLow, high: goodsLeatherHigh },
  baking: { low: goodsBakingLow, high: goodsBakingHigh },
  brewing: { low: goodsBrewingLow, high: goodsBrewingHigh },
  victualling: { low: goodsVictuallingLow, high: goodsVictuallingHigh },
  woodworking: { low: goodsWoodworkingLow, high: goodsWoodworkingHigh },
  metallurgy: { low: goodsMetallurgyLow, high: goodsMetallurgyHigh },
  "glassware-pottery": { low: goodsGlasswarePotteryLow, high: goodsGlasswarePotteryHigh },
  masonry: { low: goodsMasonryLow, high: goodsMasonryHigh },
  "book-trades": { low: goodsBookTradesLow, high: goodsBookTradesHigh }
};
for (const model of models) {
  const role = model.id.slice("trade-hall.guild-market-arcade.".length) as EnclosedGuildRole;
  const family = `medieval.${model.id}`;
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
      create: () => {
        const output = blenderModelsMerged([
          (quality === "low" ? hallLow : hallHigh) as unknown as BlenderModelData,
          BLENDER_GOODS[role][quality] as BlenderModelData
        ]);
        output.group.userData.placementSpec = MARKET_GUILD_HALL;
        return output;
      }
    }))
  ];
  const parts = model.parts!;
  // The Blender edition is one baked mesh with no parts of its own to list.
  model.parts = (selected, preset) => (selected?.includes("~blender") ? [] : parts(selected, preset));
}
