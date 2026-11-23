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

import { getSimulationCharacters as getCharacters, hasCharactersContext } from "../../characters/charactersContext";
import type { Burg, State } from "../../hostTypes";
import { ensureHoldingsLedger } from "../../nobility/holdings/ledgerRefresh";
import type { NobleHolding } from "../../nobility/holdings/types";
import { getHoldingsLedger } from "../../nobility/nobilityContext";
import { getEconomySlice } from "../context/economyApi";
import { getMineOperations, getMineralDeposits, getWorldContext } from "../economyContext";
import { Markets } from "./markets-generator";
import type { MineOperation } from "./mineralResources";

import { RIGHT_OWNER_KINDS, type RightOwner } from "./rightsOwnershipTypes";

export { RIGHT_OWNER_KINDS, type RightOwner } from "./rightsOwnershipTypes";

export interface RightOwnerAccount {
  balance: number;
  change: (delta: number) => void;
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
    change: delta => {
      purses[key] = (purses[key] ?? 0) + delta;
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
  const treasury = (target: { treasury?: number }): RightOwnerAccount => ({
    balance: target.treasury ?? 0,
    change: delta => {
      target.treasury = (target.treasury ?? 0) + delta;
    }
  });
  if (owner.kind === "state") return owner.id === stateId ? treasury(state) : null;
  if (owner.kind === "church") {
    if (owner.id !== stateId) return null;
    const balances = state.departmentBalances;
    if (!balances) return treasury(state);
    return {
      balance: balances.ecclesiastica,
      change: delta => {
        balances.ecclesiastica += delta;
      }
    };
  }
  if (owner.kind === "burg") {
    const burg = liveBurg(owner.id);
    return burg && burg.state === stateId ? treasury(burg) : null;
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
    if (burg) return treasury(burg);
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
    change: delta => {
      person.wealth = (person.wealth ?? 0) + delta;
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

/** The default owner of a mine under the rules above, or undefined when the site has no state. */
export function getDefaultMineOwner(operation: MineOperation): RightOwner | undefined {
  const site = mineSite(operation);
  const state = site ? liveState(site.stateId) : undefined;
  if (!site || !state) return undefined;
  const town = liveBurg(site.townId);
  if (state.form === "Theocracy") return { kind: "church", id: state.i };
  if (state.form !== "Monarchy") return town?.i && town.state === state.i ? { kind: "burg", id: town.i } : undefined;
  const capital = state.capital ? liveBurg(state.capital) : undefined;
  if (town && capital && town.i !== capital.i && (capital.population ?? 0) < (town.population ?? 0)) {
    const lord = getLandLordHolding(state.i, site.cellId);
    if (lord) return { kind: "holding", id: lord.id };
    // A state without a holding ledger (not a European regime): the lord of the mine's province.
    const provinceId = getWorldContext().pack.cells.province?.[site.cellId] ?? 0;
    const province = getWorldContext().pack.provinces?.[provinceId];
    const ledgerCoversState = getHoldingsLedger().some(h => h.stateId === state.i && h.retiredYear === undefined);
    if (!ledgerCoversState && province?.i && !province.removed && province.state === state.i)
      return { kind: "province", id: province.i };
  }
  return { kind: "state", id: state.i };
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

/** Owners a mine can be given: its state, church, towns, people and live holdings. */
export function getMineOwnerOptions(operation: MineOperation): { owner: RightOwner; name: string }[] {
  const { pack } = getWorldContext();
  const state = liveState(getMineStateId(operation));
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
