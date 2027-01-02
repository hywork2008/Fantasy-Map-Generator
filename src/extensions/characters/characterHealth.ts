/**
 * Character health & disease — Phase 1.
 * Design: docs/plan/characters/character-health-and-disease.md
 *
 * Ties personal health to local public sanitation (`Burg.sanitation`, seeded by the host
 * at 50 even without Economy; Economy's UrbanWaterSystem makes it move per-burg when
 * enabled). Runs once per tick, before advanceCharacterAging() so a fresh affliction/health
 * state feeds that same tick's mortality roll via diseaseDeathRiskFor().
 *
 * Deliberately holds no title-table knowledge (same split as advanceAge.ts) — this module
 * only mutates `health`/`affliction`/`timesIllness`; death itself (title cleanup, deathYear,
 * reason) stays centralized in advanceCharacterAging().
 */

import { minmax, normalize, P } from "@/extensions/hostUtils";
import { pow } from "@/simulation/deterministicMath";
import { type HistoricalPeriod, historicalPeriodIndex } from "@/types/historicalPeriod";
import {
  ARSPHENAMINE_RECOVERY_BOOST,
  apothecaryMercuryHealthDrag,
  applyMedicalDoctrine,
  baseMedicalCareScales,
  MERCURY_ESCALATION_RELIEF,
  MERCURY_TOXICITY_HEALTH_DRAIN_PER_YEAR,
  type MedicalCareScales,
  type MedicalDoctrineShares,
  mercuryToxicityDeathRisk,
  venerealDiseasePressure
} from "@/utils/medicalDoctrinePolicy";
import { getWorldMoneyScale } from "@/utils/moneyScale";
import { resolveCharacterRaceId } from "./appearance";
import {
  getSimulationCharacters as getCharacters,
  getCurrentYear,
  getWorldContext,
  hasCharactersContext
} from "./charactersContext";
import type { AfflictionKind, AfflictionSeverity, Character } from "./characterTypes";
import { resolveRaceAgeProfile, scaleHumanAgeToRace } from "./raceAge";

/** Full health value new characters are seeded with (see personFactory.ts). */
export const HEALTH_FULL = 100;
/** Neutral sanitation score used when no burg/state value is resolvable (matches the host's own seed default). */
export const SANITATION_DEFAULT = 50;
/** Neutral medical-care civic score (matches the host Burg.medicalCare seed). */
export const MEDICAL_CARE_DEFAULT = 50;
/** Neutral water-security score, used while no water system has written one. */
export const WATER_SECURITY_DEFAULT = 50;
/** Local sanitation at/above this carries no elevated disease risk. */
export const SANITATION_SAFE_THRESHOLD = 60;
/** Local water security at/above this carries no elevated waterborne-disease risk. */
export const WATER_SECURITY_SAFE_THRESHOLD = 55;
/** Max permanent drag on the unafflicted health target from chronic exposure to squalor. */
export const CHRONIC_HEALTH_DRAG_MAX = 20;
/** Annual base infection probability scale at maximum sanitation pressure and average vulnerability. */
export const BASE_ANNUAL_INFECTION_RATE = 0.12;
/** Risk multiplier for children (below race maturity) and elders (race-scaled 50 human years+). */
export const VULNERABLE_AGE_MULTIPLIER = 1.6;
/**
 * Long-lived races (elves, dwarves, …) resist human-scale disease. Aligns with
 * advanceAge.LONG_LIVED_LIFESPAN_MIN — duplicated here (not imported) to avoid a
 * characterHealth.ts <-> advanceAge.ts import cycle; same pattern as data/personNameSpheres.ts's
 * MYTHIC_NAME_LIFESPAN_MIN.
 */
export const LONG_LIVED_LIFESPAN_MIN = 150;
export const LONG_LIVED_RESISTANCE_MULTIPLIER = 0.4;
/** A Demon inhabiting a Human cover resists mundane disease far beyond other long-lived folk. */
export const DEMON_DISEASE_RESISTANCE_MULTIPLIER = 0.05;
/** looks.vitality below this raises disease risk (frail constitution). */
export const LOW_VITALITY_THRESHOLD = 40;
export const LOW_VITALITY_MULTIPLIER = 1.25;
/** Wealth at which care/nutrition mitigation saturates toward WEALTH_CARE_MITIGATION_CAP. */
export const WEALTH_CARE_REFERENCE = 500;
/** Max fraction of risk that wealth (better food, private physicians) can mitigate. */
/** WEALTH_CARE_REFERENCE on the map's money scale (docs/plan/money-scale-calibration.md). */
function careMoneyScale(): number {
  return hasCharactersContext() ? getWorldMoneyScale(getWorldContext()) : 1;
}

