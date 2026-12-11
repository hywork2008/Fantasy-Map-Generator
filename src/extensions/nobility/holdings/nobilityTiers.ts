import {
  type CountryGovernanceSummary,
  NOBILITY_TIER_ORDER,
  type NobilityRosterBridge,
  type NobilityTierBucket,
  type NobilityTierSummaryRow,
  type StateNobilityTiersSummary
} from "@/extensions/characters/roster/nobilityBridge";
import type { RosterRole, WorldRoster } from "@/extensions/characters/roster/types";
import { getHoldingsLedger, getWorldContext, hasNobilityContext } from "@/extensions/nobility/nobilityContext";
import { regimeForState } from "./assignGaelicHoldings";
import { syncNobilityHoldingsToRoster, syncStateRegimentsToRoster } from "./rosterProvider";
import type { FeudalRegime, NobleHolding } from "./types";

export const SECULAR_HIERARCHY_REGIMES = new Set<FeudalRegime>([
  "englishHonour",
  "frenchTerritorial",
  "germanImmediate",
  "italianFeudal",
  "iberianConcejo",
  "nordicOfficer",
  "hungarianCounty",
  "gaelicProvincial",
  "episcopal"
]);

const MEDIEVAL_PERIODS = new Set(["earlyMedieval", "highMedieval", "lateMedieval"]);

const MARGRAVE_OFFICES = new Set(["borderCommand", "ban", "adelantado"]);
const COUNT_DIGNITIES = new Set(["count", "earl", "jarl", "magnate"]);
const MINOR_OFFICES = new Set([
  "thane",
  "castellan",
  "bishopTemporal",
  "abbotTemporal",
  "orderMaster",
  "sheriff",
  "bailli",
  "seneschal",
  "ispan",
  "sysselman"
]);

export function hasNobilityHierarchy(input: {
  stateForm?: string;
  regime: FeudalRegime | null;
  hasSecularHolding: boolean;
  hasProvinceRole: boolean;
}): boolean {
  if (
    input.stateForm === "Republic" ||
    input.stateForm === "Anarchy" ||
    input.regime === "italianCommunal" ||
    input.regime === "urbanCommunal"
  ) {
    return false;
  }
  if (input.regime !== null && SECULAR_HIERARCHY_REGIMES.has(input.regime)) return true;
  return input.stateForm === "Monarchy" && (input.hasSecularHolding || input.hasProvinceRole);
}

export function classifyHoldingTier(holding: NobleHolding): NobilityTierBucket | null {
  if (
    holding.holderKind === "crown" ||
    holding.holderKind === "odal" ||
    holding.holderKind === "kindred" ||
    holding.holderKind === "commune"
  ) {
    return null;
  }
  if (holding.dignity === "duke") return "duke";
  if (holding.dignity === "landgrave" || MARGRAVE_OFFICES.has(holding.office)) return "margrave";
  if ((holding.dignity && COUNT_DIGNITIES.has(holding.dignity)) || holding.office === "mormaer") return "count";
  if (holding.dignity === "viscount" || holding.office === "burgrave") return "viscount";
  if (MINOR_OFFICES.has(holding.office) || holding.dignity === "banneret") return "minorOffice";
  if (holding.dignity === "baron") return "baron";
  if (holding.dignity === "knight") return "knight";
  return null;
}

export function estimateGentryHouseholds(statePopulation: number, regime: FeudalRegime | null): number {
  const factor =
    regime === "nordicOfficer"
      ? 0.25
      : regime === "germanImmediate"
        ? 0.7
        : regime === "iberianConcejo" || regime === "gaelicProvincial"
          ? 0.5
          : 1;
  return Math.max(0, Math.round(((Math.max(0, statePopulation) * 4400) / 1_000_000) * factor));
}

export function getCountryGovernanceSummary(stateId: number): CountryGovernanceSummary | null {
  if (!hasNobilityContext()) return null;
  const world = getWorldContext();
  const state = world.pack.states?.[stateId];
  if (!state || state.removed || !state.i) return null;
  const historicalPeriod = world.options?.historicalPeriod;
  return {
    stateId: state.i,
    form: state.form,
    formName: state.formName,
    cultureName: world.pack.cultures?.[state.culture]?.name,
    regime: regimeForState(state),
    historicalPeriod,
    isMedievalPeriod: !!historicalPeriod && MEDIEVAL_PERIODS.has(historicalPeriod)
  };
}

