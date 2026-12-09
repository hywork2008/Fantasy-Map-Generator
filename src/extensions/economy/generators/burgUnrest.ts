/**
 * Petitions and uprisings of the towns (docs/plan/famine-relief-and-discontent.md §4.8, Phase P4).
 *
 * Each tax cycle, after the towns' discontent is settled, a town walks its unrest stage:
 * - none → petition: discontent at 65 or more two months in a row. The ruler answers at once:
 *   a compassionate one (60 or more) gives extra alms to the town and its hinterland when its
 *   treasury can spare them, and otherwise remits their poll tax for 12 months (decision 17); either
 *   way the town calms down by 15. Any other ruler refuses, which adds 5. The ruler answers again
 *   every 12 months the town stays in protest.
 * - petition → uprising: discontent at 80 or more three months in a row (two if weapons were stolen
 *   from the town's market, arms-theft.md). The town and its hinterland withhold their poll tax
 *   (the lord's levy rides on it) and sales tax (`getUprisingTownIds()`, read by collectTaxes()),
 *   and the town's security falls by 5 a month.
 * - Either stage ends when discontent falls below 50. Nothing puts an uprising down by force
 *   (decision 10): it ends through extra relief, remission and time.
 * - Unrest spreads along the ties between towns of one State (`getBurgBonds()`,
 *   docs/plan/burg-defection.md §4.1): a town tied to one in uprising is swept along, every
 *   threshold above falling by up to 15; and a town in uprising for a month or more invites the
 *   towns tied to it, which join at once when their discontent reaches 80 − 30 × the tie.
 * Off (`fmg-burg-uprisings`), towns keep no stage.
 */

