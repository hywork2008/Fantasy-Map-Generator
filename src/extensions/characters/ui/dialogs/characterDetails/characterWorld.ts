import { getCharacters, getWorldContext } from "@/extensions/characters/charactersContext";
import { getEconomyMarkets } from "./economyReadings";

/** The collections of the live map that the character sheet looks names up in. */
export function readCharacterWorld() {
  const worldContext = getWorldContext();
  const characters = getCharacters();
  const states = worldContext.pack.states;
  const provinces = worldContext.pack.provinces;
  const cultures = worldContext.pack.cultures;
  const races = worldContext.pack.races ?? [];
  const burgs = worldContext.pack.burgs;
  const dynasties = worldContext.pack.dynasties ?? [];
  const markets = getEconomyMarkets(worldContext.pack);
  return { characters, states, provinces, cultures, races, burgs, dynasties, markets };
}

export type CharacterWorld = ReturnType<typeof readCharacterWorld>;