export const WEALTH_CARE_MITIGATION_CAP = 0.35;
/** Human-scale elder age — matches advanceAge.ts's own mortality-curve inflection at newAge > 50. */
export const ELDER_HUMAN_AGE = 50;
/** health below this contributes a small baseline mortality risk even without a formal affliction. */
export const CHRONIC_LOW_HEALTH_THRESHOLD = 20;
export const CHRONIC_LOW_HEALTH_DEATH_RISK = 0.01;
/** How fast unafflicted health drifts toward its sanitation-capped target, per year. */
export const HEALTH_RECOVERY_RATE_PER_YEAR = 15;

const SEVERITY_ORDER: readonly AfflictionSeverity[] = ["mild", "moderate", "severe", "critical"];

const SEVERITY_HEALTH_DRAIN_PER_YEAR: Readonly<Record<AfflictionSeverity, number>> = {
  mild: 8,
  moderate: 20,
  severe: 40,
  critical: 65
};
/** Annual chance the affliction clears entirely, before the vulnerability-multiplier adjustment. */
const SEVERITY_RECOVERY_CHANCE_PER_YEAR: Readonly<Record<AfflictionSeverity, number>> = {
  mild: 0.55,
  moderate: 0.35,
  severe: 0.18,
  critical: 0.08
};
/** Annual chance an untreated affliction worsens one band (none from critical — already worst). */
const SEVERITY_ESCALATION_CHANCE_PER_YEAR: Readonly<Record<AfflictionSeverity, number>> = {
  mild: 0.22,
  moderate: 0.18,
  severe: 0.12,
  critical: 0
};
/** Base annual death risk contributed by an affliction at each severity, before per-disease/vulnerability scaling. */
const SEVERITY_DEATH_RISK_PER_YEAR: Readonly<Record<AfflictionSeverity, number>> = {
  mild: 0.001,
  moderate: 0.006,
  severe: 0.03,
  critical: 0.12
};

interface AfflictionDef {
  readonly id: AfflictionKind;
  readonly label: string;
  /** 0 = age/ambient driven only, 1 = fully sanitation-driven. */
  readonly sanitationWeight: number;
  /**
   * 0 (default, omit) = no water-specific component; the remaining 1 - sanitationWeight stays
   * fully ambient, same as before this field existed. >0 = blends in waterSecurity pressure,
   * taking its share out of the ambient remainder — see diseasePressure(). Design:
   * docs/plan/epidemic-cholera-and-water-security.md §3.2.
   */
  readonly waterWeight?: number;
  /** Relative pick weight among afflictions that pass their gate. */
  readonly pickWeight: number;
  /** Multiplies SEVERITY_DEATH_RISK_PER_YEAR for this disease. */
  readonly deathRiskMultiplier: number;
  /** Only rollable when local sanitation is at/below this (0–100); undefined = no gate. */
  readonly requiresSanitationBelow?: number;
  /** Only rollable when local water security is at/below this (0–100); undefined = no gate.
   *  Independent of requiresSanitationBelow — a disease can gate on one, the other, or both. */
  readonly requiresWaterSecurityBelow?: number;
  /** Not caught on maps of an earlier historical period; maps without a period are not restricted. */
  readonly firstPeriod?: HistoricalPeriod;
  /**
   * Sexually transmitted: the pressure is the town's great-pox pressure (town size × how much
   * people mix, State.contactMobility) instead of the ambient term, only adults catch it, and it
   * exists only where the host writes contactMobility (erroneous knowledge on).
   */
  readonly venereal?: boolean;
  /** Multiplies the generic recovery chance (chronic diseases barely clear on their own). */
  readonly recoveryMultiplier?: number;
  /** Multiplies the generic escalation chance (slow chronic progression). */
  readonly escalationMultiplier?: number;
}

