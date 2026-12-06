/**
 * Owners of site rights and the lords' purses (docs/plan/lords-domain.md §4, stages 1-2).
 *
 * A right (for now a mine) has an owner apart from the lord of the land around it. The owner is one
 * of: the state (its ruler), the state church, a town (commune), a person, or a holding of the
 * nobility ledger. A holding whose holder is a simulated person is paid into that person's wealth;
 * any other holding is paid into its purse in the economy slice, so the thousands of lords the
 * population implies need no people (docs/plan/lords-share.md §2.1).
 *
 * Default mine owner, by state form (2026-11-24, the user's decision):
 * - Monarchy (kingdom, empire, duchy, principality...): the ruler. When the capital is smaller than
 *   the mine's town (the town in the mine's cell, else its market's centre town), the lord of the
 *   land instead: a declining crown and rising princes, as the German mining regalia passed to the
 *   princes. The lord is the holding other than the crown's with the largest share of the cell; a
 *   state with no holding ledger gives it to the lord of the mine's province.
 * - Theocracy: the state church. Republic, Union and Anarchy: the town (commune).
 * The owner is set once, from the populations of the time it is first read, and can be changed per mine.
 */

import {
  getSimulationCharacters as getCharacters,
  hasCharactersContext
} from "@/extensions/characters/charactersContext";
import { getEconomySlice } from "@/extensions/economy/context/economyApi";
import { getMineOperations, getMineralDeposits, getWorldContext } from "@/extensions/economy/economyContext";
import type { Burg, State } from "@/extensions/hostTypes";
import { ensureHoldingsLedger } from "@/extensions/nobility/holdings/ledgerRefresh";
import type { NobleHolding } from "@/extensions/nobility/holdings/types";
import { getHoldingsLedger } from "@/extensions/nobility/nobilityContext";
import { postBurgCash, postCharacterCash, postDepartmentCash, postLordPurseCash, postStateCash } from "./accounts";
import { Markets } from "./markets-generator";
import type { MineOperation } from "./mineralResources";

import { RIGHT_OWNER_KINDS, type RightOwner } from "./rightsOwnershipTypes";

export { RIGHT_OWNER_KINDS, type RightOwner } from "./rightsOwnershipTypes";

export interface RightOwnerAccount {
  balance: number;
  /** Pays `delta` (negative takes out) into the account, posted under `channel` (default `rights.owner`). */
  change: (delta: number, channel?: string) => void;
}

function people() {
  return hasCharactersContext() ? getCharacters() : (getWorldContext().pack.characters ?? []);
}

function liveState(stateId: number): State | undefined {
  const state = getWorldContext().pack.states?.[stateId];
  return state?.i && !state.removed ? state : undefined;
}

function liveBurg(burgId: number): Burg | undefined {
  const burg = getWorldContext().pack.burgs?.[burgId] as Burg | undefined;
  return burg?.i && !burg.removed ? burg : undefined;
}

/**
 * Undetailed lords' purses, keyed `holding:<id>` or `province:<id>`. Not people: the economy only
 * needs their money.
 */
export function getLordPurses(): Record<string, number> {
  const slice = getEconomySlice();
  if (!slice) return {};
  const existing = slice.lordPurses;
  if (existing && typeof existing === "object" && !Array.isArray(existing)) return existing as Record<string, number>;
  const purses: Record<string, number> = {};
  slice.lordPurses = purses;
  return purses;
}

function purseAccount(key: string): RightOwnerAccount {
  const purses = getLordPurses();
  return {
    balance: purses[key] ?? 0,
    change: (delta, channel = "rights.owner") => {
      postLordPurseCash(purses, key, delta, channel, null);
    }
  };
}

function liveHolding(holdingId: number): NobleHolding | undefined {
  return getHoldingsLedger().find(h => h.id === holdingId && h.retiredYear === undefined);
}

