/** The weights of the birth stratum, by role, form of government and race. */

import { getWorldContext, hasCharactersContext } from "@/extensions/characters/charactersContext";
import type { Character, CharacterRoleClass, SocialStratum } from "@/extensions/characters/characterTypes";
import { applyFormStratumMultiplier, getFormPack, isSlaveryCommonForm } from "@/extensions/characters/cultureFormPacks";
import { isBoundServitorRaceKey } from "@/extensions/characters/raceBoundServitors";
import { getRaceById } from "@/extensions/hostRaces";
import { characterHasSpymasterOffice } from "../roleClass";

function characterRaceKey(character: Character | undefined): string | undefined {
  if (!character || !hasCharactersContext()) return undefined;
  try {
    return getRaceById(getWorldContext().pack.races, character.race)?.key;
  } catch {
    return undefined;
  }
}

export function stratumWeights(
  roleClass: CharacterRoleClass,
  formName?: string,
  character?: Character
): Partial<Record<SocialStratum, number>> {
  const pack = getFormPack(formName);
  let weights: Partial<Record<SocialStratum, number>>;

  // Bound thralls (wyrmkin under dragons): slave/freedman stock, not free merchant dynasties.
  const raceKey = characterRaceKey(character);
  if (isBoundServitorRaceKey(raceKey)) {
    if (roleClass === "merchant") {
      weights = { slave_born: 45, freedman: 30, commoner: 15, merchant_born: 10 };
    } else {
      weights = { slave_born: 40, freedman: 35, commoner: 25 };
    }
  } else if (character && characterHasSpymasterOffice(character) && roleClass === "central_officer") {
    // Spymasters: deliberately blurred origins (spec §3.3) — not the high-noble court table.
    weights = { minor_noble: 30, gentry: 30, commoner: 25, foreigner: 10, unknown: 5 };
  } else {
    switch (roleClass) {
      case "ruler":
        // Form packs may replace the feudal "blood royal" prior (republic / theocracy / horde).
        weights = pack.rulerStratumWeights
          ? { ...pack.rulerStratumWeights }
          : { royal: 70, high_noble: 25, unknown: 5 };
        break;
      case "central_officer":
        // Medieval Western courts lean noble; empires later inject freedman/slave paths via form mult.
        weights = { high_noble: 35, minor_noble: 28, gentry: 22, commoner: 12, foreigner: 3 };
        break;
      case "commander":
        // Blend field captains (commoner rise) with aristocratic marshals (high_noble).
        weights = {
          high_noble: 18,
          minor_noble: 32,
          gentry: 18,
          commoner: 22,
          freedman: 5,
          foreigner: 5
        };
        break;
      case "province_lord":
        weights = { high_noble: 30, minor_noble: 55, gentry: 15 };
        break;
      case "religious":
        weights = { clergy_orphan: 25, minor_noble: 30, gentry: 25, commoner: 20 };
        break;
      case "merchant":
        weights = { merchant_born: 50, commoner: 30, freedman: 10, minor_noble: 5, foreigner: 5 };
        break;
      default:
        weights = { commoner: 50, gentry: 20, merchant_born: 15, minor_noble: 10, freedman: 5 };
    }
  }

  applyFormStratumMultiplier(weights, formName);

  // Slavery-common forms: open rare slave_born / freedman slots on power careers.
  if (isSlaveryCommonForm(formName)) {
    if (roleClass === "commander" || roleClass === "central_officer") {
      weights.slave_born = (weights.slave_born ?? 0) + 6;
      weights.freedman = (weights.freedman ?? 0) + 8;
    }
    if (roleClass === "ordinary") {
      weights.slave_born = (weights.slave_born ?? 0) + 4;
      weights.freedman = (weights.freedman ?? 0) + 6;
    }
  }

  return weights;
}