import {
  getMarkets,
  getSimulationMonth,
  getSimulationYear,
  getWorldContext
} from "@/extensions/economy/economyContext";
import type { Burg, State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { simEvents } from "@/simulation/events";
import { getFamineReliefBaseCover, isBurgUprisingsEnabled } from "@/simulation/famineReliefSettings";
import { postBurgCash, postStateCash } from "./accounts";
import { clampBurgDiscontent } from "./burgDiscontent";
import { getBurgBonds, getBurgHinterlands } from "./burgHinterlands";
import { creditHouseholdWealth } from "./burgMarketLedgers";
import { appendCouncilLog } from "./councilSession";
import { getFormReliefNorm, getPeopleReliefNeed, getRulerCompassion } from "./famineRelief";
import { creditRuralHouseholdWealth } from "./householdWealth";

/** §4.8 thresholds and effects. Provisional values. */
export const UNREST_RULES = {
  petitionDiscontent: 65,
  petitionMonths: 2,
  uprisingDiscontent: 80,
  uprisingMonths: 3,
  /** Months to rise for a town whose market lost weapons to theft. */
  uprisingMonthsArmed: 2,
  /** Below this the petition or uprising ends. */
  clearDiscontent: 50,
  uprisingSecurityLoss: 5,
  /** A missing security reads as this (saltPolicy.ts does the same). */
  defaultSecurity: 50,
  /** The ruler's compassion at/above which a petition is granted when the treasury allows. */
  grantCompassion: 60,
  /** Discontent a granted petition takes off at once. */
  grantCalm: 15,
  /** Discontent a refused petition adds once. */
  refusalAnger: 5,
  /** Months a remission granted to a petition frees the town and its hinterland from the poll tax. */
  remissionMonths: 12,
  /** The ruler answers again after this many months in protest. */
  answerEveryMonths: 12,
  /** How far every threshold falls for a town fully tied to a town in uprising (burg-defection.md §4.1). */
  contagionShift: 15,
  /** An invited town joins an uprising at discontent `inviteJoin − inviteReach × tie`. */
  inviteJoin: 80,
  inviteReach: 30
} as const;

export type UnrestStage = "none" | "petition" | "uprising";
export type PetitionAnswer = "alms" | "remission" | "refused";

export function monthIndex(): number {
  return getSimulationYear() * 12 + getSimulationMonth();
}

export function getUnrestStage(burg: Pick<Burg, "unrestStage">): UnrestStage {
  return burg.unrestStage ?? "none";
}

/**
 * The State's towns (burg ids) in uprising, which withhold their taxes this cycle; empty while
 * `fmg-burg-uprisings` is off.
 */
export function getUprisingTownIds(stateId: number): Set<number> {
  const towns = new Set<number>();
  if (!isBurgUprisingsEnabled()) return towns;
  for (const burg of (getWorldContext().pack.burgs ?? []) as Burg[]) {
    if (burg?.i && !burg.removed && burg.state === stateId && burg.unrestStage === "uprising") towns.add(burg.i);
  }
  return towns;
}

/** Every town in uprising, of any State (burg ids); empty while the setting is off. */
export function getAllUprisingTownIds(): Set<number> {
  const towns = new Set<number>();
  if (!isBurgUprisingsEnabled()) return towns;
  for (const burg of (getWorldContext().pack.burgs ?? []) as Burg[]) {
    if (burg?.i && !burg.removed && burg.unrestStage === "uprising") towns.add(burg.i);
  }
  return towns;
}

/**
 * Every town whose poll tax its ruler remitted in answer to a petition and whose remission still
 * runs this month (burg ids); empty while the setting is off.
 */
export function getAllRemittedTownIds(): Set<number> {
  const towns = new Set<number>();
  if (!isBurgUprisingsEnabled()) return towns;
  const now = monthIndex();
  for (const burg of (getWorldContext().pack.burgs ?? []) as Burg[]) {
    if (burg?.i && !burg.removed && (burg.pollTaxRemittedUntil ?? 0) > now) towns.add(burg.i);
  }
  return towns;
}

/** Rural population points of a town's hinterland (§4.4). */
function hinterlandRural(burg: Burg): number {
  const { cells } = getWorldContext().pack;
  const owner = getBurgHinterlands();
  let rural = 0;
  for (let cellId = 0; cellId < owner.length; cellId++) {
    if (owner[cellId] === burg.i) rural += Math.max(0, cells.pop[cellId] ?? 0);
  }
  return rural;
}

/**
 * The extra alms a petition asks: the need of the town and its hinterland times the share of it
 * the town's relief fell short by (its relief grievance back on the shortfall-share scale: the own
 * gap `e − r` plus the gap to foreign relief, a Union's town by town). 0 outside a famine.
 */
export function getPetitionReliefAmount(burg: Burg, state: State): { amount: number; rural: number; urban: number } {
  const rural = hinterlandRural(burg);
  const urban = Math.max(0, burg.population ?? 0);
  const gap = Math.max(0, burg.reliefGrievance?.value ?? 0) * getFamineReliefBaseCover();
  const shortfall = Math.max(0, state.droughtSeverity ?? 0);
  if (!(gap > 0) || !(shortfall > 0)) return { amount: 0, rural, urban };
  const need = getPeopleReliefNeed(state, rural, urban, shortfall).value;
  return { amount: rn(need * gap, 2), rural, urban };
}

/** Pays the petition's alms to the town's households and its market's farm households, by population. */
function payPetitionAlms(burg: Burg, amount: number, rural: number, urban: number): void {
  const market = burg.market ? getMarkets().find(entry => entry.i === burg.market && entry.foodLedger) : undefined;
  const total = rural + urban;
  const ruralPart = market && total > 0 ? rn((amount * rural) / total, 2) : 0;
  if (ruralPart > 0) creditRuralHouseholdWealth(market, ruralPart, "relief.alms");
  creditHouseholdWealth(burg.i, rn(amount - ruralPart, 2), "relief.alms");
}

/**
 * The ruler's answer to the town's protest (§4.8). A compassionate ruler gives extra alms when the
 * payer can spare the whole amount within its form's relief share (a Union's town pays from its own
 * treasury); when there is nothing to give alms for, or not the money, it remits the poll tax of the
 * town and its hinterland for 12 months instead (decision 17, the lords' remission of §3.3). Both
 * calm the town. Any other ruler refuses.
 */
export function answerPetition(burg: Burg, state: State): PetitionAnswer {
  const name = burg.name ?? `town ${burg.i}`;
  if (getRulerCompassion(state) < UNREST_RULES.grantCompassion) {
    burg.discontent = clampBurgDiscontent((burg.discontent ?? 0) + UNREST_RULES.refusalAnger);
    appendCouncilLog(state, "note", `Petition of ${name} refused.`);
    return "refused";
  }
  const norm = getFormReliefNorm(state.form);
  const { amount, rural, urban } = getPetitionReliefAmount(burg, state);
  const purse = norm.payer === "towns" ? (burg.treasury ?? 0) : (state.treasury ?? 0);
  const spare = Math.max(0, purse) * norm.treasuryShare;
  burg.discontent = clampBurgDiscontent((burg.discontent ?? 0) - UNREST_RULES.grantCalm);
  if (amount > 0 && amount <= spare) {
    if (norm.payer === "towns") postBurgCash(burg, -amount, "relief.alms");
    else postStateCash(state, -amount, "relief.alms");
    payPetitionAlms(burg, amount, rural, urban);
    burg.lastConcessionMonth = monthIndex();
    appendCouncilLog(state, "note", `Petition of ${name} granted: extra alms ${amount}.`, { amount });
    return "alms";
  }
  burg.pollTaxRemittedUntil = monthIndex() + UNREST_RULES.remissionMonths;
  burg.lastConcessionMonth = monthIndex();
  appendCouncilLog(state, "note", `Petition of ${name} granted: poll tax remitted for a year.`);
  return "remission";
}

function dispatchUprising(burg: Burg, active: boolean, invitedBy?: number): void {
  simEvents.dispatchEvent(
    new CustomEvent("fmg:burg-uprising", {
      detail: { burgId: burg.i, stateId: burg.state, active, discontent: burg.discontent ?? 0, invitedBy }
    })
  );
}

/** Clears a town's unrest stage (it calmed down, the setting went off, or it left its State). */
export function clearUnrest(burg: Burg): void {
  delete burg.unrestStage;
  delete burg.unrestMonths;
  delete burg.unrestSince;
  delete burg.uprisingSince;
  delete burg.unrestInvitedBy;
}

function rise(burg: Burg, state: State, invitedBy?: number): void {
  burg.unrestStage = "uprising";
  burg.unrestSince ??= monthIndex();
  burg.uprisingSince = monthIndex();
  delete burg.unrestMonths;
  const name = burg.name ?? `town ${burg.i}`;
  if (invitedBy) {
    burg.unrestInvitedBy = invitedBy;
    const inviter = (getWorldContext().pack.burgs as Burg[])[invitedBy];
    appendCouncilLog(
      state,
      "note",
      `${name} joins the uprising of ${inviter?.name ?? `town ${invitedBy}`} and withholds its taxes.`
    );
  } else appendCouncilLog(state, "note", `${name} rises in revolt and withholds its taxes.`);
  dispatchUprising(burg, true, invitedBy);
}

/**
 * One tax cycle of a town's unrest stage (§4.8). Call after its discontent is settled. `swept` is
 * the strongest tie (0..1) to a town of its State in uprising: every threshold falls by up to
 * `contagionShift` (burg-defection.md §4.1).
 */
export function settleBurgUnrest(burg: Burg, state: State | undefined, swept = 0): UnrestStage {
  const stage = getUnrestStage(burg);
  // A neutral town has no ruler to petition or to withhold taxes from.
  if (!state?.i || state.removed) {
    clearUnrest(burg);
    delete burg.pollTaxRemittedUntil;
    return "none";
  }
  const discontent = burg.discontent ?? 0;
  const name = burg.name ?? `town ${burg.i}`;
  const shift = UNREST_RULES.contagionShift * Math.max(0, Math.min(1, swept));

  if (stage !== "none" && discontent < UNREST_RULES.clearDiscontent - shift) {
    clearUnrest(burg);
    appendCouncilLog(state, "note", `${stage === "uprising" ? "Uprising" : "Petition"} of ${name} subsides.`);
    if (stage === "uprising") dispatchUprising(burg, false);
    return "none";
  }

  if (stage === "none") {
    const months = discontent >= UNREST_RULES.petitionDiscontent - shift ? (burg.unrestMonths ?? 0) + 1 : 0;
    if (months < UNREST_RULES.petitionMonths) {
      if (months > 0) burg.unrestMonths = months;
      else delete burg.unrestMonths;
      return "none";
    }
    burg.unrestStage = "petition";
    burg.unrestSince = monthIndex();
    delete burg.unrestMonths;
    appendCouncilLog(state, "note", `${name} petitions its rulers (discontent ${rn(discontent, 0)}).`);
    answerPetition(burg, state);
    return "petition";
  }

  if (stage === "uprising") {
    burg.security = Math.max(0, (burg.security ?? UNREST_RULES.defaultSecurity) - UNREST_RULES.uprisingSecurityLoss);
  } else {
    const months = discontent >= UNREST_RULES.uprisingDiscontent - shift ? (burg.unrestMonths ?? 0) + 1 : 0;
    const needed = (burg.armsStolen ?? 0) > 0 ? UNREST_RULES.uprisingMonthsArmed : UNREST_RULES.uprisingMonths;
    if (months >= needed) {
      rise(burg, state);
      return "uprising";
    }
    if (months > 0) burg.unrestMonths = months;
    else delete burg.unrestMonths;
  }

  const since = burg.unrestSince ?? monthIndex();
  const elapsed = monthIndex() - since;
  if (elapsed > 0 && elapsed % UNREST_RULES.answerEveryMonths === 0) answerPetition(burg, state);
  return getUnrestStage(burg);
}

/**
 * The strongest tie of each town to a town in `rising` (burg id → tie, and the tie's town),
 * from the ties among towns of one State.
 */
function strongestTies(rising: ReadonlySet<number>): Map<number, { tie: number; from: number }> {
  const result = new Map<number, { tie: number; from: number }>();
  if (!rising.size) return result;
  const bonds = getBurgBonds();
  for (const from of rising) {
    for (const [to, tie] of bonds.get(from) ?? []) {
      const best = result.get(to);
      if (!best || tie > best.tie || (tie === best.tie && from < best.from)) result.set(to, { tie, from });
    }
  }
  return result;
}

/**
 * For each town in uprising, the discontent at which it would rise this month: the uprising line,
 * lowered by its strongest tie to another town in uprising as far as being swept along
 * (`contagionShift`) or invited (`inviteReach`) would lower it (burg-defection.md §4.1). A town
 * that has calmed below this line no longer holds to the uprising as it did when it rose.
 */
export function getUprisingLines(): Map<number, number> {
  const burgs = ((getWorldContext().pack.burgs ?? []) as Burg[]).filter(
    burg => burg?.i && !burg.removed && burg.state && burg.unrestStage === "uprising"
  );
  const ties = strongestTies(new Set(burgs.map(burg => burg.i as number)));
  const lines = new Map<number, number>();
  for (const burg of burgs) {
    const tie = Math.max(0, Math.min(1, ties.get(burg.i as number)?.tie ?? 0));
    lines.set(
      burg.i as number,
      Math.min(
        UNREST_RULES.uprisingDiscontent - UNREST_RULES.contagionShift * tie,
        UNREST_RULES.inviteJoin - UNREST_RULES.inviteReach * tie
      )
    );
  }
  return lines;
}

/** One pass over every live town. Call once per collectTaxes() cycle, after the discontent pass. */
export function settleAllBurgUnrest(): void {
  const { pack } = getWorldContext();
  const enabled = isBurgUprisingsEnabled();
  const states = (pack.states ?? []) as State[];
  const burgs = ((pack.burgs ?? []) as Burg[]).filter(burg => burg?.i && !burg.removed);
  if (!enabled) {
    for (const burg of burgs) {
      if (burg.unrestStage || burg.unrestMonths || burg.unrestSince !== undefined) clearUnrest(burg);
      delete burg.pollTaxRemittedUntil;
    }
    return;
  }
  // Ties are read as the month began, so the order of the towns does not matter.
  const now = monthIndex();
  const rising = new Set<number>();
  const inviters = new Set<number>();
  for (const burg of burgs) {
    if (burg.unrestStage !== "uprising" || !burg.state) continue;
    rising.add(burg.i as number);
    if ((burg.uprisingSince ?? now - 1) < now) inviters.add(burg.i as number);
  }
  const swept = strongestTies(rising);
  const invited = strongestTies(inviters);
  for (const burg of burgs) {
    const state = typeof burg.state === "number" ? states[burg.state] : undefined;
    const stage = settleBurgUnrest(burg, state, swept.get(burg.i as number)?.tie ?? 0);
    const invite = invited.get(burg.i as number);
    if (stage === "uprising" || !invite || !state?.i) continue;
    if ((burg.discontent ?? 0) >= UNREST_RULES.inviteJoin - UNREST_RULES.inviteReach * invite.tie)
      rise(burg, state, invite.from);
  }
}