/** The account an owner is paid into, or null when that owner no longer exists in the state. */
export function getRightOwnerAccount(owner: RightOwner, stateId: number): RightOwnerAccount | null {
  const state = liveState(stateId);
  if (!state || !Number.isSafeInteger(owner.id) || owner.id <= 0) return null;
  const treasury = (target: State): RightOwnerAccount => ({
    balance: target.treasury ?? 0,
    change: (delta, channel = "rights.owner") => {
      postStateCash(target, delta, channel, null);
    }
  });
  const burgAccount = (burg: Burg): RightOwnerAccount => ({
    balance: burg.treasury ?? 0,
    change: (delta, channel = "rights.owner") => {
      postBurgCash(burg, delta, channel, null);
    }
  });
  if (owner.kind === "state") return owner.id === stateId ? treasury(state) : null;
  if (owner.kind === "church") {
    if (owner.id !== stateId) return null;
    const balances = state.departmentBalances;
    if (!balances) return treasury(state);
    return {
      balance: balances.ecclesiastica,
      change: (delta, channel = "rights.owner") => {
        postDepartmentCash(balances, "ecclesiastica", delta, channel, null);
      }
    };
  }
  if (owner.kind === "burg") {
    const burg = liveBurg(owner.id);
    return burg && burg.state === stateId ? burgAccount(burg) : null;
  }
  if (owner.kind === "private") {
    const person = people().find(c => c.i === owner.id && !c.dead && c.state === stateId);
    return person ? personAccount(person) : null;
  }
  if (owner.kind === "province") {
    const province = getWorldContext().pack.provinces?.[owner.id];
    return province?.i && !province.removed && province.state === stateId ? purseAccount(`province:${owner.id}`) : null;
  }
  const holding = liveHolding(owner.id);
  if (!holding || holding.stateId !== stateId) return null;
  if (holding.holderKind === "crown") return treasury(state);
  if (holding.holderKind === "commune") {
    const burg = holding.seatBurgId ? liveBurg(holding.seatBurgId) : undefined;
    if (burg) return burgAccount(burg);
  }
  if (holding.holderCharacterId !== undefined) {
    const person = people().find(c => c.i === holding.holderCharacterId && !c.dead);
    if (person) return personAccount(person);
  }
  return purseAccount(`holding:${holding.id}`);
}

function personAccount(person: { wealth?: number }): RightOwnerAccount {
  return {
    balance: person.wealth ?? 0,
    change: (delta, channel = "rights.owner") => {
      postCharacterCash(person, delta, channel, null);
    }
  };
}

/** Share of `cellId` a holding holds, in basis points (a contiguous block holds all of its cells). */
function holdingShareOfCell(holding: NobleHolding, cellId: number): number {
  if (holding.cellIds.includes(cellId)) return 10_000;
  return holding.shares?.find(s => s.cellId === cellId)?.basisPoints ?? 0;
}

/**
 * The lord of a cell's land: the holding other than the crown's with the largest share of it (lowest
 * id on a tie), or undefined when only the crown holds it.
 */
export function getLandLordHolding(stateId: number, cellId: number): NobleHolding | undefined {
  ensureHoldingsLedger();
  let best: NobleHolding | undefined;
  let bestShare = 0;
  for (const holding of getHoldingsLedger()) {
    if (holding.stateId !== stateId || holding.retiredYear !== undefined || holding.holderKind === "crown") continue;
    const share = holdingShareOfCell(holding, cellId);
    if (share > bestShare || (share === bestShare && share > 0 && best && holding.id < best.id)) {
      best = holding;
      bestShare = share;
    }
  }
  return best;
}

interface MineSite {
  stateId: number;
  cellId: number;
  /** The town the capital is compared with. */
  townId: number;
}

function mineSite(operation: MineOperation): MineSite | undefined {
  const { pack } = getWorldContext();
  const deposit = getMineralDeposits().find(d => d.i === operation.depositId);
  const cellId = deposit?.cell;
  if (cellId === undefined) return undefined;
  const stateId = pack.cells.state?.[cellId] || liveBurg(operation.burgId)?.state || 0;
  const cellTown = pack.cells.burg?.[cellId] ?? 0;
  const townId = liveBurg(cellTown) ? cellTown : (Markets.get(operation.marketId)?.centerBurgId ?? 0);
  return { stateId, cellId, townId };
}