/** Disease catalog — see docs/plan/characters/character-health-and-disease.md §2.2. */
export const AFFLICTION_CATALOG: Readonly<Record<AfflictionKind, AfflictionDef>> = {
  fever: { id: "fever", label: "Fever", sanitationWeight: 0.5, pickWeight: 3, deathRiskMultiplier: 0.6 },
  /** Dysentery and the other bowel fevers: the water-borne disease of every era, mostly water-driven. */
  flux: {
    id: "flux",
    label: "Flux",
    sanitationWeight: 0.3,
    waterWeight: 0.7,
    pickWeight: 3,
    deathRiskMultiplier: 0.8,
    requiresWaterSecurityBelow: 55
  },
  pox: { id: "pox", label: "Pox", sanitationWeight: 0.65, pickWeight: 2, deathRiskMultiplier: 0.3 },
  plague: {
    id: "plague",
    label: "Plague",
    sanitationWeight: 0.9,
    pickWeight: 1,
    deathRiskMultiplier: 1.8,
    requiresSanitationBelow: 25
  },
  wasting: {
    id: "wasting",
    label: "Wasting sickness",
    sanitationWeight: 0.15,
    pickWeight: 1,
    deathRiskMultiplier: 1.1
  },
  /**
   * Waterborne — deliberately gated on water security alone (no requiresSanitationBelow): a burg
   * can keep decent general upkeep yet still have a contaminated drinking-water supply, and that
   * alone should be able to trigger cholera. See docs/plan/epidemic-cholera-and-water-security.md §4 decision 1.
   * Asiatic cholera reached Europe in 1831, so maps of an earlier period have none (§7).
   */
  cholera: {
    id: "cholera",
    label: "Cholera",
    sanitationWeight: 0.3,
    waterWeight: 0.7,
    pickWeight: 2,
    deathRiskMultiplier: 1.6, // calibration TBD — between flux and plague, a severe acute waterborne illness
    requiresWaterSecurityBelow: 55,
    firstPeriod: "steamEra"
  },
  /**
   * Syphilis (technology-tree-and-erroneous-knowledge.md §6.3). Present in every era but rare
   * where people hardly mix; great cities and ports carry it. Chronic: barely clears on its own,
   * worsens slowly and kills late.
   */
  greatPox: {
    id: "greatPox",
    label: "Great pox",
    sanitationWeight: 0.1,
    pickWeight: 0.4,
    deathRiskMultiplier: 0.7,
    venereal: true,
    recoveryMultiplier: 0.05,
    escalationMultiplier: 0.4
  }
};

/** `character.health`, defaulting to full health when never simulated (old saves/fixtures). */
export function getCharacterHealth(character: Pick<Character, "health">): number {
  return character.health ?? HEALTH_FULL;
}

export function isCharacterSick(character: Pick<Character, "affliction">): boolean {
  return !!character.affliction;
}

/**
 * Resolve the local public-sanitation score (0–100) a character is exposed to: their burg,
 * falling back to their state, falling back to the host's own neutral seed default. Reads
 * only plain `pack` fields — no Economy import (Characters must stay Economy-optional).
 */
export function resolveCharacterSanitation(
  character: Pick<Character, "location" | "state" | "nationalityStateId">
): number {
  if (!hasCharactersContext()) return SANITATION_DEFAULT;
  const { pack } = getWorldContext();

  if (character.location !== undefined) {
    const burg = pack.burgs?.[character.location];
    if (burg && !burg.removed && typeof burg.sanitation === "number") return burg.sanitation;
  }

  const stateId = character.nationalityStateId ?? character.state;
  const state = pack.states?.[stateId];
  if (state && typeof state.sanitation === "number") return state.sanitation;

  return SANITATION_DEFAULT;
}

/**
 * Resolve the local drinking-water quality score (0–100): burg → state → 50. Independent of
 * resolveCharacterSanitation() — see the AfflictionDef.waterWeight doc comment.
 * Design: docs/plan/epidemic-cholera-and-water-security.md §3.2.
 */
export function resolveCharacterWaterSecurity(
  character: Pick<Character, "location" | "state" | "nationalityStateId">
): number {
  if (!hasCharactersContext()) return WATER_SECURITY_DEFAULT;
  const { pack } = getWorldContext();

  if (character.location !== undefined) {
    const burg = pack.burgs?.[character.location];
    if (burg && !burg.removed && typeof burg.waterSecurity === "number") return burg.waterSecurity;
  }

  const stateId = character.nationalityStateId ?? character.state;
  const state = pack.states?.[stateId];
  if (state && typeof state.waterSecurity === "number") return state.waterSecurity;

  return WATER_SECURITY_DEFAULT;
}

