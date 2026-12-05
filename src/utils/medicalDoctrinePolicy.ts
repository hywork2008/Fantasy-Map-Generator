/**
 * Erroneous medical knowledge: practice shares, abandonment and their effect on care
 * (docs/plan/technology-tree-and-erroneous-knowledge.md §5.3, §6). Pure functions and constants
 * only, so the host (technologyProgress.ts) and Characters (characterHealth.ts) share one source.
 */

/** Practice shares (0..1) a State writes for its people's doctors; a missing field is 0. */
export interface MedicalDoctrineShares {
  bloodletting?: number;
  mercurialTherapy?: number;
  miasma?: number;
}

export type MedicalDoctrineSeverity = "mild" | "moderate" | "severe" | "critical";

/** Recovery lost to full bloodletting practice at moderate severity. */
export const BLOODLETTING_RECOVERY_PENALTY = 0.15;
/** Extra worsening from full bloodletting practice at moderate severity. */
export const BLOODLETTING_ESCALATION_PENALTY = 0.1;
/**
 * Blood loss weakened the gravely ill most (§11.3, decided 2026-12-06): the penalties scale with
 * severity. Critical has no escalation left, so its weight only bites on recovery.
 */
export const BLOODLETTING_SEVERITY_WEIGHT: Readonly<Record<MedicalDoctrineSeverity, number>> = {
  mild: 0.5,
  moderate: 1,
  severe: 1.5,
  critical: 2
};

export interface MedicalCareScales {
  recoveryScale: number;
  /** New infections. Bloodletting is a treatment of the sick, so it never touches this. */
  infectionScale: number;
  /** Worsening of an existing affliction; equals infectionScale before any doctrine applies. */
  escalationScale: number;
}

/** Care scales from the local medical-care score (0..100), before any doctrine. */
export function baseMedicalCareScales(medicalCare: number): MedicalCareScales {
  const care = medicalCare / 100;
  const infectionScale = 1.25 - 0.5 * care;
  return { recoveryScale: 0.7 + 0.6 * care, infectionScale, escalationScale: infectionScale };
}

const share = (value: number | undefined) => Math.max(0, Math.min(1, value ?? 0));

/** Applies the doctrines a sick person is treated with. All shares 0 returns `base` unchanged. */
export function applyMedicalDoctrine(
  base: MedicalCareScales,
  doctrine: MedicalDoctrineShares | undefined,
  severity: MedicalDoctrineSeverity
): MedicalCareScales {
  const bloodletting = share(doctrine?.bloodletting) * BLOODLETTING_SEVERITY_WEIGHT[severity];
  if (bloodletting === 0) return base;
  return {
    recoveryScale: base.recoveryScale * Math.max(0, 1 - BLOODLETTING_RECOVERY_PENALTY * bloodletting),
    infectionScale: base.infectionScale,
    escalationScale: base.escalationScale * (1 + BLOODLETTING_ESCALATION_PENALTY * bloodletting)
  };
}

/** Share of practitioners still following a practice: adoption share minus those who gave it up. */
export function practiceShare(adoptionShare: number, abandonment: number | undefined): number {
  return share(adoptionShare) * (1 - share(abandonment));
}

/**
 * How strongly a State holds on to a superseded practice (0..1). Peoples who care little for
 * learning keep old ways; so do States with a thick academic medicine, whose trained physicians
 * defended the old therapies longest (§5.3, §11.2 decided 2026-12-06: half each).
 */
export function abandonmentInertia(cultureKnowledgeValue: number, academicMedicine: number): number {
  return 0.5 * (1 - share(cultureKnowledgeValue)) + 0.5 * share(academicMedicine);
}

/** Next year's abandonment once the practice is superseded. Never decreases. */
export function nextAbandonment(
  abandonment: number | undefined,
  annualRate: number,
  developmentSpeed: number,
  inertia: number
): number {
  const current = share(abandonment);
  return Math.min(1, current + Math.max(0, annualRate) * Math.max(0, developmentSpeed) * (1 - share(inertia)));
}
