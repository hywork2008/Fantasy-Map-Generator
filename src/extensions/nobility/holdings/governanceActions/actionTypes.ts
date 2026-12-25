/** What the governance actions take and return. */

import type { ForestAccessPolicy, GovernanceActionId, HoldingProject, JusticePolicy } from "../governanceTypes";
import type { NobleHolding } from "../types";

export type GovernanceActionCategory =
  | "disaster_public"
  | "reclamation"
  | "economic_privilege"
  | "tax_labor_forest"
  | "security_justice";

export type GovernanceLaborMode = "paid" | "corvee";

export interface GovernanceActionOptions {
  laborMode?: GovernanceLaborMode;
  targetCellId?: number;
  targetBurgId?: number;
  requestCoHolderContribution?: boolean;
  /** For granary_relief: "stockpile" buys grain into reserve; "release" distributes during crisis. */
  granaryMode?: "stockpile" | "release";
  /** For grant_market_charter: true grants a broader autonomy charter. */
  autonomyCharter?: boolean;
  /** For set_banality_mill: 0.042 | 0.0625 | 0.083 (null resets to world default). */
  millMultureOverride?: number | null;
  /** For set_rent_and_remission: delta in [-0.08, 0.12] or 1-year famine remission. */
  customaryRentDelta?: number;
  remission?: boolean;
  /** For set_corvee_commutation: 0..4. */
  burdenCorvee?: 0 | 1 | 2 | 3 | 4;
  /** For set_forest_policy. */
  forestAccessPolicy?: ForestAccessPolicy;
  /** For set_manorial_justice. */
  justicePolicy?: JusticePolicy;
}

export interface GovernanceActionPreview {
  actionId: GovernanceActionId;
  category: GovernanceActionCategory;
  canExecute: boolean;
  reason?: string;
  supportsLaborMode: boolean;
  laborMode: GovernanceLaborMode;
  durationMonths: number;
  estimatedCost: number;
  lordBalance: number;
  targetCellId?: number;
  targetBurgId?: number;
  coHolderCount: number;
  opinionDelta: number;
  trustDelta: number;
  unrestDelta: number;
  cooldownMonths: number;
}

export interface GovernanceActionResult {
  ok: boolean;
  actionId: GovernanceActionId;
  holdingId: number;
  message: string;
  spent: number;
  coHolderContributed: number;
  projectStarted?: HoldingProject;
}

export interface CoHolderShare {
  holding: NobleHolding;
  basisPoints: number;
}
