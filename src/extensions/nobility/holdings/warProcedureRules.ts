/**
 * Regime-dependent war declaration procedures, domestic feud legality, notice periods,
 * and institutional violation severity across all 11 FeudalRegimes and non-feudal polities.
 *
 * Design: docs/plan/nobility-roster-ui-and-domain-governance.md §6.1, §6.2, §6.3.
 */

import type { State } from "@/extensions/hostTypes";
import { regimeFor } from "./regime";
import type { FeudalRegime, NobleHolding } from "./types";

export type ForeignWarPermission = "autonomous" | "requires_liege_approval" | "council_vote" | "forbidden_by_law";

export type DomesticFeudPermission = "legal_with_notice" | "frontier_only" | "forbidden_by_law";

export type ViolationSeverity = "low" | "medium" | "high" | "severe";

export interface WarProcedureRule {
  regime: FeudalRegime | null;
  formalForeignPermission: ForeignWarPermission;
  formalDomesticPermission: DomesticFeudPermission;
  /** Notice days required between formal declaration and hostilities. */
  noticeDays: number;
  /** Whether small-to-medium cross-border raids (cabalgada / creach) are customarily tolerated. */
  raidTolerated: boolean;
  /** Sanction severity when the lord breaks institutional rules. */
  violationSeverity: ViolationSeverity;
}

export type LordWarActionKind =
  | "declare_foreign_war"
  | "launch_border_raid"
  | "launch_undeclared_invasion"
  | "declare_domestic_feud"
  | "launch_domestic_raid";

export interface WarActionLegality {
  actionKind: LordWarActionKind;
  institutionalViolation: boolean;
  noticeDays: number;
  violationSeverity: ViolationSeverity;
  requiresLiegeApproval: boolean;
  requiresCouncilVote: boolean;
  /** True when attacking an outlawed domestic rebel waives normal domestic feud bans (§6.4 #3). */
  outlawWaiverApplied: boolean;
}

const NOMAD_FORM_NAMES = new Set(["Khanate", "Khaganate", "Horde", "Ulus", "Beylik"]);
const LATE_OR_POST_MEDIEVAL = new Set(["lateMedieval", "earlyModern", "industrial", "modern", "future"]);

function isFrontierOffice(holding: Pick<NobleHolding, "office" | "dignity" | "holderKind"> | undefined): boolean {
  if (!holding) return false;
  return (
    holding.office === "borderCommand" ||
    holding.office === "ban" ||
    holding.office === "adelantado" ||
    holding.office === "orderMaster" ||
    holding.holderKind === "order"
  );
}

/**
 * Pure rule lookup for war declaration and domestic feud procedures (§6.3).
 */
export function getWarProcedureRule(
  state: Pick<State, "form" | "formName" | "culture">,
  holding?: Pick<NobleHolding, "dignity" | "office" | "holderKind">,
  historicalPeriod?: string,
  cultureBase?: number
): WarProcedureRule {
  const period = historicalPeriod ?? "highMedieval";
  const isLateOrAfter = LATE_OR_POST_MEDIEVAL.has(period);
  const regime =
    cultureBase !== undefined ? regimeFor({ cultureBase, form: state.form, formName: state.formName, period }) : null;

  if (regime) {
    return ruleForFeudalRegime(regime, holding, period, isLateOrAfter);
  }

  return ruleForNonFeudalPolity(state, period);
}