/** Republics, unions and free territories hold rights through their towns; every other form through a ruler. */
function isCommuneForm(state: State): boolean {
  return state.form === "Republic" || state.form === "Union" || state.form === "Anarchy";
}

/** The default owner of a mine under the rules above, or undefined when the site has no state. */
export function getDefaultMineOwner(operation: MineOperation): RightOwner | undefined {
  const site = mineSite(operation);
  const state = site ? liveState(site.stateId) : undefined;
  if (!site || !state) return undefined;
  const town = liveBurg(site.townId);
  if (state.form === "Theocracy") return { kind: "church", id: state.i };
  if (isCommuneForm(state)) return town?.i && town.state === state.i ? { kind: "burg", id: town.i } : undefined;
  const capital = state.capital ? liveBurg(state.capital) : undefined;
  if (town && capital && town.i !== capital.i && (capital.population ?? 0) < (town.population ?? 0)) {
    const lord = getLandLordOwner(state.i, site.cellId);
    if (lord) return lord;
  }
  return { kind: "state", id: state.i };
}

/**
 * The lord of a cell's land as an owner: the largest holding other than the crown's, or, in a state
 * with no holding ledger (not a European regime), the lord of the cell's province. Undefined when
 * only the crown holds the land.
 */
export function getLandLordOwner(stateId: number, cellId: number): RightOwner | undefined {
  const lord = getLandLordHolding(stateId, cellId);
  if (lord) return { kind: "holding", id: lord.id };
  if (getHoldingsLedger().some(h => h.stateId === stateId && h.retiredYear === undefined)) return undefined;
  const provinceId = getWorldContext().pack.cells.province?.[cellId] ?? 0;
  const province = getWorldContext().pack.provinces?.[provinceId];
  return province?.i && !province.removed && province.state === stateId
    ? { kind: "province", id: province.i }
    : undefined;
}

/** The mine's state, for paying its owner. */
export function getMineStateId(operation: MineOperation): number {
  return mineSite(operation)?.stateId ?? 0;
}

/** The mine's owner, set from the default on first read. Undefined when no owner applies. */
export function getMineOwner(operation: MineOperation): RightOwner | undefined {
  if (!operation.owner) {
    const owner = getDefaultMineOwner(operation);
    if (owner) operation.owner = owner;
  }
  return operation.owner;
}

/** An editor assignment of the mine's rights. False when the owner does not exist in the mine's state. */
export function setMineOwner(operationId: number, owner: RightOwner): boolean {
  if (!owner || !RIGHT_OWNER_KINDS.includes(owner.kind)) return false;
  const operation = getMineOperations().find(o => o.i === operationId);
  if (!operation || !getRightOwnerAccount(owner, getMineStateId(operation))) return false;
  operation.owner = { kind: owner.kind, id: owner.id };
  return true;
}

/** Owners a mine can be given: its state, church, towns, people, live holdings and provinces. */
export function getMineOwnerOptions(operation: MineOperation): { owner: RightOwner; name: string }[] {
  return getRightOwnerOptions(getMineStateId(operation));
}

/** Owners a right in `stateId` can be given: its state, church, towns, people, live holdings and provinces. */
export function getRightOwnerOptions(stateId: number): { owner: RightOwner; name: string }[] {
  const { pack } = getWorldContext();
  const state = liveState(stateId);
  if (!state) return [];
  const options: { owner: RightOwner; name: string }[] = [{ owner: { kind: "state", id: state.i }, name: state.name }];
  options.push({ owner: { kind: "church", id: state.i }, name: state.name });
  for (const burg of pack.burgs)
    if (burg?.i && !burg.removed && burg.state === state.i)
      options.push({ owner: { kind: "burg", id: burg.i }, name: burg.name || `#${burg.i}` });
  for (const person of people())
    if (!person.dead && person.state === state.i)
      options.push({ owner: { kind: "private", id: person.i }, name: person.name || `#${person.i}` });
  ensureHoldingsLedger();
  for (const holding of getHoldingsLedger())
    if (holding.stateId === state.i && holding.retiredYear === undefined && holding.holderKind !== "crown")
      options.push({ owner: { kind: "holding", id: holding.id }, name: holding.seatName || `#${holding.id}` });
  for (const province of pack.provinces ?? [])
    if (province?.i && !province.removed && province.state === state.i)
      options.push({ owner: { kind: "province", id: province.i }, name: province.name || `#${province.i}` });
  return options;
}

