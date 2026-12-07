import { titleEnd } from "../titleEndReasons";
/**
 * The people around Tools' rebuild of the towns, States or provinces (docs/plan/economy/regeneration-balance.md §16.4),
 * as the user's setting says:
 *
 * - repoint: everyone stays. Where a person is (State, nationality, birthplace, home, location) follows the old
 *   place's `territory`; what a person holds (titles, roles, seats) follows the `successor`, and a title with none
 *   becomes a past title. The roster's ids that name a State, town or province (`state:<id>…`, `burg:<id>…`,
 *   `province:<id>…`: organizations, roles, seats, appointments, links) are rewritten together, so the seats made
 *   later cannot take an id already used; an organization with no successor is closed (archived) under a `former`
 *   prefix.
 * - initialize: the people, dynasties and roster are made again as a new map makes them. The player character stays,
 *   re-pointed, its titles moved to past titles: the seats they named are made again.
 *
 * Handlers registered by other extensions (Nobility) run before the roster is built again, since the roster's
 * providers read their records (registerSettlementRebuildHandler).
 */

import {
  clearDynasties,
  getApi,
  getCharacters,
  getWorldContext,
  replaceCharacters
} from "@/extensions/characters/charactersContext";
import type { Character, TitleHolding } from "@/extensions/characters/characterTypes";
import { playerCharacterStore } from "@/extensions/characters/state/playerCharacterStore";
import { mapSettlementId, type SettlementIdMap } from "@/simulation/settlementRebuild";
import { buildWorldRoster } from "./build";
import { clockYear, readRoster } from "./runtime";
import type { WorldRoster } from "./types";

export type PeopleRebuildMode = "initialize" | "repoint";

/** Runs before the roster is built again; may return what to run after it. */
type Handler = (mode: PeopleRebuildMode, ids: SettlementIdMap) => (() => void) | undefined;
const handlers = new Set<Handler>();

/** Runs `handler` before the roster is built again in a rebuild (Nobility's records). */
export function registerSettlementRebuildHandler(handler: Handler): () => void {
  handlers.add(handler);
  return () => handlers.delete(handler);
}

const PLACE_ID = /^(state|burg|province):(\d+)(?=:|$)/;
const KINDS = { state: "states", burg: "burgs", province: "provinces" } as const;
/** Fields whose text is prose, never an id. */
const PROSE_FIELDS = new Set(["name", "femaleName", "notes", "message", "reason", "label", "title"]);

const linksOf = (ids: SettlementIdMap, kind: keyof typeof KINDS) => ids[KINDS[kind]];

/** The old place's place now, by kind; 0 when none. */
const territoryOf = (ids: SettlementIdMap, kind: keyof typeof KINDS, id: number | undefined | null) =>
  mapSettlementId(linksOf(ids, kind).territory, id);
const successorOf = (ids: SettlementIdMap, kind: keyof typeof KINDS, id: number | undefined | null) =>
  mapSettlementId(linksOf(ids, kind).successor, id);

/** The past-title form of a title ending now. */
function endTitle(title: TitleHolding, year: number): TitleHolding {
  return { ...title, endYear: title.endYear ?? year, ...(title.reason ? {} : titleEnd("settlementsRebuilt")) };
}

function repointCharacter(character: Character, ids: SettlementIdMap, year: number): void {
  character.state = territoryOf(ids, "state", character.state);
  if (character.birthStateId) character.birthStateId = territoryOf(ids, "state", character.birthStateId);
  if (character.nationalityStateId)
    character.nationalityStateId = territoryOf(ids, "state", character.nationalityStateId);
  if (character.location) character.location = territoryOf(ids, "burg", character.location) || undefined;
  const origin = character.backstory?.origin;
  if (origin) {
    origin.birthStateId = territoryOf(ids, "state", origin.birthStateId);
    if (origin.birthBurgId) origin.birthBurgId = territoryOf(ids, "burg", origin.birthBurgId) || undefined;
    if (origin.homeBurgId) origin.homeBurgId = territoryOf(ids, "burg", origin.homeBurgId) || undefined;
    if (origin.birthProvinceId)
      origin.birthProvinceId = territoryOf(ids, "province", origin.birthProvinceId) || undefined;
  }
  const titles: TitleHolding[] = [];
  for (const title of character.titles ?? []) {
    if (title.entityType === "holding") {
      titles.push(title);
      continue;
    }
    const now = successorOf(ids, title.entityType, title.entityId);
    if (now) titles.push({ ...title, entityId: now });
    else character.pastTitles = [...(character.pastTitles ?? []), endTitle(title, year)];
  }
  character.titles = titles;
  if (character.roles)
    character.roles = character.roles.flatMap(role => {
      if (role.entityType === "market" || role.endYear !== undefined) return [role];
      const now = successorOf(ids, role.entityType, role.entityId);
      return now ? [{ ...role, entityId: now }] : [];
    });
  if (character.affinities) {
    const affinities: Record<number, number> = {};
    for (const [stateId, value] of Object.entries(character.affinities)) {
      const now = successorOf(ids, "state", Number(stateId));
      if (now) affinities[now] = value;
    }
    character.affinities = affinities;
  }
}

/**
 * Rewrites the roster's place ids. Returns the id rewrite, for the records outside the roster that hold a seat id
 * (a person's `rosterSlotId`, a holding's `holderSlotId`).
 */
