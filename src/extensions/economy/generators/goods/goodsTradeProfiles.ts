import type { Good, GoodTradeProfile, TradeScale, TradeTrend } from "../goodsGeneratorTypes";
import { MEDIEVAL_ARMOUR_PIECES } from "../medievalArmourContracts";

function tradeProfile(
  weight: TradeScale,
  bulk: TradeScale,
  rarity: TradeScale,
  distancePremium: TradeTrend,
  timeValueTrend: TradeTrend,
  durability: TradeScale,
  lossRisk: TradeScale
): GoodTradeProfile {
  return { weight, bulk, rarity, distancePremium, timeValueTrend, durability, lossRisk };
}

const DEFAULT_TRADE_PROFILE = tradeProfile(3, 3, 2, 0, 0, 3, 2);

const GOOD_TRADE_PROFILES: Record<string, GoodTradeProfile> = {
  Wood: tradeProfile(4, 5, 1, -1, 0, 4, 2),
  Stone: tradeProfile(5, 5, 1, -2, 0, 5, 1),
  Marble: tradeProfile(5, 5, 4, 1, 0, 4, 3),
  "Iron Ore": tradeProfile(5, 5, 3, -1, 0, 5, 3),
  "Copper Ore": tradeProfile(5, 5, 3, -1, 0, 5, 3),
  "Tin Ore": tradeProfile(5, 5, 4, 0, 0, 5, 3),
  "Lead Ore": tradeProfile(5, 5, 3, -1, 0, 5, 3),
  "Silver Ore": tradeProfile(4, 4, 4, 0, 0, 5, 3),
  "Gold Ore": tradeProfile(4, 4, 5, 0, 0, 5, 3),
  "Chromium Ore": tradeProfile(4, 4, 4, 1, 0, 5, 2),
  "Nickel Ore": tradeProfile(4, 4, 4, 1, 0, 5, 2),
  "Molybdenum Ore": tradeProfile(3, 3, 5, 2, 0, 5, 2),
  "Silicon Ore": tradeProfile(5, 5, 2, -1, 0, 5, 2),
  "Iron Ingot": tradeProfile(4, 3, 3, 1, 0, 5, 2),
  "Copper Ingot": tradeProfile(4, 3, 3, 1, 0, 5, 2),
  "Tin Ingot": tradeProfile(3, 2, 4, 2, 0, 5, 2),
  "Lead Ingot": tradeProfile(4, 3, 3, 1, 0, 5, 2),
  "Silver Ingot": tradeProfile(2, 1, 4, 2, 0, 5, 2),
  "Gold Ingot": tradeProfile(2, 1, 5, 3, 0, 5, 2),
  "Chromium Ingot": tradeProfile(3, 2, 4, 2, 0, 5, 2),
  "Nickel Ingot": tradeProfile(3, 2, 4, 2, 0, 5, 2),
  "Molybdenum Ingot": tradeProfile(2, 2, 5, 3, 0, 5, 2),
  "Silicon Ingot": tradeProfile(4, 3, 3, 1, 0, 5, 2),
  "Stainless Steel": tradeProfile(3, 2, 4, 2, 0, 5, 2),
  Grain: tradeProfile(4, 4, 1, -1, -1, 2, 3),
  Fodder: tradeProfile(4, 5, 1, -2, -1, 2, 3),
  Cattle: tradeProfile(5, 5, 2, 0, -2, 1, 5),
  Cats: tradeProfile(1, 1, 2, -2, -2, 1, 5),
  // Trained working dogs are a lean, fragile live cargo like Cats — mostly sold/kept locally
  // rather than hauled long distance.
  Dogs: tradeProfile(1, 1, 2, -2, -2, 1, 5),
  // Pigs don't drove well over distance (stress/weight loss), so local sale is preferred even more
  // than Grain's -1; distancePremium keeps that as an economic disincentive, not a hard trade ban.
  Pig: tradeProfile(4, 4, 1, -1, -2, 1, 5),
  // A live bird is cheap and fragile enough that it was essentially never a long-haul trade good —
  // distancePremium matches Stone's -2 ("definitely sell it locally").
  Chicken: tradeProfile(2, 2, 1, -2, -2, 1, 5),
  Fish: tradeProfile(3, 3, 1, -1, -2, 1, 5),
  Game: tradeProfile(3, 3, 2, 0, -2, 1, 5),
  Meat: tradeProfile(3, 3, 2, 0, -2, 1, 5),
  // durability bumped to the 1-5 scale's max (Phase 5, §9.4): wine ages/stores better than most
  // goods, and viticultureAllocation.ts's reallocation-speed smoothing needs Wine and Raisins to
  // actually differ (both were 4 pre-Phase-5) for "Wine reallocates slower than Raisins" to hold.
  Wine: tradeProfile(3, 3, 3, 2, 2, 5, 2),
  Olives: tradeProfile(3, 3, 2, 1, -1, 3, 2),
  Honey: tradeProfile(3, 3, 2, 1, 0, 4, 1),
  Salt: tradeProfile(3, 2, 2, 1, 0, 5, 1),
  Dates: tradeProfile(2, 3, 2, 1, -1, 3, 2),
  Horses: tradeProfile(5, 5, 3, 1, -2, 2, 5),
  Elephants: tradeProfile(5, 5, 5, 2, -2, 1, 5),
  Camels: tradeProfile(5, 5, 3, 1, -2, 2, 5),
  Hemp: tradeProfile(3, 4, 2, 0, 0, 3, 2),
  Pearls: tradeProfile(1, 1, 5, 3, 0, 5, 2),
  Gemstones: tradeProfile(1, 1, 5, 3, 0, 5, 2),
  Woad: tradeProfile(3, 3, 2, 1, 0, 3, 2),
  Madder: tradeProfile(3, 3, 2, 1, 0, 3, 2),
  Kermes: tradeProfile(1, 2, 4, 3, 0, 3, 2),
  Incense: tradeProfile(1, 2, 4, 3, 0, 4, 2),
  Silk: tradeProfile(1, 2, 5, 3, 0, 3, 2),
  Spices: tradeProfile(1, 2, 5, 3, 0, 4, 2),
  Cocoa: tradeProfile(2, 2, 4, 3, 0, 4, 2),
  Coffee: tradeProfile(1, 2, 4, 3, 1, 4, 2),
  Maize: tradeProfile(4, 4, 2, 1, -1, 3, 2),
  Rice: tradeProfile(4, 4, 2, 1, -1, 3, 2),
  Soybeans: tradeProfile(3, 3, 2, 0, -1, 3, 2),
  Rubber: tradeProfile(3, 3, 4, 3, 0, 4, 2),
  Amber: tradeProfile(1, 1, 4, 2, 0, 5, 1),
  Furs: tradeProfile(2, 4, 3, 2, 0, 3, 2),
  Sheep: tradeProfile(5, 5, 2, 0, -2, 1, 5),
  Slaves: tradeProfile(5, 5, 3, 1, -2, 1, 5),
  Tar: tradeProfile(4, 3, 2, 0, 0, 4, 2),
  Sulfur: tradeProfile(3, 3, 4, 2, 0, 4, 2),
  Saltpeter: tradeProfile(3, 3, 4, 2, 0, 4, 2),
  Coal: tradeProfile(5, 4, 2, 0, 0, 5, 2),
  Coke: tradeProfile(5, 4, 3, 1, 0, 5, 2),
  Horseshoes: tradeProfile(3, 3, 3, 1, 0, 4, 2),
  Nails: tradeProfile(2, 2, 3, 1, 0, 4, 2),
  Cauldrons: tradeProfile(4, 4, 3, 2, 0, 4, 2),
  Pewter: tradeProfile(4, 3, 3, 2, 0, 5, 1),
  Steel: tradeProfile(4, 3, 4, 1, 0, 5, 2),
  "Machine Parts": tradeProfile(3, 2, 4, 2, 0, 4, 2),
  "Copper Wire": tradeProfile(4, 3, 4, 1, 0, 5, 2),
  "Stationary Steam Engine": tradeProfile(5, 5, 5, 1, 0, 4, 3),
  Rail: tradeProfile(5, 5, 3, 0, 0, 5, 2),
  Locomotive: tradeProfile(5, 5, 5, 1, 0, 4, 3),
  "Marine Steam Engine": tradeProfile(5, 5, 5, 1, 0, 4, 3),
  "Lab Glassware": tradeProfile(2, 2, 4, 2, 0, 2, 4),
  Medicines: tradeProfile(2, 2, 4, 2, 1, 3, 3),
  "Sulfuric Acid": tradeProfile(4, 3, 4, 1, 0, 2, 5),
  "Coal Tar": tradeProfile(4, 3, 3, 0, 0, 3, 3),
  Charcoal: tradeProfile(4, 3, 2, 0, 0, 4, 2),
  Oil: tradeProfile(3, 3, 2, 1, 0, 4, 2),
  Mahogany: tradeProfile(4, 5, 5, 3, 0, 4, 2),
  Whales: tradeProfile(4, 4, 2, 0, -2, 1, 5),
  Sugarcane: tradeProfile(3, 4, 3, 2, -1, 2, 3),
  Tea: tradeProfile(1, 2, 4, 3, 0, 3, 2),
  Tobacco: tradeProfile(1, 2, 4, 3, 1, 3, 2),
  Clay: tradeProfile(5, 5, 1, -2, 0, 4, 2),
  Brick: tradeProfile(5, 4, 2, -1, 0, 5, 2),
  "White sand": tradeProfile(5, 5, 1, -2, 0, 5, 1),
  Leather: tradeProfile(3, 3, 2, 0, 0, 4, 2),
  Cloth: tradeProfile(2, 3, 2, 1, 0, 3, 2),
  "Wool Blankets": tradeProfile(2, 3, 2, 1, 0, 3, 2),
  "Wool Cloth": tradeProfile(2, 3, 2, 1, 0, 3, 2),
  "Wool Garments": tradeProfile(2, 3, 3, 2, 0, 3, 2),
  "Fine Wool Cloth": tradeProfile(2, 2, 3, 2, 0, 3, 2),
  "Fine Wool Garments": tradeProfile(2, 2, 3, 2, 0, 3, 2),
  Garments: tradeProfile(2, 3, 3, 2, 0, 3, 2),
  "Linen Garments": tradeProfile(2, 3, 3, 2, 0, 3, 2),
  Ceramics: tradeProfile(4, 4, 3, 1, 0, 2, 4),
  Glass: tradeProfile(3, 4, 4, 2, 0, 1, 5),
  Ropes: tradeProfile(3, 4, 2, 0, 0, 4, 2),
  Paper: tradeProfile(1, 2, 3, 2, 0, 2, 3),
  Ink: tradeProfile(1, 1, 3, 2, 0, 3, 2),
  Books: tradeProfile(2, 2, 4, 3, 0, 3, 3),
  Sails: tradeProfile(3, 4, 3, 1, 0, 3, 2),
  Sloop: tradeProfile(5, 5, 5, 0, 0, 4, 3),
  Caravel: tradeProfile(5, 5, 5, 0, 0, 4, 3),
  Galleon: tradeProfile(5, 5, 5, 0, 0, 4, 3),
  Boots: tradeProfile(2, 3, 2, 1, 0, 4, 2),
  "Leather Goods": tradeProfile(2, 3, 2, 1, 0, 4, 2),
  "Tallow Candles": tradeProfile(2, 3, 1, 0, 0, 3, 2),
  Harnesses: tradeProfile(3, 3, 3, 1, 0, 4, 2),
  Barrels: tradeProfile(4, 5, 1, -1, 0, 4, 2),
  Bronze: tradeProfile(5, 4, 3, 1, 0, 5, 2),
  Tools: tradeProfile(4, 3, 3, 2, 0, 5, 2),
  Arms: tradeProfile(4, 3, 4, 2, 0, 5, 3),
  Arrows: tradeProfile(2, 2, 2, 1, 0, 3, 3),
  Gunpowder: tradeProfile(3, 3, 4, 2, 0, 2, 5),
  Bullets: tradeProfile(2, 1, 3, 1, 0, 4, 3),
  Muskets: tradeProfile(3, 3, 4, 2, 0, 5, 3),
  Artillery: tradeProfile(5, 5, 4, 1, 0, 5, 3),
  Coins: tradeProfile(2, 1, 5, 3, 0, 5, 3),
  Jewelry: tradeProfile(1, 1, 5, 3, 0, 4, 3),
  "Preserved food": tradeProfile(4, 4, 2, 1, 0, 4, 2),
  Vinegar: tradeProfile(3, 3, 2, 1, 1, 4, 2),
  Cheese: tradeProfile(3, 3, 3, 1, 1, 3, 2),
  // Room-temperature shelf life of roughly a month (unwashed) puts this alongside Preserved food's
  // "keeps a while, not a fast-decay good" timeValueTrend, not the freshFood day-count model — but
  // low value density and fragility (durability/lossRisk) mean it's still not worth hauling far.
  Egg: tradeProfile(2, 3, 1, 1, 0, 2, 3),
  Beer: tradeProfile(4, 4, 2, 1, -1, 2, 3),
  // Heavy as ale, but dearer, and it keeps and travels like wine.
  Mead: tradeProfile(4, 4, 3, 1, 1, 4, 2),
  Liquor: tradeProfile(2, 2, 4, 2, 1, 4, 2),
  Candles: tradeProfile(2, 3, 3, 1, 0, 3, 2),
  Soap: tradeProfile(3, 3, 3, 1, 0, 4, 2),
  Perfume: tradeProfile(1, 1, 5, 3, 0, 3, 3),
  Peat: tradeProfile(4, 4, 2, 0, 0, 4, 2),
  Resin: tradeProfile(2, 2, 3, 2, 0, 4, 2),
  "Medicinal herbs": tradeProfile(1, 2, 4, 3, -1, 2, 3),
  Shellfish: tradeProfile(3, 3, 2, 0, -2, 1, 5),
  Reeds: tradeProfile(3, 4, 1, -1, 0, 3, 2),
  Goats: tradeProfile(4, 4, 2, 0, -2, 1, 5),
  Wool: tradeProfile(3, 4, 2, 1, 0, 4, 1),
  Flax: tradeProfile(3, 4, 2, 0, 0, 3, 2),
  Linen: tradeProfile(2, 3, 3, 2, 0, 3, 2),
  Cotton: tradeProfile(3, 4, 3, 1, 0, 3, 2),
  Tallow: tradeProfile(4, 3, 1, 0, -1, 2, 3),
  Beeswax: tradeProfile(2, 2, 3, 2, 0, 5, 1),
  Flour: tradeProfile(4, 4, 1, -1, -1, 1, 3),
  Bread: tradeProfile(3, 3, 1, -2, -2, 1, 4),
  Timber: tradeProfile(4, 5, 2, 0, 0, 4, 2),
  Alum: tradeProfile(3, 3, 4, 2, 0, 5, 1),
  Ash: tradeProfile(5, 5, 1, -2, 0, 3, 2),
  Potash: tradeProfile(2, 2, 3, 2, 0, 5, 1),
  Slag: tradeProfile(5, 5, 1, -2, 0, 5, 1),
  Ivory: tradeProfile(1, 1, 5, 3, 0, 5, 2),
  Coral: tradeProfile(1, 1, 4, 3, 0, 4, 2),
  Stockfish: tradeProfile(3, 3, 2, 1, 0, 4, 2),
  "Spinning Wheel": tradeProfile(4, 4, 3, 1, 0, 4, 2),
  // Fresh fruit spoils faster than Grain (durability/timeValueTrend below Grain's tradeProfile(4,4,1,-1,-1,2,3)).
  Grapes: tradeProfile(4, 4, 1, -1, -2, 1, 3),
  // Dried, shelf-stable — same profile class as Stockfish.
  Raisins: tradeProfile(3, 3, 2, 1, 0, 4, 2),
  // A single piece travels like other durable craft goods. A harness or a bard is the heavier crate.
  ...Object.fromEntries(
    MEDIEVAL_ARMOUR_PIECES.map(piece => [
      piece.name,
      piece.heavy ? tradeProfile(3, 3, 4, 2, 0, 5, 2) : tradeProfile(2, 2, 3, 2, 0, 5, 2)
    ])
  )
};

