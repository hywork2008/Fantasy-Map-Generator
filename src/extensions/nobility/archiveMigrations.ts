import { createDefaultHoldingGovernanceState, type NobleHoldingGovernanceState } from "./holdings/governanceTypes";

/**
 * Schema of the Nobility slice (`simulation.extensions.nobility`) in a `.fmg` archive, and
 * migrations that bring older slices to it.
 */
export const NOBILITY_SLICE_SCHEMA_VERSION = 2;

export function migrateNobilitySlice(fromVersion: number, value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  const slice = value as Record<string, unknown>;
  if (fromVersion < 2 && slice.holdingGovernance !== undefined) {
    const rawMap = slice.holdingGovernance;
    if (typeof rawMap === "object" && rawMap !== null && !Array.isArray(rawMap)) {
      const next: Record<string, NobleHoldingGovernanceState> = {};
      for (const [key, entry] of Object.entries(rawMap as Record<string, unknown>)) {
        const id = Number(key);
        if (!Number.isInteger(id) || id <= 0 || typeof entry !== "object" || entry === null || Array.isArray(entry)) {
          continue;
        }
        next[key] = {
          ...createDefaultHoldingGovernanceState(id),
          ...(entry as Partial<NobleHoldingGovernanceState>),
          holdingId: id
        };
      }
      slice.holdingGovernance = next;
    }
  }
  return value;
}
