/**
 * Ends a holding's lordship in the organizations-and-families roster.
 *
 * `getHoldingsLedger()` re-derives every holding's holder from the open `holding:<id>:holder`
 * appointment, so clearing `holderCharacterId` on the holding alone is undone on the next ledger
 * read. A confiscated, communal or defected holding must also close that appointment and leave the
 * role without seats, or the deposed lord keeps the title and the roster appoints a successor.
 */

import { getSimulationCharacters } from "@/extensions/characters/charactersContext";
import { invalidateRosterIndex, rosterSlotById } from "@/extensions/characters/roster/model";
import { readRoster, synchronizeTitle } from "@/extensions/characters/roster/runtime";
import type { NobleHolding } from "./types";

export function vacateHoldingHolder(holding: NobleHolding, year: number): void {
  holding.holderCharacterId = undefined;
  holding.holderSlotId = undefined;
  const roster = readRoster();
  if (!roster) return;
  const roleId = `holding:${holding.id}:holder`;
  const role = roster.roles.find(r => r.id === roleId);
  if (role) {
    role.count = 0;
    // Reference seats name ordinals below the count, which is now zero.
    delete role.referenceSeats;
  }
  for (const appointment of roster.appointments) {
    if (appointment.roleId !== roleId || appointment.endYear !== undefined) continue;
    appointment.endYear = Math.max(year, appointment.startYear);
    const slot = rosterSlotById(roster, appointment.slotId);
    const person =
      slot?.characterId === undefined ? undefined : getSimulationCharacters().find(c => c.i === slot.characterId);
    if (slot && person) synchronizeTitle(roster, slot, person);
  }
  invalidateRosterIndex(roster);
}
