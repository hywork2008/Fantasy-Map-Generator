import type { CasusBelliCategory } from "@/generators/warCasusBelli";

export type ConflictOrigin = "player" | "marshal_usurpation" | "lord_declared" | "lord_unauthorized";

export type LordWarMode = "formal" | "undeclared_invasion" | "border_raid";

export interface ConflictAuthorization {
  origin: ConflictOrigin;
  startedAt: { year: number; month: number; day: number };
  actorCharacterId?: number;
  actorHoldingId?: number;
  warMode?: LordWarMode;
  /** Remaining notice days before hostilities/occupation begin (0 or undefined = active). */
  noticeRemainingDays?: number;
  institutionalViolation?: boolean;
}

export type DomainFeudMode = "formal_feud" | "undeclared_raid";

export type CrownInterventionStage = "none" | "warned" | "fined" | "outlawed" | "suppressed";

export interface DomainFeud {
  id: string;
  stateId: number;
  attackerHoldingId: number;
  defenderHoldingId: number;
  mode: DomainFeudMode;
  legalStatus: "legal" | "violation";
  casusBelli: CasusBelliCategory | "border_dispute";
  /** Remaining notice days before combat/raiding starts. */
  noticeRemainingDays: number;
  startedAt: { year: number; month: number; day: number };
  /** -100..+100 (positive favors attacker). */
  warScore: number;
  /** Total plunder transferred (money-conserving record). */
  plunderTotal: number;
  crownInterventionStage: CrownInterventionStage;
  resolvedYear?: number;
}
