/** The origin of a person: birth stratum, estate, birthplace, home and upbringing. */

import type {
  Character,
  CharacterOrigin,
  CharacterRoleClass,
  EstateStatus,
  RaisedIn,
  SocialStratum
} from "@/extensions/characters/characterTypes";
import { getFormPack } from "@/extensions/characters/cultureFormPacks";
import { P } from "@/extensions/hostUtils";
import { pickWeighted } from "../pickWeighted";
import { stratumWeights } from "./birthStratum";
import { raisedInFor } from "./upbringing";

export interface ApplyBackstoryOptions {
  socialStratum?: SocialStratum;
  raisedIn?: RaisedIn;
  migration?: CharacterOrigin["migration"];
  familyOccupation?: CharacterOrigin["familyOccupation"];
  roleClass?: CharacterRoleClass;
  isReligiousRole?: boolean;
  formName?: string;
  /** State capital burg id (for birth/home defaults). */
  capitalBurgId?: number;
  birthBurgId?: number;
  homeBurgId?: number;
  religionId?: number;
  /** When true, skip re-roll if backstory already present. */
  onlyIfMissing?: boolean;
}

function estateForRole(roleClass: CharacterRoleClass, stratum: SocialStratum): EstateStatus {
  switch (roleClass) {
    case "ruler":
      // Usurpers / elected heads are still reigning; blood claim is socialStratum's job.
      return "reigning_dynasty";
    case "province_lord":
      return "landed_noble";
    case "commander":
      return "officer";
    case "central_officer":
      return stratum === "royal" || stratum === "high_noble" || stratum === "minor_noble" ? "court_noble" : "official";
    case "religious":
      return "cleric";
    case "merchant":
      return "burgher";
    default:
      // Birth can leave ordinary people unfree even without a high office.
      if (stratum === "slave_born") return "slave";
      if (stratum === "freedman") return "freeman";
      return "freeman";
  }
}

export function buildOrigin(
  character: Character,
  options: ApplyBackstoryOptions,
  roleClass: CharacterRoleClass
): CharacterOrigin {
  const capital = options.capitalBurgId;
  const location = character.location;
  const stratum = options.socialStratum ?? pickWeighted(stratumWeights(roleClass, options.formName, character));
  const estateStatus = estateForRole(roleClass, stratum);
  const hasCapital = capital !== undefined && capital > 0;
  const packId = getFormPack(options.formName).id;

  let birthBurgId = options.birthBurgId;
  let homeBurgId = options.homeBurgId;

  if (roleClass === "ruler" && hasCapital) {
    // Dynastic capitals: high continuity; republics / hordes less "always capital birth".
    const capitalBirthP = packId === "republic" ? 0.45 : packId === "horde" ? 0.35 : 0.8;
    birthBurgId ??= P(capitalBirthP) ? capital : (location ?? capital);
    homeBurgId ??= capital;
  } else if (roleClass === "central_officer" && hasCapital) {
    birthBurgId ??= P(0.4) ? capital : (location ?? capital);
    homeBurgId ??= P(0.6) ? capital : (location ?? capital);
  } else if (roleClass === "province_lord") {
    homeBurgId ??= location;
    birthBurgId ??= location ?? capital;
  } else if (roleClass === "merchant") {
    birthBurgId ??= location ?? capital;
    homeBurgId ??= location ?? capital;
  } else {
    birthBurgId ??= location ?? capital;
    homeBurgId ??= location ?? capital;
  }

  const raisedIn = options.raisedIn ?? raisedInFor(roleClass, stratum, hasCapital, options.formName);
  const birthStateId = character.birthStateId ?? character.state;

  // Rulers of non-royal strata (doges, elective heads) are office-holders, not dynastic claimants by default.
  const isDynasticClaimant =
    stratum === "royal" ||
    (roleClass === "ruler" && (stratum === "high_noble" || packId === "monarchy" || packId === "horde"));

  return {
    socialStratum: stratum,
    migration:
      options.migration ??
      character.backstory?.origin.migration ??
      (birthStateId > 0 && character.state > 0 && birthStateId !== character.state ? "immigrant" : undefined),
    familyOccupation: options.familyOccupation ?? character.backstory?.origin.familyOccupation,
    estateStatus,
    birthBurgId: birthBurgId && birthBurgId > 0 ? birthBurgId : undefined,
    birthStateId,
    homeBurgId: homeBurgId && homeBurgId > 0 ? homeBurgId : undefined,
    raisedIn,
    isDynasticClaimant,
    religionId: options.religionId
  };
}
