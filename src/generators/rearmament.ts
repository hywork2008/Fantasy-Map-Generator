/**
 * Archers taking up guns in standing regiments (docs/plan/technology-path-japan.md §4.4). Recruits join a regiment in
 * the shares it already has, so a new arm would never appear while the simulation runs. Each year a State whose guns
 * are fewer than a new levy would have gives them to some of its archers; it never takes them back.
 */
import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import type { MilitaryUnit, State } from "@/types/models";
import { isGunpowderEraEnabled } from "@/utils/gunpowderEra";
import { landRegiments } from "./manpower";
import { followsTechnologyPath, getArcherLevyShare, getTechnologyAdoptionShare } from "./technologyProgress";

/** Share of the archers still to be rearmed who get guns in a year. */
export const REARMED_SHARE_PER_YEAR = 0.2;
const ARCHERS = "archers";
const GUNNERS = "musketeers";

/** Gunners among a new levy's gunners and archers, by the units' country rates and the State's technology. */
export function getLevyGunShare(units: readonly MilitaryUnit[], stateId: number): number {
  const gunners = units.find(unit => unit.name === GUNNERS && unit.enabled !== false);
  const archers = units.find(unit => unit.name === ARCHERS && unit.enabled !== false);
  if (!gunners?.requiresTechnology || !archers) return 0;
  const guns = gunners.rural * getTechnologyAdoptionShare(gunners.requiresTechnology, stateId);
  const bows = archers.rural * getArcherLevyShare(stateId);
  return guns + bows > 0 ? guns / (guns + bows) : 0;
}

function rearmState(state: State, share: number): boolean {
  const regiments = landRegiments(state).filter(regiment => (regiment.u[ARCHERS] ?? 0) > 0);
  let bows = 0;
  let guns = 0;
  for (const regiment of landRegiments(state)) {
    bows += regiment.u[ARCHERS] ?? 0;
    guns += regiment.u[GUNNERS] ?? 0;
  }
  const missing = share * (guns + bows) - guns;
  if (!(missing > 0) || !(bows > 0)) return false;
  const rearmed = (missing / bows) * REARMED_SHARE_PER_YEAR;
  for (const regiment of regiments) {
    const moved = regiment.u[ARCHERS] * rearmed;
    regiment.u[ARCHERS] -= moved;
    regiment.u[GUNNERS] = (regiment.u[GUNNERS] ?? 0) + moved;
  }
  return true;
}

/** Once a year, on maps whose region has its own course of technology; returns whether any regiment changed. */
export function rearmArchersAnnual(): boolean {
  if (!followsTechnologyPath(simulationContext.currentYear) || !isGunpowderEraEnabled(worldContext.options))
    return false;
  const units = worldContext.options.military ?? [];
  let changed = false;
  for (const state of worldContext.pack.states ?? []) {
    if (!state?.i || state.removed) continue;
    changed = rearmState(state, getLevyGunShare(units, state.i)) || changed;
  }
  return changed;
}
