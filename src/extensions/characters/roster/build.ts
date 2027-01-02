import { getApi, getCharacters, getWorldContext } from "@/extensions/characters/charactersContext";
import { prepareRosterFinance } from "@/extensions/characters/financialLifecycle";
import { readReference } from "@/extensions/characters/reference/model";
import { attachReferenceRoster } from "@/extensions/characters/reference/roster";
import { ensureRoster, migrateCharacters, putOrganization, putRole, synchronizeTitle } from "./runtime";
import type { RosterRole, WorldRoster } from "./types";

const providers = new Set<(roster: WorldRoster) => void>();
const referenceSyncProviders = new Set<(roster: WorldRoster) => void>();
export function registerRosterProvider(provider: (roster: WorldRoster) => void): () => void {
  providers.add(provider);
  return () => providers.delete(provider);
}
export function registerReferenceRosterSync(provider: (roster: WorldRoster) => void): () => void {
  referenceSyncProviders.add(provider);
  return () => referenceSyncProviders.delete(provider);
}
/**
 * The painters' places the economy keeps at the courts (courtPainters.ts): the roster fills them, and once a patron
 * who loves pictures is gone, fills none anew.
 */
function seatCourtPainters(roster: WorldRoster): void {
  const record = getApi().simulationContext.extensions.economy?.courtPainters as { states?: unknown } | undefined;
  const seated = new Set(Array.isArray(record?.states) ? (record.states as number[]) : []);
  for (const state of getWorldContext().pack.states) {
    if (!state.i || state.removed) continue;
    const id = `state:${state.i}:court:painter`;
    const wanted = seated.has(state.i);
    if (!wanted && !roster.roles.some(role => role.id === id)) continue;
    const role = putRole(roster, {
      id,
      organizationId: `state:${state.i}:court`,
      name: "Court Painter",
      count: 1,
      reason: "Painter in the ruler's pay",
      purposes: ["member"],
      occupation: "painting",
      roleClass: "ordinary",
      primarySkill: "artistry",
      entityType: "state",
      entityId: state.i,
      landed: false,
      hereditary: false,
      characterRole: {
        source: "economy",
        kind: "courtPainter",
        entityType: "state",
        entityId: state.i,
        label: "Court Painter"
      }
    });
    role.simulate = wanted;
    role.generateSuccessors = wanted;
  }
}
export function buildWorldRoster(): WorldRoster {
  const roster = ensureRoster();
  const world = getWorldContext(),
    pack = world.pack;
  // The dialog can mount before core generation has populated world collections.
  if (!Array.isArray(pack.states) || !Array.isArray(pack.burgs)) return roster;
  const states = new Set(pack.states.filter(s => s.i && !s.removed).map(s => s.i));
  for (const o of roster.organizations) if (o.stateId && !states.has(o.stateId)) o.archived = true;
  for (const state of pack.states) {
    if (!state.i || state.removed) continue;
    const root = `state:${state.i}`;
    putOrganization(roster, { id: root, name: state.name, stateId: state.i, kind: "government", polity: state.form });
    putOrganization(roster, {
      id: `${root}:court`,
      name: `${state.name} Court`,
      kind: "government",
      stateId: state.i,
      parentId: root,
      burgId: state.capital
    });
  }
  for (const burg of pack.burgs) {
    if (!burg?.i || burg.removed) continue;
    const stateId = burg.state ?? 0;
    const id = `burg:${burg.i}`;
    putOrganization(roster, {
      id,
      name: burg.name || `Burg ${burg.i}`,
      kind: "settlement",
      stateId,
      parentId: states.has(stateId) ? `state:${stateId}` : undefined,
      burgId: burg.i
    });
    const people = (burg.population ?? 0) * (world.populationRate || 1000) * (world.urbanization || 1);
    const role = (key: string, name: string, skill: RosterRole["primarySkill"], count = 1) =>
      putRole(roster, {
        id: `${id}:${key}`,
        organizationId: id,
        name,
        count,
        reason: "Settlement administration",
        purposes: [
          key === "mayor"
            ? "urbanExecutive"
            : key === "castellan"
              ? "castellan"
              : key === "council"
                ? "urbanCouncil"
                : "urbanClergyLead"
        ],
        unresolved: key === "clergy",
        roleClass: "central_officer",
        primarySkill: skill,
        entityType: "burg",
        entityId: burg.i!,
        landed: false,
        hereditary: false
      });
    if (people >= 1000) role("mayor", "Mayor", "stewardship");
    if (burg.citadel || burg.walls) role("castellan", "Castellan", "martial");
    if (people >= 5000 || burg.capital) role("council", "Councilor", "diplomacy", 6);
    if (burg.temple) role("clergy", "Cleric", "learning");
  }
  // Economic organizations remain usable before individual staff have been detailed.
  const economy = pack as unknown as {
    markets?: { i: number; centerBurgId: number; managerCharacterId?: number }[];
    merchantOrganizations?: { i: number; name: string; homeStateId: number; homeBurgId: number }[];
  };
  for (const market of economy.markets ?? []) {
    const burg = pack.burgs[market.centerBurgId];
    if (!burg || burg.removed) continue;
    const id = `market:${market.i}`;
    putOrganization(roster, {
      id,
      name: `${burg.name} Market`,
      kind: "market",
      stateId: burg.state ?? 0,
      parentId: `burg:${burg.i}`,
      burgId: burg.i
    });
    for (const name of ["Market Manager", "Merchant"])
      putRole(roster, {
        id: `${id}:${name}`,
        organizationId: id,
        name,
        count: name === "Merchant" ? 2 : 1,
        reason: "Market administration and trade",
        purposes: [name === "Market Manager" ? "marketHead" : "marketMerchant"],
        roleClass: "merchant",
        primarySkill: "stewardship",
        entityType: "burg",
        entityId: burg.i!,
        landed: false,
        hereditary: false,
        characterRole: {
          source: "economy",
          kind: name === "Market Manager" ? "marketManager" : "marketRivalMerchant",
          entityType: "market",
          entityId: market.i,
          label: name
        }
      });
  }
  for (const company of economy.merchantOrganizations ?? []) {
    const id = `company:${company.i}`;
    putOrganization(roster, {
      id,
      name: company.name,
      kind: "company",
      stateId: company.homeStateId,
      parentId: `burg:${company.homeBurgId}`,
      burgId: company.homeBurgId
    });
    for (const name of ["Company Head", "Secretary", "Bodyguard"])
      putRole(roster, {
        id: `${id}:${name}`,
        organizationId: id,
        name,
        count: 1,
        reason: "Merchant organization staffing",
        purposes: [name === "Company Head" ? "companyHead" : "companyOfficer"],
        roleClass: "merchant",
        primarySkill: name === "Bodyguard" ? "prowess" : "stewardship",
        entityType: "burg",
        entityId: company.homeBurgId,
        landed: false,
        hereditary: false,
        characterRole: {
          source: "economy",
          kind:
            name === "Company Head"
              ? "merchantOrganizationHead"
              : name === "Secretary"
                ? "merchantOrganizationSecretary"
                : "merchantOrganizationBodyguard",
          entityType: "burg",
          entityId: company.homeBurgId,
          organizationId: company.i,
          label: name
        }
      });
  }
  const guilds = getApi().simulationContext.extensions.economy?.guildKnowledgeStocks;
  if (Array.isArray(guilds))
    for (const record of guilds) {
      if (!record || typeof record !== "object") continue;
      const entry = record as { burgId: number; domain: string; stock: number; masterSeat?: boolean };
      const burg = pack.burgs[entry.burgId];
      if (!burg || burg.removed || entry.stock <= 0) continue;
      const id = `guild:${entry.burgId}:${entry.domain}`;
      putOrganization(roster, {
        id,
        name: `${burg.name} ${entry.domain} Guild`,
        kind: "guild",
        stateId: burg.state ?? 0,
        parentId: `burg:${burg.i}`,
        burgId: burg.i
      });
      for (const [name, count] of [
        ["Guild Master", 1],
        ["Guild Apprentice", 2]
      ] as const) {
        const rosterRole = putRole(roster, {
          id: `${id}:${name}`,
          organizationId: id,
          name,
          count,
          reason: "Active craft guild",
          purposes: [name === "Guild Master" ? "guildHead" : "member"],
          occupation: entry.domain,
          roleClass: "ordinary",
          primarySkill: "engineering",
          entityType: "burg",
          entityId: burg.i!,
          landed: false,
          hereditary: false,
          characterRole: {
            source: "economy",
            kind: name === "Guild Master" ? "guildMaster" : "guildApprentice",
            entityType: "burg",
            entityId: burg.i!,
            label: name,
            domain: entry.domain
          }
        });
        // The economy seats a master where the trade's workshops keep one (guildMasterSeat byWorkshop,
        // docs/plan/guild-master-workshop.md): the roster then fills the seat with a person.
        if (name === "Guild Master" && entry.masterSeat !== undefined) {
          rosterRole.simulate = entry.masterSeat;
          rosterRole.generateSuccessors = entry.masterSeat;
        }
      }
    }
  seatCourtPainters(roster);
  const reference = readReference(getApi().simulationContext);
  if (!reference) for (const provider of providers) provider(roster);
  if (reference) {
    attachReferenceRoster(roster, getApi());
    for (const sync of referenceSyncProviders) sync(roster);
  }
  migrateCharacters(roster);
  // Repair previously generated memo sheets that were missing their appointed offices.
  const people = new Map(getCharacters().map(character => [character.i, character]));
  for (const slot of roster.slots) {
    const character = people.get(slot.characterId ?? -1);
    if (character) synchronizeTitle(roster, slot, character);
  }
  prepareRosterFinance(roster);
  return roster;
}
