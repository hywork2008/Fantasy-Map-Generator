/** The taste ids and the goods that match them. */

import { DAILY_TASTE_GOODS, DAILY_TASTE_IDS } from "@/extensions/characters/dailyTastes";

export const TASTE_CATALOG = [
  ...DAILY_TASTE_IDS,
  "wine",
  "feast",
  "lust",
  "gambling",
  "luxury",
  "hunting",
  "sport",
  "books",
  "correspondence",
  "music",
  "art",
  "maps",
  "machinery",
  "theology",
  "law",
  "company",
  "salon",
  "solitude",
  "flattery",
  "debate",
  "gossip",
  "ceremony",
  "soldiers",
  "courtiers",
  "merchants",
  "clergy",
  "peasants",
  "foreigners",
  "nobles",
  "war",
  "peace",
  "corruption",
  "gold",
  "land",
  "titles_glory",
  "piety_practice",
  "cruelty",
  "mercy",
  "pets",
  "horses"
] as const;

/**
 * Good names preferred by each taste id (for gift matching).
 * Jewelry stays under luxury/gold (not art) so bribes of jewels don't double-count as fine art.
 * Ceramics/Glass cover pottery and glassware as objets d'art under `art`.
 */
export const TASTE_GOOD_MATCH: Readonly<Record<string, readonly string[]>> = {
  ...DAILY_TASTE_GOODS,
  wine: ["Wine", "Liquor", "Beer"],
  feast: ["Spices", "Wine", "Cheese", "Honey"],
  salon: ["Honey", "Spices", "Perfume", "Silk", "Cheese"],
  luxury: ["Silk", "Jewelry", "Perfume", "Garments", "Fine Wool Garments"],
  art: ["Artworks", "Sculptures", "Tapestries", "Marble", "Ivory", "Ceramics", "Glass"],
  music: ["Instruments"],
  books: ["Books", "Paper", "Ink"],
  correspondence: ["Paper", "Ink", "Books"],
  gold: ["Coins", "Gold Ingot", "Jewelry"],
  gambling: ["Coins"],
  theology: ["Incense", "Candles", "Relics"],
  piety_practice: ["Incense", "Candles", "Relics"],
  hunting: ["Horses", "Furs", "Arms"],
  lust: ["Perfume", "Silk", "Wine"],
  ceremony: ["Incense", "Silk", "Jewelry"],
  gossip: ["Perfume", "Wine", "Silk"],
  horses: ["Horses"]
};