/**
 * A town's mills and market are land rights of the lord of the manor (the lord's mill and market,
 * docs/plan/lords-domain.md §4.1): by default the lord of the town's cell. The capital's belong to
 * the ruler; a republic's, union's or free territory's to the town; a theocracy's, where no lord
 * holds the land, to its church; where only the crown holds the land, to the ruler.
 */
export function getDefaultTownRightOwner(burgId: number): RightOwner | undefined {
  const burg = liveBurg(burgId);
  const state = burg?.state ? liveState(burg.state) : undefined;
  if (!burg?.i || !state) return undefined;
  if (isCommuneForm(state)) return { kind: "burg", id: burg.i };
  if (state.capital !== burg.i) {
    const lord = burg.cell !== undefined ? getLandLordOwner(state.i, burg.cell) : undefined;
    // A theocracy without a holding ledger has no lay province lords: its church holds the rights.
    if (lord && !(state.form === "Theocracy" && lord.kind === "province")) return lord;
  }
  return state.form === "Theocracy" ? { kind: "church", id: state.i } : { kind: "state", id: state.i };
}

export type TownRightKind = "mill" | "market";

/**
 * The account of a town's lord: whoever holds its market right (the right as assigned, else the default by state
 * form, getDefaultTownRightOwner), read without fixing the default. A free town (no state) is its own lord: its
 * treasury (docs/plan/economy/orphaned-asset-attribution.md §2.2 note). Null when there is none.
 */
export function getTownLordAccount(burgId: number): RightOwnerAccount | null {
  const burg = liveBurg(burgId);
  if (!burg) return null;
  const stateId = burg.state ?? 0;
  if (!stateId)
    return {
      balance: burg.treasury ?? 0,
      change: (delta, channel = "rights.owner") => {
        postBurgCash(burg, delta, channel, null);
      }
    };
  const rights = getEconomySlice()?.townRights as Record<string, RightOwner> | undefined;
  const assigned =
    rights && typeof rights === "object" && !Array.isArray(rights) ? rights[`market:${burgId}`] : undefined;
  const owner = assigned ?? getDefaultTownRightOwner(burgId);
  return owner ? getRightOwnerAccount(owner, stateId) : null;
}

function getTownRights(): Record<string, RightOwner> {
  const slice = getEconomySlice();
  if (!slice) return {};
  const existing = slice.townRights;
  if (existing && typeof existing === "object" && !Array.isArray(existing))
    return existing as Record<string, RightOwner>;
  const rights: Record<string, RightOwner> = {};
  slice.townRights = rights;
  return rights;
}

/** The owner of a town's mills or market, set from the default on first read. */
export function getTownRightOwner(kind: TownRightKind, burgId: number): RightOwner | undefined {
  const rights = getTownRights();
  const key = `${kind}:${burgId}`;
  if (!rights[key]) {
    const owner = getDefaultTownRightOwner(burgId);
    if (owner) rights[key] = owner;
  }
  return rights[key];
}

/** The account a town's mill or market right pays into, or null when its owner is gone. */
export function getTownRightAccount(kind: TownRightKind, burgId: number): RightOwnerAccount | null {
  const owner = getTownRightOwner(kind, burgId);
  const stateId = liveBurg(burgId)?.state ?? 0;
  return owner && stateId ? getRightOwnerAccount(owner, stateId) : null;
}

/** An editor assignment of a town's mill or market right. False when the owner does not exist in its state. */
export function setTownRightOwner(kind: TownRightKind, burgId: number, owner: RightOwner): boolean {
  if (!owner || !RIGHT_OWNER_KINDS.includes(owner.kind)) return false;
  const stateId = liveBurg(burgId)?.state ?? 0;
  if (!stateId || !getRightOwnerAccount(owner, stateId)) return false;
  getTownRights()[`${kind}:${burgId}`] = { kind: owner.kind, id: owner.id };
  return true;
}
