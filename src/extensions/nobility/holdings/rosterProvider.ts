import type { RolePurpose } from "@/extensions/characters/roster/presetTypes";
import { putOrganization, putRole } from "@/extensions/characters/roster/runtime";
import type { RosterRole, WorldRoster } from "@/extensions/characters/roster/types";
import { analyzeFrontiers, getProvinceThreats } from "@/extensions/hostCore";
import { CENTRAL_OFFICES, resolveProvinceLordTitle, resolveRulerTitle } from "@/extensions/nobility/data/titleTable";
import { getCurrentYear, getHoldingsLedger, getWorldContext } from "@/extensions/nobility/nobilityContext";
import { regimeForState } from "./assignGaelicHoldings";
import { ensureHoldingsLedger, refreshStateHoldings } from "./ledgerRefresh";
import { gaelicTitles } from "./titles";
import type { FeudalRegime, NobleHolding } from "./types";

export function buildNobilityRoster(roster: WorldRoster): void {
  const world = getWorldContext(),
    pack = world.pack;
  const frontiers = analyzeFrontiers(pack, getCurrentYear());
  for (const holding of getHoldingsLedger())
    if (holding.retiredYear !== undefined) {
      const org = roster.organizations.find(o => o.id === `holding:${holding.id}`);
      if (org) org.archived = true;
    }
  for (const state of pack.states) {
    if (!state.i || state.removed) continue;
    const court = `state:${state.i}:court`;
    const role = (
      id: string,
      name: string,
      count: number,
      skill: RosterRole["primarySkill"],
      organizationId = court,
      entityType: RosterRole["entityType"] = "state",
      entityId = state.i,
      landed = false,
      femaleName = name,
      hereditary = false,
      purposes: RolePurpose[] = [id.endsWith(":ruler") ? "headOfState" : "centralExecutive"],
      majorLord = false
    ) =>
      putRole(roster, {
        id,
        organizationId,
        name,
        femaleName,
        count,
        primarySkill: skill,
        entityType,
        entityId,
        landed,
        hereditary,
        reason: "Government, population and territorial institutions",
        purposes,
        majorLord,
        roleClass: id.endsWith(":ruler") ? "ruler" : landed ? "province_lord" : "central_officer"
      });
    if (state.form !== "Anarchy")
      role(
        `${court}:ruler`,
        resolveRulerTitle(state, "male"),
        1,
        "diplomacy",
        court,
        "state",
        state.i,
        true,
        resolveRulerTitle(state, "female"),
        state.form === "Monarchy"
      );
    for (const office of state.form === "Anarchy" ? [] : CENTRAL_OFFICES)
      role(`${court}:${office.title}`, office.title, 1, office.primarySkill ?? "stewardship");
    const regime = regimeForState(state);
    if (regime) {
      refreshStateHoldings(state, frontiers.get(state.i));
      for (const holding of getHoldingsLedger().filter(h => h.stateId === state.i && h.retiredYear === undefined)) {
        upsertHoldingRosterEntry(roster, state.i, regime, holding);
      }
    } else {
      const threats = getProvinceThreats(pack, frontiers.get(state.i) ?? []);
      const provinces = pack.provinces.filter(p => p?.i && !p.removed && p.state === state.i);
      for (const province of provinces) {
        if (!regime && !threats.has(province.i)) continue;
        const id = `province:${province.i}`;
        putOrganization(roster, {
          id,
          name: province.name,
          kind: "territory",
          stateId: state.i,
          parentId: `state:${state.i}`,
          burgId: province.burg
        });
        const appointed = [
          "englishHonour",
          "nordicOfficer",
          "hungarianCounty",
          "urbanCommunal",
          "italianCommunal"
        ].includes(regime ?? "");
        const name =
          regime === "englishHonour"
            ? "Sheriff"
            : regime === "nordicOfficer"
              ? "Sysselman"
              : regime === "hungarianCounty"
                ? "Ispan"
                : appointed
                  ? "Rector"
                  : resolveProvinceLordTitle(province, "male");
        role(
          `${id}:governor`,
          name,
          1,
          "stewardship",
          id,
          "province",
          province.i,
          !appointed,
          appointed ? name : resolveProvinceLordTitle(province, "female"),
          !appointed,
          ["territorialAdministrator"]
        );
      }
    }
    const army = `state:${state.i}:military`;
    putOrganization(roster, {
      id: army,
      name: `${state.name} Military`,
      kind: "military",
      stateId: state.i,
      parentId: `state:${state.i}`
    });
    for (const regiment of state.military ?? []) {
      upsertRegimentRosterEntry(roster, state.i, regiment, pack.cells?.burg?.[regiment.cell]);
    }
    const household = `state:${state.i}:household`;
    putOrganization(roster, {
      id: household,
      name: `${state.name} Household`,
      kind: "household",
      stateId: state.i,
      parentId: court,
      burgId: state.capital
    });
    role(
      `${household}:knights`,
      "Household Knight",
      Math.max(3, Math.round(((state.rural ?? 0) + (state.urban ?? 0)) / 150)),
      "martial",
      household,
      "state",
      state.i,
      false,
      "Household Knight",
      false,
      ["member"]
    );
  }
}