/**
 * Resolve the local medical-care civic score (0–100): burg → state → 50.
 * Pack fields only — Characters must not import Economy or hospital objects.
 */
export function resolveCharacterMedicalCare(
  character: Pick<Character, "location" | "state" | "nationalityStateId">
): number {
  if (!hasCharactersContext()) return MEDICAL_CARE_DEFAULT;
  const { pack } = getWorldContext();

  if (character.location !== undefined) {
    const burg = pack.burgs?.[character.location];
    if (burg && !burg.removed && typeof burg.medicalCare === "number") return burg.medicalCare;
  }

  const stateId = character.nationalityStateId ?? character.state;
  const state = pack.states?.[stateId];
  if (state && typeof state.medicalCare === "number") return state.medicalCare;

  return MEDICAL_CARE_DEFAULT;
}

/**
 * Erroneous medical doctrines the character's doctors follow (State.medicalDoctrine, written by
 * the host's annual technology pass): the burg's State → the character's State → none.
 * Same resolution order as resolveCharacterMedicalCare().
 */
export function resolveCharacterMedicalDoctrine(
  character: Pick<Character, "location" | "state" | "nationalityStateId">
): MedicalDoctrineShares | undefined {
  if (!hasCharactersContext()) return undefined;
  const { pack } = getWorldContext();
  if (character.location !== undefined) {
    const burg = pack.burgs?.[character.location];
    if (burg && !burg.removed && burg.state) {
      const doctrine = pack.states?.[burg.state]?.medicalDoctrine;
      if (doctrine) return doctrine;
    }
  }
  return pack.states?.[character.nationalityStateId ?? character.state]?.medicalDoctrine;
}

function medicalCareScales(
  character: Pick<Character, "location" | "state" | "nationalityStateId">,
  severity?: AfflictionSeverity
): MedicalCareScales {
  const base = baseMedicalCareScales(resolveCharacterMedicalCare(character));
  // Doctrines are treatments of the sick: only an existing affliction (with a severity) feels them.
  return severity ? applyMedicalDoctrine(base, resolveCharacterMedicalDoctrine(character), severity) : base;
}

interface Vulnerability {
  /** >1 = more vulnerable to disease, <1 = more resistant. */
  multiplier: number;
  isElder: boolean;
  /** Below race maturity (no venereal disease). */
  isChild: boolean;
}

/**
 * Combines age (children/elders), race longevity, constitution (looks.vitality), and
 * personal wealth (care/nutrition) into one disease-risk multiplier.
 */
function characterVulnerability(character: Character): Vulnerability {
  // `race` deliberately names the Human cover. Disease acts on the concealed
  // supernatural body, so a Demon is neither a Human elder nor normally exposed
  // to Human-scale infection and mortality.
  if (character.demonInfiltration) {
    return { multiplier: DEMON_DISEASE_RESISTANCE_MULTIPLIER, isElder: false, isChild: false };
  }
  const raceId = resolveCharacterRaceId(character);
  const profile = resolveRaceAgeProfile(raceId);

  let multiplier = 1;
  const elderAge = scaleHumanAgeToRace(ELDER_HUMAN_AGE, profile);
  const isElder = character.age >= elderAge;
  const isChild = character.age < profile.maturity;
  if (isChild || isElder) multiplier *= VULNERABLE_AGE_MULTIPLIER;

  if (profile.lifespan >= LONG_LIVED_LIFESPAN_MIN) multiplier *= LONG_LIVED_RESISTANCE_MULTIPLIER;

  const vitality = character.looks?.vitality;
  if (typeof vitality === "number" && vitality < LOW_VITALITY_THRESHOLD) multiplier *= LOW_VITALITY_MULTIPLIER;

  const careMitigation = Math.min(
    WEALTH_CARE_MITIGATION_CAP,
    (character.wealth || 0) / (WEALTH_CARE_REFERENCE * careMoneyScale())
  );
  multiplier *= 1 - careMitigation;

  return { multiplier: Math.max(0.05, multiplier), isElder, isChild };
}

const APOTHECARY_SPECIALIZATION = "learning.medicine.apothecary";

