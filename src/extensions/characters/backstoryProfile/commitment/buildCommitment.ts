/** The primary and secondary commitment of a person. */

import type {
  Character,
  CharacterCommitment,
  CharacterRoleClass,
  CommitmentFocus,
  CommitmentKind,
  ConflictPolicy,
  SocialStratum
} from "@/extensions/characters/characterTypes";
import { P, rand } from "@/extensions/hostUtils";
import { pickWeighted } from "../pickWeighted";
import {
  applyPersonalityToCommitmentWeights,
  applyStratumToCommitmentWeights,
  commitmentWeights
} from "./commitmentWeights";

function pickConflictPolicy(character: Character): ConflictPolicy {
  const p = character.personality;
  if (p.rationality <= 25 && p.zeal >= 70) return "burn_both";
  if (p.rationality >= 80) return "negotiate";
  if (p.boldness <= 30) return "whichever_hurts_less";
  return "primary_wins";
}

export function buildCommitment(
  character: Character,
  roleClass: CharacterRoleClass,
  formName?: string,
  stratum?: SocialStratum
): CharacterCommitment {
  let weights = commitmentWeights(roleClass, formName, character);
  weights = applyStratumToCommitmentWeights(weights, stratum, roleClass);
  weights = applyPersonalityToCommitmentWeights(weights, character, roleClass, stratum);
  const primaryKind = pickWeighted(weights);
  const secondaryWeights = { ...weights };
  delete secondaryWeights[primaryKind];
  // High vengefulness: force rivalry as secondary candidate when not primary (spec §4.6).
  let secondaryKind: CommitmentKind | undefined;
  if (
    character.personality.vengefulness >= 85 &&
    primaryKind !== "rivalry" &&
    (secondaryWeights.rivalry ?? 0) > 0 &&
    P(0.7)
  ) {
    secondaryKind = "rivalry";
  } else {
    secondaryKind = Object.keys(secondaryWeights).length > 0 ? pickWeighted(secondaryWeights) : undefined;
  }

  const primary: CommitmentFocus = {
    kind: primaryKind,
    weight: 100,
    label: primaryKind === "state" ? `State ${character.state}` : undefined
  };
  // state → stateId; liege is a person and must not reuse stateId as a fake suzerain.
  if (primaryKind === "state") {
    primary.targetId = character.state;
  }

  let secondary: CommitmentFocus | undefined;
  if (secondaryKind && (secondaryKind === "rivalry" || P(0.75))) {
    secondary = { kind: secondaryKind, weight: rand(30, 70) };
    if (secondaryKind === "state") secondary.targetId = character.state;
  }

  return {
    primary,
    secondary,
    intensity: character.personality.zeal,
    conflictPolicy: pickConflictPolicy(character)
  };
}
