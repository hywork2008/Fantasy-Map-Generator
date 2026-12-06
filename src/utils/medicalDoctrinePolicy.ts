/**
 * Erroneous medical knowledge: practice shares, abandonment and their effect on care
 * (docs/plan/technology-tree-and-erroneous-knowledge.md §5.3, §6). Pure functions and constants
 * only, so the host (technologyProgress.ts) and Characters (characterHealth.ts) share one source.
 */

/** Practice shares (0..1) a State writes for its people's doctors; a missing field is 0. */
export interface MedicalDoctrineShares {
  bloodletting?: number;
  /** Practice share of mercurial therapy × how easily mercury (or cinnabar) is had. */
  mercurialTherapy?: number;
  miasma?: number;
  /** Adoption share of arsenical chemotherapy (Salvarsan) — sound, so no abandonment. */
  arsphenamine?: number;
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

// ---------------------------------------------------------------------------------------------
// Great pox (syphilis) and its treatments (technology-tree-and-erroneous-knowledge.md §6.3)
// ---------------------------------------------------------------------------------------------

/** Pressure a great city keeps even when people hardly travel (§11.1: present in every era). */
export const VENEREAL_CITY_FLOOR = 0.25;
/** Sailors and travellers: a port town's pressure is raised by this factor. */
export const VENEREAL_PORT_FACTOR = 1.3;
/** Town size (people) below which the pressure is nil, and at which it is full (log scale). */
export const VENEREAL_CITY_PEOPLE = { none: 3000, full: 100000 } as const;
/** Extra mixing while at war: armies and their camp followers carried the pox. */
export const VENEREAL_WAR_MOBILITY = 0.2;
/**
 * How much people mix, by the latest era a State has adopted technology in: era 2 brought the
 * mercenary armies of the 1495 outbreak, era 3 ocean trade, era 5 railways and steamships.
 */
export const CONTACT_MOBILITY_BY_ERA: readonly number[] = [0, 0.15, 0.5, 0.75, 0.85, 1, 1, 1, 1];

/** 0..1 mixing of strangers in a State (State.contactMobility). */
export function contactMobility(latestAdoptedEra: number, atWar: boolean): number {
  const era = Math.max(0, Math.min(CONTACT_MOBILITY_BY_ERA.length - 1, Math.floor(latestAdoptedEra)));
  return share(CONTACT_MOBILITY_BY_ERA[era] + (atWar ? VENEREAL_WAR_MOBILITY : 0));
}

/** 0..1 town-size factor on a log scale. */
export function venerealCityFactor(people: number): number {
  if (!(people > VENEREAL_CITY_PEOPLE.none)) return 0;
  const span = Math.log10(VENEREAL_CITY_PEOPLE.full) - Math.log10(VENEREAL_CITY_PEOPLE.none);
  return share((Math.log10(people) - Math.log10(VENEREAL_CITY_PEOPLE.none)) / span);
}

/** 0..1 great-pox pressure in a town: town size × how much people mix there. */
export function venerealDiseasePressure(input: { people: number; port: boolean; contactMobility: number }): number {
  const mixing = VENEREAL_CITY_FLOOR + (1 - VENEREAL_CITY_FLOOR) * share(input.contactMobility);
  return share(venerealCityFactor(input.people) * mixing * (input.port ? VENEREAL_PORT_FACTOR : 1));
}

/**
 * How easily a State's physicians get mercury for treatment (0..1). Without Economy there is no
 * material model, so supply is not the limit (1). Under Economy it is the share of last year's
 * apothecary need its markets supplied (`supplyCoverage`, Phase 4); before the first settlement
 * (no record), cinnabar fumigation from the market's stock or mercury from its own plants.
 */
export function mercuryAvailability(input: {
  economy: boolean;
  cinnabarAccess: number;
  mercuryPlantInstallations: number;
  supplyCoverage?: number;
}): number {
  if (!input.economy) return 1;
  if (input.supplyCoverage !== undefined) return share(input.supplyCoverage);
  return share(Math.max(input.cinnabarAccess * 2, input.mercuryPlantInstallations > 0 ? 1 : 0));
}

/**
 * Townspeople under mercurial treatment in a year at full great-pox pressure and full practice
 * (§6.3 Phase 4). Scaled by the town's pressure and the State's practice share.
 */
export const MERCURY_PATIENT_SHARE_AT_FULL_PRESSURE = 0.01;
/** Mercury rubbed in or swallowed per patient per year (ointment and pills, about 100 g). */
export const MERCURY_KG_PER_PATIENT_YEAR = 0.1;
/** Cinnabar burned per patient per year in fumigation, where mercury itself is not to be had. */
export const CINNABAR_KG_PER_PATIENT_YEAR = 0.05;

/** Patients a town's apothecaries treat with mercury this year. */
export function mercurialPatients(input: { people: number; pressure: number; practice: number }): number {
  return (
    Math.max(0, input.people) * MERCURY_PATIENT_SHARE_AT_FULL_PRESSURE * share(input.pressure) * share(input.practice)
  );
}

/**
 * Health ceiling an apothecary loses at full mercurial practice in their State: rubbing ointment
 * and tending fumigations poisoned the practitioner slowly (§6.3 Phase 4, decided 2026-12-06).
 */
export const APOTHECARY_MERCURY_HEALTH_DRAG = 25;

/** Health-ceiling drag for an apothecary in a State with this mercurial practice. 0 without it. */
export function apothecaryMercuryHealthDrag(mercurialPractice: number | undefined): number {
  return APOTHECARY_MERCURY_HEALTH_DRAG * share(mercurialPractice);
}

/** Mercury makes the visible signs recede: worsening falls by this share while treated. */
export const MERCURY_ESCALATION_RELIEF = 0.25;
/** Health lost each treated year to mercury poisoning (teeth, salivation, kidneys). */
export const MERCURY_TOXICITY_HEALTH_DRAIN_PER_YEAR = 12;
/** Annual death risk from mercury poisoning once the treatment has run MERCURY_TOXICITY_RAMP_YEARS. */
export const MERCURY_TOXICITY_DEATH_RISK_PER_YEAR = 0.02;
export const MERCURY_TOXICITY_RAMP_YEARS = 5;
/** Salvarsan (1910) cured: full adoption multiplies great-pox recovery by 1 + this. */
export const ARSPHENAMINE_RECOVERY_BOOST = 4;

/** Death risk from mercury poisoning after `yearsTreated` years, before vulnerability scaling. */
export function mercuryToxicityDeathRisk(yearsTreated: number): number {
  return MERCURY_TOXICITY_DEATH_RISK_PER_YEAR * share(Math.max(0, yearsTreated) / MERCURY_TOXICITY_RAMP_YEARS);
}

// ---------------------------------------------------------------------------------------------
// Miasma theory and the town's water (technology-tree-and-erroneous-knowledge.md §6.4)
// ---------------------------------------------------------------------------------------------

/** Full miasma practice raises the town's municipal-sanitation target by this much. */
export const MIASMA_MUNICIPAL_TARGET_BONUS = 0.05;
/**
 * Full miasma practice raises a town's sewage export into its river by this share: cesspits
 * abolished and flushed into the river to rid the streets of smell (London, 1848–1854).
 */
export const MIASMA_OUTFALL_EXPORT_FACTOR = 0.5;

/** Added to the municipal-sanitation target. 0 without practice. */
export function miasmaMunicipalTargetBonus(miasmaPractice: number | undefined): number {
  return MIASMA_MUNICIPAL_TARGET_BONUS * share(miasmaPractice);
}

/** Multiplier on a town's downstream pollution export. Exactly 1 without practice or outfall. */
export function miasmaOutfallExportMultiplier(
  miasmaPractice: number | undefined,
  hasDownstreamOutfall: boolean
): number {
  if (!hasDownstreamOutfall) return 1;
  return 1 + MIASMA_OUTFALL_EXPORT_FACTOR * share(miasmaPractice);
}