/**
 * Health-ceiling drag for an apothecary (a practical apothecary specialization) living under a
 * State's mercurial therapy (technology-tree-and-erroneous-knowledge.md §6.3 Phase 4). 0 for
 * everyone else, and for everyone while erroneous knowledge is off (no doctrine on the State).
 */
export function resolveApothecaryMercuryDrag(
  character: Pick<Character, "location" | "state" | "nationalityStateId" | "specializations">
): number {
  const practises = character.specializations?.domains.some(
    domain => domain.domainId === APOTHECARY_SPECIALIZATION && domain.practiceRef !== undefined
  );
  if (!practises) return 0;
  return apothecaryMercuryHealthDrag(resolveCharacterMedicalDoctrine(character)?.mercurialTherapy);
}

/** Unafflicted health drifts toward this sanitation-capped ceiling ("always a bit run down" in a squalid city). */
function chronicHealthTarget(sanitation: number): number {
  const drag =
    normalize(SANITATION_SAFE_THRESHOLD - sanitation, 0, SANITATION_SAFE_THRESHOLD) * CHRONIC_HEALTH_DRAG_MAX;
  return HEALTH_FULL - drag;
}

/** Converts a per-year probability into a per-tick roll for a possibly fractional/multi-year deltaYears. */
function rollPerYear(probabilityPerYear: number, deltaYears: number): boolean {
  if (probabilityPerYear <= 0) return false;
  const perTick = 1 - pow(1 - Math.min(0.99, probabilityPerYear), deltaYears);
  return P(perTick);
}

/**
 * How strongly this disease presses on a character right now: a sanitation-driven term
 * (0 at/above SANITATION_SAFE_THRESHOLD), an optional water-security-driven term (0 at/above
 * WATER_SECURITY_SAFE_THRESHOLD, for waterWeight > 0 diseases like cholera), and a small
 * ambient/age-driven term so chronic, non-sanitation illnesses (wasting sickness in elders) can
 * still occur in clean cities. When waterWeight is omitted (the pre-cholera diseases), this
 * reduces exactly to the original two-term blend — see docs/plan/epidemic-cholera-and-water-security.md §3.2.
 */
function diseasePressure(
  def: AfflictionDef,
  sanitation: number,
  waterSecurity: number,
  isElder: boolean,
  venerealPressure: number
): number {
  const sanitationPressure = normalize(SANITATION_SAFE_THRESHOLD - sanitation, 0, SANITATION_SAFE_THRESHOLD);
  if (def.venereal) return def.sanitationWeight * sanitationPressure + (1 - def.sanitationWeight) * venerealPressure;
  const waterPressure = normalize(WATER_SECURITY_SAFE_THRESHOLD - waterSecurity, 0, WATER_SECURITY_SAFE_THRESHOLD);
  const ambientPressure = def.id === "wasting" && isElder ? 0.5 : 0.05;
  const waterWeight = def.waterWeight ?? 0;
  const ambientWeight = Math.max(0, 1 - def.sanitationWeight - waterWeight);
  return def.sanitationWeight * sanitationPressure + waterWeight * waterPressure + ambientWeight * ambientPressure;
}

/** `venerealPressure` null = venereal diseases cannot be caught here (child, or the setting is off). */
function eligibleAfflictions(
  sanitation: number,
  waterSecurity: number,
  venerealPressure: number | null,
  historicalPeriod: string | undefined
): AfflictionDef[] {
  const period = historicalPeriodIndex(historicalPeriod);
  return Object.values(AFFLICTION_CATALOG).filter(
    def =>
      (!def.venereal || (venerealPressure !== null && venerealPressure > 0)) &&
      (period < 0 || def.firstPeriod === undefined || period >= historicalPeriodIndex(def.firstPeriod)) &&
      (def.requiresSanitationBelow === undefined || sanitation <= def.requiresSanitationBelow) &&
      (def.requiresWaterSecurityBelow === undefined || waterSecurity <= def.requiresWaterSecurityBelow)
  );
}

/**
 * Great-pox pressure where the character lives (technology-tree-and-erroneous-knowledge.md §6.3):
 * the town's size and port × how much people mix in its State. Null when the host wrote no
 * contactMobility (erroneous knowledge off), so such worlds roll exactly as before.
 */
