/** The weights of what a person is committed to, by role, birth and personality. */

import type {
  Character,
  CharacterRoleClass,
  CommitmentKind,
  SocialStratum
} from "@/extensions/characters/characterTypes";
import { applyFormCommitmentBoost } from "@/extensions/characters/cultureFormPacks";
import { characterHasSpymasterOffice } from "../roleClass";
import { isLowBirthStratum, isNobleStratum } from "../socialStrata";

export function commitmentWeights(
  roleClass: CharacterRoleClass,
  formName?: string,
  character?: Character
): Partial<Record<CommitmentKind, number>> {
  const base: Partial<Record<CommitmentKind, number>> = (() => {
    // Spymasters: personal loyalty, office secrecy, self-preservation (spec §4.5).
    if (character && characterHasSpymasterOffice(character) && roleClass === "central_officer") {
      return { liege: 25, office: 20, self: 20, state: 15, wealth: 10, house: 10 };
    }
    switch (roleClass) {
      case "ruler":
        return { state: 30, house: 25, domain: 15, faith: 10, self: 10, ideology: 5, people: 5 };
      case "central_officer":
        return { house: 35, liege: 20, office: 15, state: 10, wealth: 10, self: 10 };
      case "province_lord":
        return { domain: 30, house: 30, family: 15, state: 10, liege: 10, wealth: 5 };
      case "commander":
        // Marshals lean state/office slightly more than camp captains (craft/comrades).
        return { comrades: 22, liege: 18, craft: 14, state: 18, office: 8, self: 8, house: 8, wealth: 4 };
      case "religious":
        return { faith: 45, office: 15, state: 10, people: 10, house: 10, craft: 10 };
      case "merchant":
        return { wealth: 30, craft: 20, family: 15, house: 10, self: 10, domain: 10, state: 5 };
      default:
        return { family: 25, self: 20, wealth: 15, craft: 15, state: 10, faith: 10, people: 5 };
    }
  })();

  // Form pack boosts (theocracy / republic / horde / empire / monarchy)
  applyFormCommitmentBoost(base, formName);

  // Sovereign rulers have no personal overlord to serve. Form packs (e.g. monarchy
  // liege:+10) and honor boosts must not reintroduce "liege" as their primary axis.
  // Vassal kings under a suzerain can be modeled later via diplomacy, not by default.
  if (roleClass === "ruler") {
    delete base.liege;
  }

  return base;
}

/**
 * Birth vs office gap: commoners elevated to power chase self/wealth/office more than house glory.
 * Freedmen / slave-born retain family & patron loyalty (spec §4.5).
 */
export function applyStratumToCommitmentWeights(
  weights: Partial<Record<CommitmentKind, number>>,
  stratum: SocialStratum | undefined,
  roleClass: CharacterRoleClass
): Partial<Record<CommitmentKind, number>> {
  const w = { ...weights };
  if (!stratum) return w;

  const elevatedOffice =
    roleClass === "central_officer" ||
    roleClass === "commander" ||
    roleClass === "province_lord" ||
    roleClass === "ruler";

  if (isLowBirthStratum(stratum) && elevatedOffice) {
    w.self = (w.self ?? 0) + 20;
    w.wealth = (w.wealth ?? 0) + 15;
    w.office = (w.office ?? 0) + 12;
    w.house = Math.max(0, (w.house ?? 0) - 12);
  }
  if (stratum === "freedman" || stratum === "slave_born") {
    w.family = (w.family ?? 0) + 18;
    w.patron = (w.patron ?? 0) + 22;
    w.self = (w.self ?? 0) + 12;
    w.state = Math.max(0, (w.state ?? 0) - 5);
  }
  if (stratum === "merchant_born" && roleClass !== "merchant") {
    w.wealth = (w.wealth ?? 0) + 10;
    w.craft = (w.craft ?? 0) + 8;
  }
  return w;
}

export function applyPersonalityToCommitmentWeights(
  weights: Partial<Record<CommitmentKind, number>>,
  character: Character,
  roleClass: CharacterRoleClass,
  stratum?: SocialStratum
): Partial<Record<CommitmentKind, number>> {
  const p = character.personality;
  const w = { ...weights };
  if (p.piety >= 80 && p.zeal >= 70) w.faith = (w.faith ?? 0) + 40;
  if (p.greed >= 80 && p.honor <= 40) {
    w.wealth = (w.wealth ?? 0) + 30;
    w.self = (w.self ?? 0) + 20;
    // Territorial greed among landholders (domain hunger).
    if (roleClass === "province_lord" || roleClass === "ruler") {
      w.domain = (w.domain ?? 0) + 15;
    }
  }
  if (p.compassion >= 80 && p.greed <= 40) {
    w.people = (w.people ?? 0) + 25;
    w.family = (w.family ?? 0) + 15;
  }
  if (p.vengefulness >= 85) w.rivalry = (w.rivalry ?? 0) + 35;
  if (p.sociability <= 20) {
    w.comrades = Math.max(0, (w.comrades ?? 0) - 15);
    w.people = Math.max(0, (w.people ?? 0) - 10);
    w.craft = (w.craft ?? 0) + 15;
    w.self = (w.self ?? 0) + 10;
  }
  // Pleasure-first lives: reachable hedonism axis (was a dead CommitmentKind).
  if (p.piety <= 35 && p.energy >= 65 && p.honor <= 55 && (p.sociability >= 60 || p.boldness >= 65)) {
    w.hedonism = (w.hedonism ?? 0) + 28;
  }
  if (p.honor >= 85) {
    w.house = (w.house ?? 0) + 15;
    // Personal fealty is a noble / subject-of-lord pattern; low-birth freemen less so.
    if (roleClass !== "ruler") {
      if (isNobleStratum(stratum) || roleClass === "commander" || roleClass === "central_officer") {
        w.liege = (w.liege ?? 0) + 15;
      } else {
        w.family = (w.family ?? 0) + 10;
        w.house = (w.house ?? 0) + 5;
      }
    } else {
      w.state = (w.state ?? 0) + 10;
      w.house = (w.house ?? 0) + 5;
    }
  }
  if (roleClass === "ruler") {
    delete w.liege;
  }
  return w;
}