function ruleForFeudalRegime(
  regime: FeudalRegime,
  holding: Pick<NobleHolding, "dignity" | "office" | "holderKind"> | undefined,
  period: string,
  isLateOrAfter: boolean
): WarProcedureRule {
  const isDuke = holding?.dignity === "duke";
  const isBorder = holding?.office === "borderCommand";
  const isBan = holding?.office === "ban";
  const isOrderOrFrontier = isFrontierOffice(holding);

  switch (regime) {
    case "germanImmediate":
      if (isBorder) {
        return {
          regime,
          formalForeignPermission: "autonomous",
          formalDomesticPermission: isLateOrAfter ? "forbidden_by_law" : "legal_with_notice",
          noticeDays: 3,
          raidTolerated: true,
          violationSeverity: isLateOrAfter ? "high" : "low"
        };
      }
      return {
        regime,
        formalForeignPermission: isDuke ? "autonomous" : "requires_liege_approval",
        formalDomesticPermission: isLateOrAfter ? "forbidden_by_law" : "legal_with_notice",
        noticeDays: 3,
        raidTolerated: false,
        violationSeverity: isLateOrAfter ? "high" : "medium"
      };

    case "frenchTerritorial":
      return {
        regime,
        formalForeignPermission: isDuke ? "autonomous" : "requires_liege_approval",
        formalDomesticPermission: isLateOrAfter ? "forbidden_by_law" : "legal_with_notice",
        noticeDays: 40,
        raidTolerated: false,
        violationSeverity: isLateOrAfter ? "high" : "medium"
      };

    case "englishHonour":
      if (isBorder) {
        return {
          regime,
          formalForeignPermission: "autonomous",
          formalDomesticPermission: "frontier_only",
          noticeDays: 3,
          raidTolerated: true,
          violationSeverity: "low"
        };
      }
      return {
        regime,
        formalForeignPermission: "forbidden_by_law",
        formalDomesticPermission: "forbidden_by_law",
        noticeDays: 7,
        raidTolerated: false,
        violationSeverity: "severe"
      };

    case "italianFeudal":
      return {
        regime,
        formalForeignPermission: "forbidden_by_law",
        formalDomesticPermission: "forbidden_by_law",
        noticeDays: 7,
        raidTolerated: false,
        violationSeverity: "severe"
      };

    case "italianCommunal":
    case "urbanCommunal":
      return {
        regime,
        formalForeignPermission: "council_vote",
        formalDomesticPermission: "legal_with_notice",
        noticeDays: 3,
        raidTolerated: false,
        violationSeverity: "medium"
      };

    case "iberianConcejo":
      if (isOrderOrFrontier) {
        return {
          regime,
          formalForeignPermission: "autonomous",
          formalDomesticPermission: "frontier_only",
          noticeDays: 3,
          raidTolerated: true,
          violationSeverity: "low"
        };
      }
      return {
        regime,
        formalForeignPermission: "requires_liege_approval",
        formalDomesticPermission: isLateOrAfter ? "forbidden_by_law" : "legal_with_notice",
        noticeDays: 9,
        raidTolerated: false,
        violationSeverity: "medium"
      };

    case "nordicOfficer":
      return {
        regime,
        formalForeignPermission: "forbidden_by_law",
        formalDomesticPermission: "forbidden_by_law",
        noticeDays: 7,
        raidTolerated: false,
        violationSeverity: period === "earlyMedieval" ? "low" : "high"
      };

    case "hungarianCounty":
      return {
        regime,
        formalForeignPermission: isBan ? "autonomous" : "requires_liege_approval",
        formalDomesticPermission: isBan ? "frontier_only" : "forbidden_by_law",
        noticeDays: 7,
        raidTolerated: isBan,
        violationSeverity: "medium"
      };

    case "gaelicProvincial":
      return {
        regime,
        formalForeignPermission: "autonomous",
        formalDomesticPermission: "legal_with_notice",
        noticeDays: 1,
        raidTolerated: true,
        violationSeverity: "low"
      };

    case "episcopal":
      return {
        regime,
        formalForeignPermission: "requires_liege_approval",
        formalDomesticPermission: "legal_with_notice",
        noticeDays: 3,
        raidTolerated: false,
        violationSeverity: "high"
      };
  }
}

function ruleForNonFeudalPolity(state: Pick<State, "form" | "formName">, _period: string): WarProcedureRule {
  if (state.form === "Anarchy") {
    return {
      regime: null,
      formalForeignPermission: "autonomous",
      formalDomesticPermission: "legal_with_notice",
      noticeDays: 0,
      raidTolerated: true,
      violationSeverity: "low"
    };
  }
  if (state.formName && NOMAD_FORM_NAMES.has(state.formName)) {
    return {
      regime: null,
      formalForeignPermission: "requires_liege_approval",
      formalDomesticPermission: "legal_with_notice",
      noticeDays: 1,
      raidTolerated: true,
      violationSeverity: "low"
    };
  }
  if (state.form === "Republic" || state.form === "Union") {
    return {
      regime: null,
      formalForeignPermission: "council_vote",
      formalDomesticPermission: "forbidden_by_law",
      noticeDays: 7,
      raidTolerated: false,
      violationSeverity: "high"
    };
  }
  if (state.form === "Theocracy") {
    return {
      regime: null,
      formalForeignPermission: "requires_liege_approval",
      formalDomesticPermission: "forbidden_by_law",
      noticeDays: 7,
      raidTolerated: false,
      violationSeverity: "high"
    };
  }
  // Shogunate, Tsardom, Caliphate, Emirate, Despotate, Satrapy, and centralized Monarchy.
  return {
    regime: null,
    formalForeignPermission: "forbidden_by_law",
    formalDomesticPermission: "forbidden_by_law",
    noticeDays: 7,
    raidTolerated: false,
    violationSeverity: "severe"
  };
}