export function resolveCharacterVenerealPressure(
  character: Pick<Character, "location" | "state" | "nationalityStateId">
): number | null {
  if (!hasCharactersContext()) return null;
  const world = getWorldContext();
  const { pack } = world;
  const burg = character.location !== undefined ? pack.burgs?.[character.location] : undefined;
  const liveBurg = burg && !burg.removed ? burg : undefined;
  const mobility =
    (liveBurg?.state ? pack.states?.[liveBurg.state]?.contactMobility : undefined) ??
    pack.states?.[character.nationalityStateId ?? character.state]?.contactMobility;
  if (mobility === undefined) return null;
  return venerealDiseasePressure({
    people: (Number(liveBurg?.population) || 0) * (world.populationRate || 0),
    port: (liveBurg?.port ?? 0) > 0,
    contactMobility: mobility
  });
}

/** Weighted pick over {def, chance} pairs; `total` must equal the sum of all `chance` values. */
function pickWeightedAffliction(
  weighted: readonly { def: AfflictionDef; chance: number }[],
  total: number
): AfflictionKind {
  let roll = Math.random() * total;
  for (const w of weighted) {
    roll -= w.chance;
    if (roll <= 0) return w.def.id;
  }
  return weighted[weighted.length - 1].def.id;
}

/**
 * Generic per-tick health pass: resolves local sanitation, advances any existing affliction
 * (drain, recovery, escalation), and rolls new infections for the still-healthy. Call this
 * before advanceCharacterAging() in the same tick so a fresh affliction is already reflected
 * in that tick's mortality roll (see diseaseDeathRiskFor()).
 */
export function advanceCharacterHealth(deltaYears: number): void {
  if (deltaYears <= 0) return;
  if (!hasCharactersContext()) return;
  const characters = getCharacters();
  if (!characters.length) return;
  const historicalPeriod = getWorldContext().options?.historicalPeriod;

  for (const character of characters) {
    if (character.dead || character.rosterMode === "memo") continue;

    const sanitation = resolveCharacterSanitation(character);
    const waterSecurity = resolveCharacterWaterSecurity(character);
    const { multiplier, isElder, isChild } = characterVulnerability(character);
    const currentHealth = getCharacterHealth(character);

    if (character.affliction) {
      const affliction = character.affliction;
      const severity = affliction.severity;
      const def = AFFLICTION_CATALOG[affliction.kind];
      // Only venereal disease meets mercury and Salvarsan (§6.3); other diseases skip these reads
      // and rolls entirely, so their outcomes stay as they were.
      const doctrine = def.venereal ? resolveCharacterMedicalDoctrine(character) : undefined;
      const mercury = doctrine?.mercurialTherapy ?? 0;
      if (def.venereal && !affliction.treatment && mercury > 0 && rollPerYear(mercury, deltaYears)) {
        affliction.treatment = { kind: "mercurial", sinceYear: getCurrentYear() };
      }
      const treated = affliction.treatment?.kind === "mercurial";

      const drain =
        (SEVERITY_HEALTH_DRAIN_PER_YEAR[severity] + (treated ? MERCURY_TOXICITY_HEALTH_DRAIN_PER_YEAR : 0)) *
        deltaYears;
      character.health = minmax(currentHealth - drain, 1, HEALTH_FULL);

      // Better constitution/wealth/sanitation (lower vulnerability multiplier) improves recovery odds.
      const { recoveryScale, escalationScale } = medicalCareScales(character, severity);
      const cure = def.venereal ? 1 + ARSPHENAMINE_RECOVERY_BOOST * (doctrine?.arsphenamine ?? 0) : 1;
      const recoveryChance = minmax(
        (SEVERITY_RECOVERY_CHANCE_PER_YEAR[severity] / multiplier) *
          recoveryScale *
          (def.recoveryMultiplier ?? 1) *
          cure,
        0.02,
        0.9
      );
      if (rollPerYear(recoveryChance, deltaYears)) {
        character.affliction = undefined;
        character.timesIllness = (character.timesIllness ?? 0) + 1;
        continue;
      }

      const escalationChance =
        SEVERITY_ESCALATION_CHANCE_PER_YEAR[severity] *
        multiplier *
        escalationScale *
        (def.escalationMultiplier ?? 1) *
        (treated ? 1 - MERCURY_ESCALATION_RELIEF : 1);
      if (escalationChance > 0 && rollPerYear(escalationChance, deltaYears)) {
        const nextIndex = Math.min(SEVERITY_ORDER.length - 1, SEVERITY_ORDER.indexOf(severity) + 1);
        affliction.severity = SEVERITY_ORDER[nextIndex];
      }
      continue;
    }

    // Not afflicted: drift health toward the sanitation-capped baseline, lowered for an
    // apothecary who handles mercury.
    const target = chronicHealthTarget(sanitation) - resolveApothecaryMercuryDrag(character);
    const recovery = HEALTH_RECOVERY_RATE_PER_YEAR * deltaYears;
    character.health =
      currentHealth < target
        ? Math.min(target, currentHealth + recovery)
        : Math.max(target, currentHealth - recovery * 0.3); // settles down slowly if sanitation just worsened

    // Roll for a new infection across all sanitation/water-gate-eligible diseases at once.
    const { infectionScale } = medicalCareScales(character);
    const venerealPressure = isChild ? null : resolveCharacterVenerealPressure(character);
    const weighted = eligibleAfflictions(sanitation, waterSecurity, venerealPressure, historicalPeriod).map(def => ({
      def,
      chance:
        BASE_ANNUAL_INFECTION_RATE *
        diseasePressure(def, sanitation, waterSecurity, isElder, venerealPressure ?? 0) *
        def.pickWeight *
        multiplier *
        infectionScale
    }));
    const totalChance = weighted.reduce((sum, w) => sum + w.chance, 0);
    if (totalChance <= 0 || !rollPerYear(totalChance, deltaYears)) continue;

    const picked = pickWeightedAffliction(weighted, totalChance);
    const startsModerate = sanitation <= 20 && P(0.25);
    character.affliction = {
      kind: picked,
      severity: startsModerate ? "moderate" : "mild",
      sinceYear: getCurrentYear()
    };
  }
}

