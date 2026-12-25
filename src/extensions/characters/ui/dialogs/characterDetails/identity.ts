import type { TFunction } from "i18next";
import { arcaneBand, resolveRaceSupernatural } from "@/extensions/characters/arcane";
import { getMapCulturesSet } from "@/extensions/characters/charactersContext";
import type { Character } from "@/extensions/characters/characterTypes";
import { resolveCharacterRaceName } from "@/extensions/characters/controllers/characters-overview";
import { getRaceById, isFantasyCulturesSet } from "@/extensions/hostRaces";
import type { CharacterWorld } from "./characterWorld";

/** Culture, race and supernatural gifts, with a Demon's true ones behind the human cover. */
export function readIdentity(character: Character, world: CharacterWorld, t: TFunction) {
  const { cultures, races } = world;
  const culturesSet = getMapCulturesSet();
  const cultureName = cultures[character.culture]?.name ?? t("characters.unknown");
  // Prefer shared resolver: Wildlands/Unknown (race 0) displays as Human, not catalog "Unknown".
  const raceName = resolveCharacterRaceName(character, races, cultures);
  const showSupernatural = isFantasyCulturesSet(culturesSet);
  const demonIdentity = character.demonInfiltration?.demonIdentity;
  const supernaturalRace = getRaceById(
    races,
    demonIdentity?.race ?? character.race ?? cultures[character.culture]?.race
  );
  const supernatural = resolveRaceSupernatural(supernaturalRace);
  const arcaneScore = demonIdentity?.arcane ?? character.arcane ?? 0;
  const bandId = arcaneBand(arcaneScore);
  const raceAppearanceText =
    character.raceAppearance?.kind === "demon"
      ? t("characters.demonHorns", { animal: character.raceAppearance.hornAnimal })
      : character.raceAppearance?.kind === "beastfolk"
        ? t("characters.beastfolkAppearance", {
            animal: character.raceAppearance.animal,
            furryScale: character.raceAppearance.furryScale
          })
        : undefined;

  return {
    cultureName,
    raceName,
    showSupernatural,
    demonIdentity,
    supernaturalRace,
    supernatural,
    arcaneScore,
    bandId,
    raceAppearanceText
  };
}
