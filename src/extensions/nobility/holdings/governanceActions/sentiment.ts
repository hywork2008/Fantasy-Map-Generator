/** How the tenants take an action. */

import { rn } from "@/extensions/hostUtils";
import { getWorldContext } from "@/extensions/nobility/nobilityContext";
import { getHolderGovernanceModifiers } from "../governance";
import type { GovernanceActionId, NobleHoldingGovernanceState } from "../governanceTypes";
import type { NobleHolding } from "../types";
import type { GovernanceActionOptions, GovernanceLaborMode } from "./actionTypes";
import { getHolderCharacter } from "./holdingSurroundings";
import { clamp, round3 } from "./numbers";

export function getSentimentDeltas(
  actionId: GovernanceActionId,
  holding: NobleHolding,
  laborMode: GovernanceLaborMode,
  options: GovernanceActionOptions,
  targetCellId?: number
): { opinionDelta: number; trustDelta: number; unrestDelta: number } {
  const holder = getHolderCharacter(holding);
  const { opinionGainMultiplier } = getHolderGovernanceModifiers(holder);
  const scaleGain = (delta: number) => (delta > 0 ? rn(delta * opinionGainMultiplier, 2) : delta);

  switch (actionId) {
    case "build_levee": {
      if (laborMode === "corvee") {
        const hasFloodRisk = targetCellId !== undefined && (getWorldContext().pack.cells.fl?.[targetCellId] ?? 0) > 0;
        return {
          opinionDelta: hasFloodRisk ? -2 : -4,
          trustDelta: 2,
          unrestDelta: hasFloodRisk ? 1.5 : 3
        };
      }
      return { opinionDelta: scaleGain(10), trustDelta: 6, unrestDelta: -4 };
    }
    case "build_irrigation":
      return laborMode === "corvee"
        ? { opinionDelta: -5, trustDelta: 1, unrestDelta: 4 }
        : { opinionDelta: scaleGain(8), trustDelta: 5, unrestDelta: -3 };
    case "dig_drainage":
      return laborMode === "corvee"
        ? { opinionDelta: -4, trustDelta: 1, unrestDelta: 3 }
        : { opinionDelta: scaleGain(7), trustDelta: 4, unrestDelta: -2 };
    case "granary_relief":
      return options.granaryMode === "release"
        ? { opinionDelta: scaleGain(22), trustDelta: 14, unrestDelta: -15 }
        : { opinionDelta: 0, trustDelta: 2, unrestDelta: 0 };
    case "urban_sanitation_roads":
      return laborMode === "corvee"
        ? { opinionDelta: -5, trustDelta: 0, unrestDelta: 4 }
        : { opinionDelta: scaleGain(9), trustDelta: 5, unrestDelta: -4 };
    case "chartered_assart":
      return { opinionDelta: scaleGain(15), trustDelta: 10, unrestDelta: -8 };
    case "forced_reclamation":
      return { opinionDelta: -14, trustDelta: -8, unrestDelta: 12 };
    case "agtech_patronage":
      return { opinionDelta: scaleGain(8), trustDelta: 5, unrestDelta: -3 };
    case "grant_market_charter":
      return options.autonomyCharter
        ? { opinionDelta: scaleGain(20), trustDelta: 12, unrestDelta: -12 }
        : { opinionDelta: scaleGain(10), trustDelta: 6, unrestDelta: -5 };
    case "set_banality_mill":
      return { opinionDelta: 0, trustDelta: 0, unrestDelta: 0 };
    case "levy_extra_tallage":
      return holding.frontier
        ? { opinionDelta: -8, trustDelta: -3, unrestDelta: 6 }
        : { opinionDelta: -18, trustDelta: -12, unrestDelta: 15 };
    case "set_rent_and_remission":
      return options.remission
        ? { opinionDelta: scaleGain(18), trustDelta: 10, unrestDelta: -14 }
        : { opinionDelta: 0, trustDelta: 0, unrestDelta: 0 };
    case "set_corvee_commutation":
    case "set_forest_policy":
    case "set_manorial_justice":
      return { opinionDelta: 0, trustDelta: 0, unrestDelta: 0 };
    case "patrol_and_fortify":
      return { opinionDelta: scaleGain(10), trustDelta: 8, unrestDelta: -6 };
  }
}

export function applySentimentDelta(
  gov: NobleHoldingGovernanceState,
  opinionDelta: number,
  trustDelta: number,
  unrestDelta: number
): NobleHoldingGovernanceState {
  return {
    ...gov,
    opinion: round3(clamp(gov.opinion + opinionDelta, -100, 100)),
    customaryTrust: round3(clamp(gov.customaryTrust + trustDelta, 0, 100)),
    unrest: round3(clamp(gov.unrest + unrestDelta, 0, 100))
  };
}