/**
 * Extra annual mortality risk contributed by disease, folded into advanceCharacterAging()'s
 * single death roll. Zero for a healthy character — purely additive, does not change existing
 * age-only mortality outcomes.
 */
export function diseaseDeathRiskFor(character: Character): number {
  if (character.affliction) {
    const { disease, poisoning } = afflictionDeathRisks(character, character.affliction);
    return disease + poisoning;
  }

  const health = getCharacterHealth(character);
  if (health < CHRONIC_LOW_HEALTH_THRESHOLD) {
    return CHRONIC_LOW_HEALTH_DEATH_RISK * ((CHRONIC_LOW_HEALTH_THRESHOLD - health) / CHRONIC_LOW_HEALTH_THRESHOLD);
  }
  return 0;
}

/**
 * The disease's own risk and, while under mercurial treatment, a separate mercury-poisoning risk
 * that grows with the years treated (§6.3). It is its own term because health does not enter the
 * risk while sick: easing the disease alone would make treatment look life-saving.
 */
function afflictionDeathRisks(
  character: Character,
  affliction: NonNullable<Character["affliction"]>
): { disease: number; poisoning: number } {
  const def = AFFLICTION_CATALOG[affliction.kind];
  const { multiplier } = characterVulnerability(character);
  const disease = SEVERITY_DEATH_RISK_PER_YEAR[affliction.severity] * def.deathRiskMultiplier * multiplier;
  const poisoning =
    affliction.treatment?.kind === "mercurial"
      ? mercuryToxicityDeathRisk(getCurrentYear() - affliction.treatment.sinceYear) * multiplier
      : 0;
  return { disease, poisoning };
}

/** Death-reason key (`TitleEndReasonKey`) for a character dying while sick — undefined when not afflicted. */
export function diseaseDeathReasonKey(
  character: Character
): "diedOfMercuryPoisoning" | `diedOf.${AfflictionKind}` | undefined {
  if (!character.affliction) return undefined;
  const { disease, poisoning } = afflictionDeathRisks(character, character.affliction);
  return poisoning > disease ? "diedOfMercuryPoisoning" : `diedOf.${character.affliction.kind}`;
}

/** Death-reason flavor string for a character dying while sick — undefined when not afflicted. */
export function diseaseDeathReason(character: Character): string | undefined {
  const key = diseaseDeathReasonKey(character);
  if (!key || !character.affliction) return undefined;
  if (key === "diedOfMercuryPoisoning") return "Died of mercury poisoning";
  return `Died of ${AFFLICTION_CATALOG[character.affliction.kind].label.toLowerCase()}`;
}
