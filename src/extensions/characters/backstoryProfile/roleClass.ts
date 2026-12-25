/** The role class of a person, read from titles and roles. */

import type { Character, CharacterRoleClass } from "@/extensions/characters/characterTypes";

const RELIGIOUS_TITLE_RE = /chaplain|priest|dean|vicar|bishop|cleric|imam|monk|abb|pontiff|patriarch|caliph/i;
/** Field command and war leadership — includes Marshal / General (not only "Commander"). */
const MARTIAL_COMMAND_TITLE_RE = /^(Commander|Admiral|Marshal|General|Warlord)$/i;
const SPYMASTER_TITLE_RE = /spymaster|spy\b|intelligence|secretar.*state|whisper/i;

export function isSpymasterTitle(title: string): boolean {
  return SPYMASTER_TITLE_RE.test(title);
}

export function isMartialCommandTitle(title: string): boolean {
  return MARTIAL_COMMAND_TITLE_RE.test(title);
}

export function characterHasSpymasterOffice(character: Character): boolean {
  return character.titles.some(t => isSpymasterTitle(t.title));
}

export function inferRoleClass(character: Character): CharacterRoleClass {
  const roles = character.roles ?? [];
  if (roles.some(r => /market|merchant|guild|company/i.test(r.kind) || /merchant|guild/i.test(r.source))) {
    return "merchant";
  }

  for (const title of character.titles) {
    if ((title.entityType === "province" || title.entityType === "holding") && title.landed) return "province_lord";
    // Marshal / Admiral / field generals are military careers, not generic court officers.
    if (isMartialCommandTitle(title.title)) return "commander";
    if (RELIGIOUS_TITLE_RE.test(title.title)) return "religious";
    if (title.landed && title.entityType === "state") return "ruler";
  }

  if (character.titles.some(t => (t.entityType === "state" || t.entityType === "holding") && !t.landed)) {
    return "central_officer";
  }
  return "ordinary";
}