export function getDefaultGoodTradeProfile(good: Pick<Good, "name" | "tags" | "unit" | "value">): GoodTradeProfile {
  const profile = GOOD_TRADE_PROFILES[good.name];
  if (profile) return { ...profile };

  const isLuxury = good.tags.includes("luxury") || good.value >= 8;
  const isFood = good.tags.includes("food");
  const isMineral = good.tags.includes("mineral") || good.tags.includes("ore");
  const isLiveCargo = good.unit === "head" || good.unit === "slave";

  return {
    ...DEFAULT_TRADE_PROFILE,
    weight: isMineral ? 5 : isLiveCargo ? 5 : isLuxury ? 2 : DEFAULT_TRADE_PROFILE.weight,
    bulk: isLiveCargo ? 5 : isLuxury ? 2 : DEFAULT_TRADE_PROFILE.bulk,
    rarity: isLuxury ? 4 : DEFAULT_TRADE_PROFILE.rarity,
    distancePremium: isLuxury ? 2 : DEFAULT_TRADE_PROFILE.distancePremium,
    timeValueTrend: isFood || isLiveCargo ? -1 : DEFAULT_TRADE_PROFILE.timeValueTrend,
    durability: isFood || isLiveCargo ? 2 : DEFAULT_TRADE_PROFILE.durability,
    lossRisk: isLiveCargo ? 5 : isFood ? 3 : DEFAULT_TRADE_PROFILE.lossRisk
  };
}
