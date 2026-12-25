/** Who routinely meets whom, by portfolio. */

import type { Character } from "@/extensions/characters/characterTypes";
import { inferRoleClass, isMartialCommandTitle } from "../roleClass";

/** Field regiment/fleet command titles — not central court martial offices (Marshal). */
const FIELD_COMMAND_TITLE_RE = /^(Commander|Admiral)$/i;

/** Court-side martial offices that still belong in the power-player clique. */
const COURT_MARTIAL_TITLE_RE = /^(Marshal|General|Minister of War)$/i;

/**
 * Who routinely meets whom, by portfolio.
 * - court: council / crown peers
 * - military: Marshal ↔ field commanders, frontier lords
 * - commerce: Chancellor/Steward/ruler ↔ capital top merchants
 * - faith: chaplains and clergy
 */
export type AudienceSphere = "court" | "military" | "commerce" | "faith";

export function isMilitaryRole(character: Character): boolean {
  const cls = inferRoleClass(character);
  if (cls === "commander" || cls === "ruler") return true;
  return character.titles.some(t => isMartialCommandTitle(t.title) || /Marshal|War|General|Admiral/i.test(t.title));
}

/**
 * Court / provincial power holders who always share a thin institutional solidarity edge.
 * Field Commander/Admiral are intentionally excluded — they sit under the Marshal, not the crown.
 */
export function isCourtPowerPlayer(character: Character): boolean {
  const cls = inferRoleClass(character);
  if (cls === "ruler" || cls === "central_officer" || cls === "province_lord") return true;
  // Marshal/General keep court standing even though inferRoleClass maps them to "commander".
  return character.titles.some(t => COURT_MARTIAL_TITLE_RE.test(t.title));
}

/** Regiment/fleet officer (Commander/Admiral), as opposed to court Marshal. */
export function isFieldCommander(character: Character): boolean {
  return character.titles.some(t => FIELD_COMMAND_TITLE_RE.test(t.title));
}

/** Court war portfolio (Marshal / General / Minister of War). */
export function isCourtMartialOfficer(character: Character): boolean {
  return character.titles.some(t => COURT_MARTIAL_TITLE_RE.test(t.title));
}

export function isMerchantCharacter(character: Character): boolean {
  return inferRoleClass(character) === "merchant";
}

function isDiplomaticOfficeTitle(title: string): boolean {
  return /Chancellor|Foreign Affairs|Diplomat|Envoy|Secretary of State/i.test(title);
}

function isStewardshipOfficeTitle(title: string): boolean {
  return /^(Steward|Prime Minister|Minister of Finance|Treasurer)$/i.test(title) || /Finance|Treasury/i.test(title);
}

function isFaithOfficeTitle(title: string): boolean {
  return /Chaplain|Priest|Priestess|Bishop|Cleric|Imam|Dean|Vicar|Patriarch|Pontiff/i.test(title);
}

/**
 * Portfolio spheres for contact filtering. Overlap is required before solidarity can seed.
 * Rulers deliberately lack "military" so field commanders report via the Marshal.
 */
export function getAudienceSpheres(character: Character): ReadonlySet<AudienceSphere> {
  const spheres = new Set<AudienceSphere>();
  const cls = inferRoleClass(character);

  if (isFieldCommander(character)) {
    spheres.add("military");
    return spheres;
  }

  if (isMerchantCharacter(character)) {
    spheres.add("commerce");
    return spheres;
  }

  if (cls === "ruler") {
    spheres.add("court");
    spheres.add("commerce"); // rare audiences with the capital market head only
    spheres.add("faith");
    return spheres;
  }

  if (cls === "province_lord") {
    spheres.add("court");
    spheres.add("military");
    return spheres;
  }

  if (cls === "religious") {
    spheres.add("faith");
    if (character.titles.some(t => t.entityType === "state")) spheres.add("court");
    return spheres;
  }

  if (isCourtPowerPlayer(character) || cls === "central_officer" || cls === "commander") {
    spheres.add("court");
    for (const holding of character.titles) {
      const title = holding.title;
      if (isCourtMartialOfficer(character) || COURT_MARTIAL_TITLE_RE.test(title)) spheres.add("military");
      if (isDiplomaticOfficeTitle(title) || isStewardshipOfficeTitle(title)) spheres.add("commerce");
      if (isFaithOfficeTitle(title)) spheres.add("faith");
    }
  }

  // Unmapped state titles still sit at court rather than becoming universal contacts.
  if (spheres.size === 0 && isCentralGovernment(character)) {
    spheres.add("court");
  }

  return spheres;
}

export function spheresIntersect(a: Character, b: Character): boolean {
  const sa = getAudienceSpheres(a);
  const sb = getAudienceSpheres(b);
  for (const sphere of sa) {
    if (sb.has(sphere)) return true;
  }
  return false;
}

export function hasAudienceSphere(character: Character, sphere: AudienceSphere): boolean {
  return getAudienceSpheres(character).has(sphere);
}

export function isCentralGovernment(character: Character): boolean {
  return character.titles.some(t => t.entityType === "state");
}