function upsertHoldingRosterEntry(
  roster: WorldRoster,
  stateId: number,
  regime: FeudalRegime | null,
  holding: NobleHolding,
  options?: { skipIfRoleExists?: boolean }
): void {
  const names =
    regime === "gaelicProvincial" ? (gaelicTitles(holding) ?? holdingTitles(holding)) : holdingTitles(holding);
  if (!names) return;
  const id = `holding:${holding.id}`;
  const existingRole = roster.roles.find(r => r.entityType === "holding" && r.entityId === holding.id);
  if (options?.skipIfRoleExists && existingRole) {
    const org = roster.organizations.find(o => o.id === existingRole.organizationId);
    if (org) org.archived = false;
    return;
  }
  putOrganization(roster, {
    id,
    name: holding.seatName || `Holding ${holding.id}`,
    kind: "territory",
    stateId,
    parentId: `state:${stateId}`,
    burgId: holding.seatBurgId
  });
  const r = putRole(roster, {
    id: `${id}:holder`,
    organizationId: id,
    name: regime === "englishHonour" && holding.dignity === "count" ? "Earl" : names.male,
    femaleName: names.female,
    count: 1,
    primarySkill: holding.office === "sheriff" ? "stewardship" : "martial",
    entityType: "holding",
    entityId: holding.id,
    landed: holding.cellIds.length > 0 || !!holding.shares?.length,
    hereditary: holding.hereditary,
    reason: "Government, population and territorial institutions",
    purposes:
      holding.office === "bishopTemporal"
        ? ["bishop"]
        : holding.office === "abbotTemporal"
          ? ["abbot"]
          : holding.office === "orderMaster"
            ? ["orderMaster"]
            : [
                  "sheriff",
                  "bailli",
                  "seneschal",
                  "sysselman",
                  "ispan",
                  "podesta",
                  "consuls",
                  "mayor",
                  "castellan",
                  "burgrave"
                ].includes(holding.office)
              ? ["territorialAdministrator"]
              : ["secularLord"],
    majorLord: !!holding.dignity && !["banneret", "knight"].includes(holding.dignity),
    roleClass: holding.cellIds.length > 0 || holding.shares?.length ? "province_lord" : "central_officer"
  });
  if (holding.holderCharacterId !== undefined) {
    const old = roster.slots.find(s => s.characterId === holding.holderCharacterId);
    if (old) {
      old.roleId = r.id;
      old.organizationId = id;
    }
  }
}

/**
 * Synchronizes active holdings from the nobility ledger into `WorldRoster` without
 * disturbing existing reference seats or character funding in `master-20261022-v1`.
 */
export function syncNobilityHoldingsToRoster(roster: WorldRoster, stateId?: number): void {
  ensureHoldingsLedger();
  const pack = getWorldContext().pack;
  if (!Array.isArray(pack.states)) return;
  const ledger = getHoldingsLedger();
  const orgIds = new Set(roster.organizations.map(o => o.id));
  const targetStates = stateId !== undefined ? [pack.states[stateId]].filter(Boolean) : pack.states;
  const targetStateIds = new Set(targetStates.filter(s => s?.i && !s.removed).map(s => s.i));

  for (const holding of ledger) {
    if (holding.retiredYear === undefined || !targetStateIds.has(holding.stateId)) continue;
    const org = roster.organizations.find(o => o.id === `holding:${holding.id}`);
    if (!org) continue;
    const hasLivingReferenceSlot = roster.slots.some(
      s => s.organizationId === org.id && s.referenceId !== undefined && s.deathYear === undefined
    );
    if (!hasLivingReferenceSlot) org.archived = true;
  }

  for (const state of targetStates) {
    if (!state?.i || state.removed) continue;
    if (!orgIds.has(`state:${state.i}`)) continue;
    const regime = regimeForState(state);
    for (const holding of ledger) {
      if (holding.stateId !== state.i || holding.retiredYear !== undefined) continue;
      upsertHoldingRosterEntry(roster, state.i, regime, holding, { skipIfRoleExists: true });
    }
  }
}

interface RegimentInput {
  i: number;
  name?: string;
  n?: boolean | number;
  a?: number;
  u?: Record<string, number>;
  cell: number;
}