function repointRoster(roster: WorldRoster, ids: SettlementIdMap, year: number): (id: string) => string {
  const formers = roster.organizations.filter(o => o.id.startsWith("former")).length;
  const prefix = `former${formers + 1}:`;
  const rewrite = (id: string): string => {
    const match = PLACE_ID.exec(id);
    if (!match) return id;
    const kind = match[1] as keyof typeof KINDS;
    const now = successorOf(ids, kind, Number(match[2]));
    return now ? `${kind}:${now}${id.slice(match[0].length)}` : `${prefix}${id}`;
  };
  const walk = (value: unknown): unknown => {
    if (typeof value === "string") return rewrite(value);
    if (Array.isArray(value)) return value.map(walk);
    if (!value || typeof value !== "object") return value;
    const out: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(value))
      out[rewrite(key)] = PROSE_FIELDS.has(key) && typeof field === "string" ? field : walk(field);
    return out;
  };
  const closed = new Set<string>();
  for (const organization of roster.organizations) {
    const id = rewrite(organization.id);
    if (id.startsWith(prefix)) {
      closed.add(id);
      organization.archived = true;
    } else {
      organization.stateId = territoryOf(ids, "state", organization.stateId);
      if (organization.burgId) organization.burgId = territoryOf(ids, "burg", organization.burgId) || undefined;
      if (organization.activityStateIds)
        organization.activityStateIds = organization.activityStateIds
          .map(stateId => territoryOf(ids, "state", stateId))
          .filter(Boolean);
    }
  }
  for (const role of roster.roles) {
    if (closed.has(rewrite(role.organizationId)) || role.entityType === "holding") continue;
    role.entityId = successorOf(ids, role.entityType, role.entityId) || role.entityId;
  }
  for (const slot of roster.slots)
    if (slot.location?.burgId) slot.location.burgId = territoryOf(ids, "burg", slot.location.burgId) || undefined;
  const fields = ["organizations", "roles", "slots", "appointments", "family", "links", "presetPlans", "patronage"];
  const record = roster as unknown as Record<string, unknown>;
  for (const field of fields) if (record[field] !== undefined) record[field] = walk(record[field]);
  // The seats of a closed organization end today.
  for (const appointment of roster.appointments)
    if (appointment.endYear === undefined && appointment.roleId.startsWith(prefix)) appointment.endYear = year;
  return rewrite;
}

function repointDynastiesAndTravel(ids: SettlementIdMap): void {
  for (const dynasty of getWorldContext().pack.dynasties ?? []) {
    if (dynasty.stateId) dynasty.stateId = territoryOf(ids, "state", dynasty.stateId) || undefined;
    if (dynasty.founderBurgId) dynasty.founderBurgId = territoryOf(ids, "burg", dynasty.founderBurgId) || undefined;
  }
  const travel = playerCharacterStore.getState().pendingTravel;
  if (travel) {
    const destination = territoryOf(ids, "burg", travel.destinationBurgId);
    playerCharacterStore
      .getState()
      .setPendingTravel(destination ? { ...travel, destinationBurgId: destination } : null);
  }
}

/** Repoints or initializes the people (the module comment). Returns how many people were removed. */
export function rebuildPeople(mode: PeopleRebuildMode, ids: SettlementIdMap): { removed: number } {
  const year = clockYear();
  const playerId = playerCharacterStore.getState().playerCharacterId;
  let removed = 0;
  const afterRoster: ((() => void) | undefined)[] = [];
  if (mode === "repoint") {
    const roster = readRoster();
    const rewrite = roster ? repointRoster(roster, ids, year) : (id: string) => id;
    for (const character of getCharacters()) {
      repointCharacter(character, ids, year);
      if (character.rosterSlotId) character.rosterSlotId = rewrite(character.rosterSlotId);
    }
    repointDynastiesAndTravel(ids);
    for (const handler of handlers) afterRoster.push(handler(mode, ids));
  } else {
    const characters = getCharacters();
    const player = characters.find(character => character.i === playerId && !character.dead);
    for (const character of characters) {
      if (character === player) continue;
      // Leaving the world: open roles end, kit goes with them (the economy took their money and belongings).
      for (const role of character.roles ?? []) role.endYear ??= year;
      character.loadout = undefined;
      character.kit = {};
      // Already empty when Economy is on (its clearing took them through the ledgers); off, they are no one's goods.
      if (Object.values(character.inventory ?? {}).some(units => units > 0)) character.inventory = {};
      removed++;
    }
    if (player) {
      repointCharacter(player, ids, year);
      player.pastTitles = [...(player.pastTitles ?? []), ...(player.titles ?? []).map(t => endTitle(t, year))];
      player.titles = [];
      player.rosterSlotId = undefined;
      player.rosterMode = undefined;
    }
    // Off, their wealth is no one's money and leaves with them; on, the economy's clearing has emptied it.
    replaceCharacters(player ? [player] : [], true);
    clearDynasties();
    repointDynastiesAndTravel(ids);
    // ensureRoster() makes a new roster in buildWorldRoster() below.
    const slice = getApi().simulationContext?.extensions?.characters;
    if (slice) delete slice.roster;
    for (const handler of handlers) afterRoster.push(handler(mode, ids));
  }
  buildWorldRoster();
  for (const after of afterRoster) after?.();
  return { removed };
}
