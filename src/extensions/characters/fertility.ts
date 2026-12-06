/**
 * Race fertility helpers for household generation.
 * Spec: docs/plan/characters/appearance-and-reproduction.md §3
 */

import { getDefaultRaceFertility, getRaceFertility } from "@/extensions/hostRaces";
import { gauss, rand } from "@/extensions/hostUtils";
import type { RaceFertility } from "@/types/models";
import { getWorldContext, hasCharactersContext } from "./charactersContext";

export function resolveFertilityForRace(raceId: number | undefined): RaceFertility {
  if (raceId === undefined) return { ...getDefaultRaceFertility() };
  if (!hasCharactersContext()) return { ...getDefaultRaceFertility() };
  try {
    return getRaceFertility(getWorldContext().pack.races, raceId);
  } catch {
    return { ...getDefaultRaceFertility() };
  }
}

/** Sample live births for one pregnancy/clutch. */
export function sampleLitter(fertility: RaceFertility): number {
  if (fertility.litterMax < 1 || fertility.litterMean <= 0) return 0;
  const raw = gauss(
    fertility.litterMean,
    Math.max(0.25, fertility.litterMean * 0.35),
    0.5,
    fertility.litterMax + 0.49,
    0
  );
  return Math.max(1, Math.min(fertility.litterMax, Math.round(raw)));
}

/**
 * Expected live births if monogamously paired for the entire fertile window.
 * Primary calibration knob for multi-race population balance (R_max).
 */
export function lifetimeExpectedBirths(fertility: RaceFertility): number {
  const window = Math.max(0, fertility.fertilityEnd - fertility.fertilityStart);
  if (window <= 0) return 0;
  return (window / Math.max(0.5, fertility.interbirthYears)) * fertility.litterMean;
}

/**
 * Expected surviving children over fertile years of marriage.
 * Polygyny multiplies birth-event opportunities (simplified).
 */
export function expectedChildrenFromFertility(fertileYears: number, spouses: number, fertility: RaceFertility): number {
  if (fertileYears <= 0 || spouses <= 0) return 0;
  const events = (fertileYears / Math.max(0.5, fertility.interbirthYears)) * spouses;
  // Each event contributes ~litterMean surviving young (genre abstraction).
  return events * fertility.litterMean;
}

/**
 * Realized fraction of continuous-pairing R_max when partners are not
 * co-resident for whole centuries (travel, separate courts, timing miss).
 * Used only for long-lived episodic pairing snapshots.
 */
export const EPISODIC_PAIRING_AVAILABILITY = 0.65;

/**
 * Years treated as active co-parenting after a birth (household "paired" flavor).
 * Scales with interbirth / maturity so elf rear spans are decades, not human 15y only.
 */
export function rearingSpanYears(fertility: RaceFertility): number {
  return Math.max(8, Math.min(80, fertility.interbirthYears * 0.35 + fertility.fertilityStart * 0.05));
}

/**
 * Fertile years elapsed after first parenthood opportunity (clamped to race window).
 */
export function fertileYearsElapsed(age: number, firstParentAge: number, fertility: RaceFertility): number {
  return Math.max(0, Math.min(age, fertility.fertilityEnd) - Math.max(firstParentAge, fertility.fertilityStart));
}

/**
 * Expected children for episodic long-lived folk: progress through the fertile
 * window × continuous expectation × availability (not always together).
 * Spouse count does **not** multiply — partners are serial / situational.
 */
export function expectedChildrenEpisodic(age: number, firstParentAge: number, fertility: RaceFertility): number {
  const years = fertileYearsElapsed(age, firstParentAge, fertility);
  return expectedChildrenFromFertility(years, 1, fertility) * EPISODIC_PAIRING_AVAILABILITY;
}

/**
 * Social first-marriage age (gendered human-ish defaults), clamped to fertility start.
 * For long-lived races this is "first co-parenting / household bond" age, not lifelong vows.
 */
export function rollFirstMarriageAge(gender: "male" | "female", fertilityStart: number): number {
  const social = gender === "female" ? rand(21, 26) : rand(24, 29);
  return Math.max(fertilityStart, social);
}
