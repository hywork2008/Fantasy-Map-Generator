import type { WorldContext } from "@/context/worldContext";
import { defaultMonoRacialForRaceKey, isFantasyCulturesSet } from "@/data/raceCivicStance";
import { createDefaultRaces, DEFAULT_RACE_KEY, raceIdByKey, UNKNOWN_RACE_ID } from "@/data/races";
import { mapSetting } from "@/simulation/mapOptions";
import type { Culture, RaceKey } from "@/types/models";
import type { PackedGraph } from "@/types/PackedGraph";

/** Bind each culture to a race id; seed pack.races when missing. Drops transient raceKey. */
export function assignCultureRaces(world: WorldContext, pack: PackedGraph, cultures: Culture[]): void {
  if (!pack.races?.length) pack.races = createDefaultRaces();
  const races = pack.races;

  for (const c of cultures) {
    const key = (c.raceKey ?? DEFAULT_RACE_KEY) as RaceKey;
    if (c.race === undefined || c.race === null) {
      c.race = c.i === 0 ? UNKNOWN_RACE_ID : raceIdByKey(races, key);
    }
    delete c.raceKey;
    // Gender policy lives on Race; strip obsolete culture-level copy after migration.
    if (c.characterGender !== undefined) {
      const race = races[c.race];
      if (race && race.characterGender === undefined) race.characterGender = c.characterGender;
      delete c.characterGender;
    }
    // Mono is the map default. Rare mixed polities only for human/elf/dwarf
    // (diplomatic core), and only on High/Dark Fantasy maps — other culture
    // sets (European, World, Oriental, …) have no elf/dwarf lore, so their
    // human cultures must never roll into a "mixed" court that could staff one.
    // See src/data/raceCivicStance.ts and multi-race-geopolitics.md.
    if (c.monoRacial === undefined) {
      const raceKey = (races[c.race]?.key ?? key) as RaceKey;
      const culturesSet = mapSetting("culturesSet", world);
      c.monoRacial = isFantasyCulturesSet(culturesSet) ? defaultMonoRacialForRaceKey(raceKey, Math.random) : true;
    }
  }
}
