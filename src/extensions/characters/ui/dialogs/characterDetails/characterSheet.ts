import type { TFunction } from "i18next";
import { formatCharacterAge } from "@/extensions/characters/characterAge";
import { getCharacterHealth } from "@/extensions/characters/characterHealth";
import type { Character } from "@/extensions/characters/characterTypes";
import { readAppearanceViews } from "./appearanceViews";
import { readCharacterWorld } from "./characterWorld";
import { readIdentity } from "./identity";
import { createPlaceNames, describeLocation } from "./placeNames";
import { readSocialTies } from "./socialTies";

/** Life, death and sickness in words. */
function readCondition(character: Character, t: TFunction) {
  const statusText = character.dead
    ? character.deathYear
      ? t("characters.deceasedWithYear", { age: formatCharacterAge(character), year: character.deathYear })
      : t("characters.deceased", { age: formatCharacterAge(character) })
    : t("characters.alive");

  const healthValue = getCharacterHealth(character);
  const sickStatusText = character.affliction
    ? t("characters.sickStatus", {
        disease: t(`characters.afflictionKind.${character.affliction.kind}`),
        severity: t(`characters.afflictionSeverity.${character.affliction.severity}`)
      })
    : null;

  return { statusText, healthValue, sickStatusText };
}

/** Everything about one character that the tabs show and the CSV file lists. */
export function readCharacterSheet(character: Character, playerCharacterId: number | null, t: TFunction) {
  const world = readCharacterWorld();
  const identity = readIdentity(character, world, t);
  const placeNames = createPlaceNames(world, t);
  return {
    character,
    ...world,
    ...identity,
    ...readAppearanceViews(character, playerCharacterId, identity.demonIdentity, world, t),
    ...placeNames,
    locationStr: describeLocation(character, world, t),
    ...readSocialTies(character, world, placeNames.formatBurgPlace, t),
    ...readCondition(character, t)
  };
}

export type CharacterSheet = ReturnType<typeof readCharacterSheet>;