interface UnmaterializedCandidate {
  roleId: string;
  population: number;
  areaKm2: number;
  sortId: number;
}

function collectMaterializedRoleIds(roster: WorldRoster): Set<string> {
  const rolesById = new Map(roster.roles.map(r => [r.id, r]));
  const slotsById = new Map(roster.slots.map(s => [s.id, s]));
  const materialized = new Set<string>();
  for (const appointment of roster.appointments) {
    if (appointment.endYear !== undefined) continue;
    const role = rolesById.get(appointment.roleId);
    const ordinal = appointment.ordinal ?? 0;
    if (!role || ordinal < 0 || ordinal >= role.count) continue;
    const slot = slotsById.get(appointment.slotId);
    if (slot && slot.characterId !== undefined && slot.deathYear === undefined) {
      materialized.add(role.id);
    }
  }
  return materialized;
}

export function summarizeStateNobilityTiers(roster: WorldRoster, stateId: number): StateNobilityTiersSummary | null {
  if (!hasNobilityContext()) return null;
  const world = getWorldContext();
  const pack = world.pack;
  const state = pack.states?.[stateId];
  if (!state || state.removed || !state.i) return null;

  const regime = regimeForState(state);
  const activeHoldings = getHoldingsLedger().filter(h => h.stateId === state.i && h.retiredYear === undefined);

  const orgsById = new Map(roster.organizations.map(o => [o.id, o]));
  const holdingRoles = new Map<number, RosterRole>();
  const provinceRoles: RosterRole[] = [];
  for (const role of roster.roles) {
    const org = orgsById.get(role.organizationId);
    if (!org || org.archived || org.stateId !== state.i) continue;
    if (role.entityType === "holding") {
      if (!holdingRoles.has(role.entityId)) holdingRoles.set(role.entityId, role);
    } else if (role.entityType === "province" && role.count > 0) {
      provinceRoles.push(role);
    }
  }

  const hasSecularHolding = activeHoldings.some(h => classifyHoldingTier(h) !== null);
  const hasHierarchy = hasNobilityHierarchy({
    stateForm: state.form,
    regime,
    hasSecularHolding,
    hasProvinceRole: provinceRoles.length > 0
  });
  if (!hasHierarchy) {
    return { stateId: state.i, regime, hasHierarchy: false, rows: [] };
  }

  const populationRate =
    typeof world.populationRate === "number" && Number.isFinite(world.populationRate) ? world.populationRate : 1000;
  const urbanization =
    typeof world.urbanization === "number" && Number.isFinite(world.urbanization) ? world.urbanization : 1;
  const distanceScale =
    typeof world.distanceScale === "number" && Number.isFinite(world.distanceScale) ? world.distanceScale : 1;

  const cells = pack.cells as
    | {
        i?: ArrayLike<number>;
        state?: ArrayLike<number>;
        province?: ArrayLike<number>;
        pop?: ArrayLike<number>;
        area?: ArrayLike<number>;
        burg?: ArrayLike<number>;
        h?: ArrayLike<number>;
      }
    | undefined;
  const burgs = pack.burgs ?? [];
  const cellPopulation = new Map<number, number>();
  const cellAreaKm2 = new Map<number, number>();
  const provinceStats = new Map<number, { population: number; areaKm2: number }>();
  let statePopulationFromCells = 0;

  if (cells?.state) {
    const count = cells.i?.length ?? cells.state.length;
    for (let id = 0; id < count; id++) {
      if (cells.state[id] !== state.i) continue;
      const height = cells.h?.[id];
      if (typeof height === "number" && height < 20) continue;
      const burgId = cells.burg?.[id] ?? 0;
      const burg = burgId > 0 ? burgs[burgId] : undefined;
      const urban = burg && !burg.removed ? (burg.population ?? 0) * populationRate * urbanization : 0;
      const rural = (cells.pop?.[id] ?? 0) * populationRate;
      const pop = rural + urban;
      const area = Math.max(0, (cells.area?.[id] ?? 0) * distanceScale * distanceScale);
      cellPopulation.set(id, pop);
      cellAreaKm2.set(id, area);
      statePopulationFromCells += pop;
      const provinceId = cells.province?.[id] ?? 0;
      if (provinceId > 0) {
        const entry = provinceStats.get(provinceId) ?? { population: 0, areaKm2: 0 };
        entry.population += pop;
        entry.areaKm2 += area;
        provinceStats.set(provinceId, entry);
      }
    }
  }
  const statePopulation =
    statePopulationFromCells > 0
      ? statePopulationFromCells
      : Math.max(0, ((state.rural ?? 0) + (state.urban ?? 0)) * populationRate);

  const holdingMetrics = (holding: NobleHolding): { population: number; areaKm2: number } => {
    let population = 0;
    let areaKm2 = 0;
    if (holding.shares?.length) {
      for (const share of holding.shares) {
        const weight = share.basisPoints / 10000;
        population += (cellPopulation.get(share.cellId) ?? 0) * weight;
        areaKm2 += (cellAreaKm2.get(share.cellId) ?? 0) * weight;
      }
    } else if (holding.cellIds.length > 0) {
      for (const cellId of holding.cellIds) {
        population += cellPopulation.get(cellId) ?? 0;
        areaKm2 += cellAreaKm2.get(cellId) ?? 0;
      }
    } else {
      for (const provinceId of holding.provinceIds) {
        const stats = provinceStats.get(provinceId);
        if (stats) {
          population += stats.population;
          areaKm2 += stats.areaKm2;
        }
      }
    }
    return { population, areaKm2 };
  };

  const livingCharacters = new Set((pack.characters ?? []).filter(c => c && !c.dead).map(c => c.i));
  const materializedRoleIds = collectMaterializedRoleIds(roster);

  const buckets = new Map<
    NobilityTierBucket,
    { total: number; materialized: number; candidates: UnmaterializedCandidate[] }
  >();
  for (const bucket of NOBILITY_TIER_ORDER) {
    buckets.set(bucket, { total: 0, materialized: 0, candidates: [] });
  }

  let totalKnightFees = 0;
  for (const holding of activeHoldings) {
    totalKnightFees += Math.max(0, holding.knightFees ?? 0);
    const bucket = classifyHoldingTier(holding);
    if (!bucket) continue;
    const entry = buckets.get(bucket)!;
    entry.total += 1;

    const role = holdingRoles.get(holding.id);
    const materialized = role
      ? materializedRoleIds.has(role.id)
      : holding.holderCharacterId !== undefined && livingCharacters.has(holding.holderCharacterId);
    if (materialized) {
      entry.materialized += 1;
    } else if (role) {
      const { population, areaKm2 } = holdingMetrics(holding);
      entry.candidates.push({ roleId: role.id, population, areaKm2, sortId: holding.id });
    }
  }

  // States outside European holding allocation fall back to province lords in the count tier.
  if (!activeHoldings.length) {
    const countEntry = buckets.get("count")!;
    for (const role of provinceRoles) {
      countEntry.total += 1;
      if (materializedRoleIds.has(role.id)) {
        countEntry.materialized += 1;
      } else {
        const stats = provinceStats.get(role.entityId);
        countEntry.candidates.push({
          roleId: role.id,
          population: stats?.population ?? 0,
          areaKm2: stats?.areaKm2 ?? 0,
          sortId: role.entityId
        });
      }
    }
  }

  const rows: NobilityTierSummaryRow[] = NOBILITY_TIER_ORDER.map(bucket => {
    const entry = buckets.get(bucket)!;
    const unmaterialized = Math.max(0, entry.total - entry.materialized);
    const bulkDisabled = bucket === "baron" || bucket === "knight";
    const orderedUnmaterializedRoleIds = bulkDisabled
      ? []
      : [...entry.candidates]
          .sort(
            (a, b) =>
              b.population - a.population ||
              b.areaKm2 - a.areaKm2 ||
              a.sortId - b.sortId ||
              a.roleId.localeCompare(b.roleId)
          )
          .map(candidate => candidate.roleId);

    const row: NobilityTierSummaryRow = {
      bucket,
      total: entry.total,
      materialized: entry.materialized,
      unmaterialized,
      bulkDisabled,
      orderedUnmaterializedRoleIds
    };
    if (bucket === "knight") {
      row.knightDetails = {
        individualSeats: entry.total,
        knightFees: Math.max(0, Math.round(totalKnightFees)),
        estimatedGentryHouseholds: estimateGentryHouseholds(statePopulation, regime)
      };
    }
    return row;
  });

  return { stateId: state.i, regime, hasHierarchy: true, rows };
}

export function createNobilityRosterBridge(): NobilityRosterBridge {
  return {
    getCountryGovernanceSummary,
    summarizeStateNobilityTiers,
    syncHoldingsToRoster: syncNobilityHoldingsToRoster,
    syncRegionMilitaryToRoster: syncStateRegimentsToRoster
  };
}
