import { simulationContext } from "@/context/simulationContext";
import type { TechnologySignals } from "../technologyTypes";
import { asNumber, asStockArray, isRecord } from "./sliceReaders";

/**
 * Knowledge-ratio mins a live TechnologyHint may treat as met on the known stage.
 * Counts, amounts, and physical pressures (mineDrainagePressure, sanitation, …) stay required.
 */
export const HINTABLE_KNOWN_RATIO_KEYS = [
  "experimentRecord",
  "administration",
  "printing",
  "naturalPhilosophy",
  "metallurgy",
  "woodworking",
  "masonry",
  "textiles",
  "instruments",
  "glassware",
  "medicine",
  "pyrotechnics"
] as const satisfies readonly (keyof TechnologySignals)[];

const HINTABLE_KNOWN_RATIO_KEY_SET: ReadonlySet<keyof TechnologySignals> = new Set(HINTABLE_KNOWN_RATIO_KEYS);

export function isHintableKnownRatioKey(key: keyof TechnologySignals): boolean {
  return HINTABLE_KNOWN_RATIO_KEY_SET.has(key);
}

/** Read-only window: Economy owns writing and expiry deletion. */
function isLiveTechnologyHint(
  hint: Record<string, unknown>,
  stateId: number,
  technologyId: string,
  year: number
): boolean {
  if (asNumber(hint.stateId) !== stateId) return false;
  if (String(hint.technologyId ?? "") !== technologyId) return false;
  const first = hint.firstEligibleYear;
  const expires = hint.expiresAfterYear;
  if (typeof first !== "number" || typeof expires !== "number") return false;
  if (!Number.isFinite(first) || !Number.isFinite(expires)) return false;
  return first <= year && year <= expires;
}

export function collectLiveTechnologyHintKeys(year: number): ReadonlySet<string> {
  const keys = new Set<string>();
  const economy = simulationContext.extensions?.economy;
  if (!isRecord(economy)) return keys;
  for (const hint of asStockArray(economy.technologyHints)) {
    const stateId = asNumber(hint.stateId);
    const technologyId = String(hint.technologyId ?? "");
    if (!stateId || !technologyId) continue;
    if (isLiveTechnologyHint(hint, stateId, technologyId, year)) {
      keys.add(`${stateId}:${technologyId}`);
    }
  }
  return keys;
}

export function hasLiveTechnologyHint(stateId: number, technologyId: string, year: number): boolean {
  const economy = simulationContext.extensions?.economy;
  if (!isRecord(economy)) return false;
  for (const hint of asStockArray(economy.technologyHints)) {
    if (isLiveTechnologyHint(hint, stateId, technologyId, year)) return true;
  }
  return false;
}
