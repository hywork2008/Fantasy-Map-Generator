import type { Character } from "@/extensions/characters/characterTypes";
import type { ReputationLabel } from "@/extensions/characters/prestige";
import { getCharacterRoleLabel, getCharacterTitleLabel } from "@/extensions/characters/utils/characterLabels";

export function reputationLabelI18nKey(label: ReputationLabel): string {
  switch (label) {
    case "home":
      return "characters.reputationLabelHome";
    case "hero":
      return "characters.reputationLabelHero";
    case "infamous":
      return "characters.reputationLabelInfamous";
    case "unknown":
      return "characters.reputationLabelUnknown";
    case "noted":
      return "characters.reputationLabelNoted";
  }
}

/** Primary office label for overview/relation tables (first title, else first role). */
export function getOfficeLabel(character: Character): string {
  const holding = character.titles[0];
  if (holding) return getCharacterTitleLabel(holding.title);
  const role = character.roles?.[0];
  return role ? getCharacterRoleLabel(role) : "";
}

/** State used for “same country” checks: nationality when known, else affiliation. */
export function getCountryStateId(character: Character): number {
  return character.nationalityStateId ?? character.state;
}
