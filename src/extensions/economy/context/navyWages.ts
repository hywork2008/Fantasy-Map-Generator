/**
 * What each State owes the households of its navy's home ports for crew wages, in coin, by State and port
 * (docs/plan/economy/navy-wage-rounding.md): the part of a wage below a cent, and what the treasury could not pay.
 * Persisted on the Economy slice. A missing record reads as nothing owed, and reading never adds it.
 */
import { getEconomySlice, registerContextFallbackReset } from "./economyApi";

type NavyWagesOwed = Record<string, number>;

let fallbackOwed: NavyWagesOwed = {};
registerContextFallbackReset(() => {
  fallbackOwed = {};
});

function record(create: boolean): NavyWagesOwed | null {
  const slice = getEconomySlice();
  if (!slice) return fallbackOwed;
  const existing = slice.navyWagesOwed;
  if (existing && typeof existing === "object" && !Array.isArray(existing)) return existing as NavyWagesOwed;
  if (!create) return null;
  const created: NavyWagesOwed = {};
  slice.navyWagesOwed = created;
  return created;
}

const keyOf = (stateId: number, burgId: number) => `${stateId}:${burgId}`;

export function getNavyWagesOwed(stateId: number, burgId: number): number {
  return record(false)?.[keyOf(stateId, burgId)] ?? 0;
}

/** Sets what the State owes the port; nothing owed drops the entry. */
export function setNavyWagesOwed(stateId: number, burgId: number, owed: number): void {
  const owedByPort = record(owed > 0);
  if (!owedByPort) return;
  if (owed > 0) owedByPort[keyOf(stateId, burgId)] = owed;
  else delete owedByPort[keyOf(stateId, burgId)];
}

/** Every State and port with wages owed, in the order they first fell due. */
export function listNavyWagesOwed(): { stateId: number; burgId: number; owed: number }[] {
  return Object.entries(record(false) ?? {}).map(([key, owed]) => {
    const [stateId, burgId] = key.split(":").map(Number);
    return { stateId, burgId, owed };
  });
}

export function clearNavyWagesOwed(): void {
  fallbackOwed = {};
  const slice = getEconomySlice();
  if (slice) delete slice.navyWagesOwed;
}
