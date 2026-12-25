/** Where a person was raised. */

import type { CharacterRoleClass, RaisedIn, SocialStratum } from "@/extensions/characters/characterTypes";
import { applyFormRaisedInMultiplier } from "@/extensions/characters/cultureFormPacks";
import { pickWeighted } from "../pickWeighted";

export function raisedInFor(
  roleClass: CharacterRoleClass,
  stratum: SocialStratum,
  hasCapital: boolean,
  formName?: string
): RaisedIn {
  let weights: Partial<Record<RaisedIn, number>>;

  if (roleClass === "religious" || stratum === "clergy_orphan") {
    weights = {
      monastery: 55,
      capital_city: hasCapital ? 25 : 0,
      provincial_seat: 20
    };
  } else if (roleClass === "merchant") {
    weights = {
      merchant_quarter: 55,
      capital_city: hasCapital ? 25 : 10,
      provincial_seat: 20
    };
  } else if (roleClass === "commander") {
    // High-born marshals more often raised at court; low-born at camp/frontier.
    if (stratum === "high_noble" || stratum === "royal") {
      weights = {
        capital_court: 30,
        provincial_seat: 25,
        military_camp: 25,
        frontier_burg: 20
      };
    } else {
      weights = {
        military_camp: 35,
        frontier_burg: 30,
        provincial_seat: 20,
        capital_city: 15
      };
    }
  } else if (roleClass === "ruler") {
    weights = hasCapital
      ? { capital_court: 70, provincial_seat: 15, military_camp: 10, capital_city: 5 }
      : { provincial_seat: 50, military_camp: 30, rural_manor: 20 };
  } else if (roleClass === "central_officer") {
    weights = {
      capital_court: 40,
      capital_city: 30,
      provincial_seat: 18,
      foreign_court: 7,
      monastery: 5
    };
  } else if (roleClass === "province_lord") {
    weights = {
      provincial_seat: 45,
      rural_manor: 28,
      frontier_burg: 15,
      capital_court: 12
    };
  } else if (stratum === "slave_born" || stratum === "freedman") {
    weights = {
      street: 25,
      military_camp: 20,
      rural_manor: 20,
      provincial_seat: 15,
      merchant_quarter: 10,
      frontier_burg: 10
    };
  } else {
    weights = {
      capital_city: 15,
      provincial_seat: 25,
      rural_manor: 25,
      merchant_quarter: 15,
      street: 10,
      frontier_burg: 10
    };
  }

  applyFormRaisedInMultiplier(weights, formName);
  return pickWeighted(weights);
}