function upsertRegimentRosterEntry(
  roster: WorldRoster,
  stateId: number,
  regiment: RegimentInput,
  burgId: number | undefined
): void {
  const army = `state:${stateId}:military`;
  const strength = Math.max(
    0,
    Math.floor(regiment.a ?? Object.values(regiment.u ?? {}).reduce((sum, n) => sum + n, 0))
  );
  const id = `${army}:regiment:${regiment.i}`;
  putOrganization(roster, {
    id,
    name: regiment.name || `Regiment ${regiment.i}`,
    kind: "military",
    formation: regiment.n ? "sea" : "land",
    stateId,
    parentId: army,
    burgId
  });
  if (strength > 0) {
    const command = putRole(roster, {
      id: `${id}:commander`,
      organizationId: id,
      name: regiment.n ? "Admiral" : strength < 80 ? "Captain" : "Commander",
      femaleName: regiment.n ? "Admiral" : strength < 80 ? "Captain" : "Commander",
      count: 1,
      primarySkill: "martial",
      entityType: "state",
      entityId: stateId,
      landed: false,
      hereditary: false,
      reason: "Government, population and territorial institutions",
      purposes: ["unitCommander"],
      majorLord: false,
      roleClass: "commander",
      regimentId: regiment.i
    });
    command.count = 1;
    command.regimentId = regiment.i;
    command.roleClass = "commander";
    command.purposes = ["unitCommander"];
  } else {
    const commander = roster.roles.find(r => r.id === `${id}:commander`);
    if (commander) commander.count = 0;
  }
  const soldierName = regiment.n ? "Sailor" : "Soldier";
  const soldierCount = Math.max(0, strength - (strength > 0 ? 1 : 0));
  const soldiers = putRole(roster, {
    id: `${id}:soldiers`,
    organizationId: id,
    name: soldierName,
    femaleName: soldierName,
    count: soldierCount,
    primarySkill: "prowess",
    entityType: "state",
    entityId: stateId,
    landed: false,
    hereditary: false,
    reason: "Government, population and territorial institutions",
    purposes: ["militaryMember"],
    majorLord: false,
    roleClass: "ordinary"
  });
  soldiers.count = soldierCount;
  soldiers.roleClass = "ordinary";
  soldiers.purposes = ["militaryMember"];
  soldiers.characterRole = {
    source: "characters",
    kind: "militaryMember",
    entityType: "state",
    entityId: stateId,
    organizationId: regiment.i,
    label: soldiers.name
  };
}

/**
 * Registers garrison regiments on demand in `WorldRoster` (including reference worlds)
 * without overwriting existing reference-profile regiment organizations or seats.
 */
export function syncStateRegimentsToRoster(roster: WorldRoster, stateId: number, regimentIds: readonly number[]): void {
  if (!regimentIds.length) return;
  const pack = getWorldContext().pack;
  const state = pack.states?.[stateId];
  if (!state || state.removed) return;
  const stateOrgId = `state:${stateId}`;
  if (!roster.organizations.some(o => o.id === stateOrgId)) return;

  const armyId = `${stateOrgId}:military`;
  if (!roster.organizations.some(o => o.id === armyId)) {
    putOrganization(roster, {
      id: armyId,
      name: `${state.name} Military`,
      kind: "military",
      stateId,
      parentId: stateOrgId
    });
  }
  const wanted = new Set(regimentIds);
  for (const regiment of state.military ?? []) {
    if (!wanted.has(regiment.i)) continue;
    const militaryId = `${armyId}:regiment:${regiment.i}`;
    const referenceId = `${stateOrgId}:regiment:${regiment.i}`;
    if (roster.organizations.some(o => o.id === militaryId || o.id === referenceId)) continue;
    upsertRegimentRosterEntry(roster, stateId, regiment, pack.cells?.burg?.[regiment.cell]);
  }
}

function holdingTitles(h: NobleHolding): { male: string; female: string } | null {
  const office: Record<string, string> = {
    sheriff: "Sheriff",
    sysselman: "Sysselman",
    ispan: "Ispan",
    podesta: "Podesta",
    consuls: "Consul",
    castellan: "Castellan",
    burgrave: "Burgrave",
    orderMaster: "Order Master",
    bishopTemporal: "Bishop",
    abbotTemporal: "Abbot",
    borderCommand: "Margrave",
    ban: "Ban",
    adelantado: "Adelantado",
    bailli: "Bailli",
    seneschal: "Seneschal",
    mayor: "Mayor",
    capitanoPopolo: "Capitano del Popolo",
    mormaer: "Mormaer",
    thane: "Thane"
  };
  if (h.holderKind === "crown" || h.holderKind === "odal" || h.holderKind === "kindred") return null;
  if (h.office !== "none" && office[h.office])
    return { male: office[h.office], female: h.office === "abbotTemporal" ? "Abbess" : office[h.office] };
  const dignity: Record<string, [string, string]> = {
    duke: ["Duke", "Duchess"],
    count: ["Count", "Countess"],
    earl: ["Earl", "Countess"],
    viscount: ["Viscount", "Viscountess"],
    baron: ["Baron", "Baroness"],
    banneret: ["Knight Banneret", "Knight Banneret"],
    landgrave: ["Landgrave", "Landgravine"],
    jarl: ["Jarl", "Jarl"],
    knight: ["Knight", "Dame"],
    magnate: ["Magnate", "Magnate"]
  };
  const names = h.dignity && dignity[h.dignity];
  return names ? { male: names[0], female: names[1] } : null;
}