/**
 * Evaluates institutional legality and notice period for a specific lord war action (§6.2).
 * Note: Breaking the law is always allowed as an action with institutionalViolation = true.
 */
export function evaluateWarActionLegality(
  rule: WarProcedureRule,
  actionKind: LordWarActionKind,
  options: { targetIsOutlawed?: boolean; liegeApproved?: boolean; councilApproved?: boolean } = {}
): WarActionLegality {
  const requiresLiegeApproval =
    actionKind === "declare_foreign_war" && rule.formalForeignPermission === "requires_liege_approval";
  const requiresCouncilVote = actionKind === "declare_foreign_war" && rule.formalForeignPermission === "council_vote";

  switch (actionKind) {
    case "declare_foreign_war": {
      const violation =
        rule.formalForeignPermission === "forbidden_by_law" ||
        (requiresLiegeApproval && options.liegeApproved === false) ||
        (requiresCouncilVote && options.councilApproved === false);
      return {
        actionKind,
        institutionalViolation: violation,
        noticeDays: rule.noticeDays,
        violationSeverity: rule.violationSeverity,
        requiresLiegeApproval,
        requiresCouncilVote,
        outlawWaiverApplied: false
      };
    }
    case "launch_border_raid": {
      return {
        actionKind,
        institutionalViolation: !rule.raidTolerated,
        noticeDays: 0,
        violationSeverity: rule.raidTolerated ? "low" : rule.violationSeverity,
        requiresLiegeApproval: false,
        requiresCouncilVote: false,
        outlawWaiverApplied: false
      };
    }
    case "launch_undeclared_invasion": {
      const isAnarchy = rule.noticeDays === 0 && rule.formalForeignPermission === "autonomous" && rule.raidTolerated;
      return {
        actionKind,
        institutionalViolation: !isAnarchy,
        noticeDays: 0,
        violationSeverity: isAnarchy ? "low" : rule.violationSeverity,
        requiresLiegeApproval: false,
        requiresCouncilVote: false,
        outlawWaiverApplied: false
      };
    }
    case "declare_domestic_feud": {
      if (options.targetIsOutlawed) {
        return {
          actionKind,
          institutionalViolation: false,
          noticeDays: 0,
          violationSeverity: "low",
          requiresLiegeApproval: false,
          requiresCouncilVote: false,
          outlawWaiverApplied: true
        };
      }
      const legal =
        rule.formalDomesticPermission === "legal_with_notice" || rule.formalDomesticPermission === "frontier_only";
      return {
        actionKind,
        institutionalViolation: !legal,
        noticeDays: rule.noticeDays,
        violationSeverity: rule.violationSeverity,
        requiresLiegeApproval: false,
        requiresCouncilVote: false,
        outlawWaiverApplied: false
      };
    }
    case "launch_domestic_raid": {
      if (options.targetIsOutlawed) {
        return {
          actionKind,
          institutionalViolation: false,
          noticeDays: 0,
          violationSeverity: "low",
          requiresLiegeApproval: false,
          requiresCouncilVote: false,
          outlawWaiverApplied: true
        };
      }
      const isAnarchy =
        rule.noticeDays === 0 && rule.formalDomesticPermission === "legal_with_notice" && rule.raidTolerated;
      return {
        actionKind,
        institutionalViolation: !isAnarchy,
        noticeDays: 0,
        violationSeverity: isAnarchy ? "low" : rule.violationSeverity,
        requiresLiegeApproval: false,
        requiresCouncilVote: false,
        outlawWaiverApplied: false
      };
    }
  }
}
