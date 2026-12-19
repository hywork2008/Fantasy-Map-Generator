/**
 * The herds' body need for salt and the salt the land gives them (docs/plan/livestock-salt-shortage.md §5.1–§5.2).
 * The salt the keepers buy (`SALT_LIVESTOCK_ANNUAL_KG` × `SALT_LIVESTOCK_PURCHASED_SHARE`, saltLogistics.ts) is the
 * customary supplement given on top of the grass; the body needs much less in all, a share of the diet's dry matter.
 * The grass carries salt from the sea spray, falling fast inland; dry land and salt licks give more.
 */

import {
  getEconomicMonth,
  getMarketCellColumn,
  getMineralDeposits,
  getOrCreateFaunaStockTable,
  getOrCreateLivestockFeedTable,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getCropClimateBand } from "./cropAcreageShares";
import { ANNUAL_LITERS_PER_LACTATING_FEMALE, LACTATING_SHARE_OF_BREEDING_COHORT } from "./dairyProductionPolicy";
import { getLivestockBodyProfile } from "./livestockBodyPolicy";
import { getAnnualFeedDmKgPerHead, type LivestockFeedLedger } from "./livestockFeedPolicy";

/** Sodium a gram of salt (NaCl) holds. */
export const SODIUM_PER_SALT = 22.99 / 58.44;

/**
 * Sodium as a share of the diet's dry matter (NRC 1996–2007, plan §3.2): non-lactating cattle 0.06–0.08%, lactating
 * beef cows 0.10% (a medieval cow milked far less than a modern dairy cow); sheep 0.06–0.08%, lactating ewes 0.09%;
 * goats as sheep. Camels have no source and take the cattle's share.
 */
export const LIVESTOCK_SODIUM_DIET_SHARE: Readonly<Record<string, { dry: number; lactating: number }>> = {
  Cattle: { dry: 0.0007, lactating: 0.001 },
  Sheep: { dry: 0.0007, lactating: 0.0009 },
  Goats: { dry: 0.0007, lactating: 0.0009 },
  Camels: { dry: 0.0007, lactating: 0.001 }
};
/** Horses: 0.02 g Na a kg of body weight a day, and 3.1 g a kg of sweat, 0.5% of body weight at moderate work (NRC 2007). */
export const HORSE_SODIUM_G_PER_KG_DAY = 0.02;
export const HORSE_SWEAT_BODY_SHARE = 0.005;
export const SWEAT_SODIUM_G_PER_KG = 3.1;
/**
 * Sodium of oat grain, 0.01% of the dry matter (Feedipedia, INRA-CIRAD-AFZ tables: 0.1 g/kg). Working horses took the
 * part of their ration not grazed (`horsePastureFeedShare`) as oats.
 */
export const OATS_SODIUM_DM_SHARE = 0.0001;
const SPECIES = ["Cattle", "Sheep", "Goats", "Horses", "Camels"] as const;

export interface LivestockSodiumBalance {
  /** Salt (kg) the herds' bodies need this month. */
  needKg: number;
  /** Salt (kg) the grass (and the horses' oats) gives them this month. */
  grassKg: number;
  /** Salt (kg) the salt licks give them this month, beyond the grass. */
  lickKg: number;
}

export interface CellLivestockSodium extends LivestockSodiumBalance {
  /** The same by species: a horse's want of salt is not the cows' (docs/plan/livestock-salt-shortage.md §5.4). */
  bySpecies: Record<string, LivestockSodiumBalance>;
}

let seaDistanceCache: { pack: object; scale: number; km: Float64Array } | null = null;

/** Distance (km) from each land cell's centre to the nearest ocean shore, over land cells; Infinity with no sea. */
export function getSeaDistanceKm(cellId: number): number {
  const world = getWorldContext();
  const { pack } = world;
  if (seaDistanceCache?.pack !== pack || seaDistanceCache.scale !== world.distanceScale) {
    seaDistanceCache = { pack, scale: world.distanceScale, km: computeSeaDistanceKm() };
  }
  return seaDistanceCache.km[cellId] ?? Number.POSITIVE_INFINITY;
}

function computeSeaDistanceKm(): Float64Array {
  const world = getWorldContext();
  const { cells, features } = world.pack;
  const count = cells.i.length;
  const km = new Float64Array(count).fill(Number.POSITIVE_INFINITY);
  if (!cells.p || !cells.c) return km;
  const step = (a: number, b: number) =>
    Math.hypot(cells.p[a][0] - cells.p[b][0], cells.p[a][1] - cells.p[b][1]) * world.distanceScale;
  const isOcean = (id: number) => cells.h[id] < 20 && features?.[cells.f?.[id] ?? 0]?.type === "ocean";
  const heap = new MinHeap();
  for (const id of cells.i) {
    if (cells.h[id] < 20) continue;
    for (const neighbor of cells.c[id] ?? []) if (isOcean(neighbor)) km[id] = Math.min(km[id], step(id, neighbor) / 2);
    if (Number.isFinite(km[id])) heap.push(km[id], id);
  }
  while (heap.size) {
    const [distance, id] = heap.pop();
    if (distance > km[id]) continue;
    for (const neighbor of cells.c[id] ?? []) {
      if (cells.h[neighbor] < 20) continue;
      const next = distance + step(id, neighbor);
      if (next < km[neighbor]) {
        km[neighbor] = next;
        heap.push(next, neighbor);
      }
    }
  }
  return km;
}

class MinHeap {
  private keys: number[] = [];
  private values: number[] = [];
  get size(): number {
    return this.keys.length;
  }
  push(key: number, value: number): void {
    this.keys.push(key);
    this.values.push(value);
    let i = this.keys.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.keys[parent] <= this.keys[i]) break;
      this.swap(i, parent);
      i = parent;
    }
  }
  pop(): [number, number] {
    const top: [number, number] = [this.keys[0], this.values[0]];
    const lastKey = this.keys.pop()!;
    const lastValue = this.values.pop()!;
    if (this.keys.length) {
      this.keys[0] = lastKey;
      this.values[0] = lastValue;
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let least = i;
        if (left < this.keys.length && this.keys[left] < this.keys[least]) least = left;
        if (right < this.keys.length && this.keys[right] < this.keys[least]) least = right;
        if (least === i) break;
        this.swap(i, least);
        i = least;
      }
    }
    return top;
  }
  private swap(a: number, b: number): void {
    [this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]];
    [this.values[a], this.values[b]] = [this.values[b], this.values[a]];
  }
}

/**
 * Sodium share of the grass's dry matter at a cell: the inland value plus the sea spray's, falling by e every
 * `seaSprayDecayKm` from the shore (New Zealand surveys: 0.29% at the shore to 0.07% 43 km inland, plan §3.3).
 * Dry land (under 300 mm of rain a year) grows salt-loving plants on salty soil, at least `aridHerbageSodium`.
 */
export function getHerbageSodiumShare(cellId: number): number {
  const settings = getMarketSettings();
  const inland = settings.inlandHerbageSodium / 100;
  const coast = settings.coastalHerbageSodium / 100;
  const km = getSeaDistanceKm(cellId);
  const spray = Number.isFinite(km) ? (coast - inland) * Math.exp(-km / Math.max(0.1, settings.seaSprayDecayKm)) : 0;
  const share = inland + Math.max(0, spray);
  return isAridCell(cellId) ? Math.max(share, settings.aridHerbageSodium / 100) : share;
}

function isAridCell(cellId: number): boolean {
  const world = getWorldContext();
  const gridCell = world.pack.cells.g?.[cellId] ?? cellId;
  const prec = world.grid?.cells?.prec?.[gridCell];
  if (typeof prec !== "number") return false;
  // Only the rainfall test of the crop bands: warm enough for grass, under 300 mm a year.
  return getCropClimateBand(0, 20, prec) === "arid";
}

let lickCache: { pack: object; deposits: number; cells: Set<number> } | null = null;

/**
 * True where the herds can walk to a salt lick: the shore of a salt lake, an evaporite deposit (rock salt or a salt
 * spring), in the cell or a neighbouring one (plan §5.2 の3).
 */
export function hasSaltLick(cellId: number): boolean {
  const { pack } = getWorldContext();
  const deposits = getMineralDeposits();
  if (lickCache?.pack !== pack || lickCache.deposits !== deposits.length) {
    const sources = new Set<number>();
    for (const deposit of deposits) if (deposit.type === "evaporite") sources.add(deposit.cell);
    for (const id of pack.cells.i) {
      if (pack.cells.h[id] < 20) continue;
      for (const neighbor of pack.cells.c?.[id] ?? []) {
        if (pack.cells.h[neighbor] >= 20) continue;
        const feature = pack.features?.[pack.cells.f?.[neighbor] ?? 0];
        if (feature?.type === "lake" && feature.group === "salt") sources.add(id);
      }
    }
    const cells = new Set<number>(sources);
    for (const id of sources)
      for (const neighbor of pack.cells.c?.[id] ?? []) if (pack.cells.h[neighbor] >= 20) cells.add(neighbor);
    lickCache = { pack, deposits: deposits.length, cells };
  }
  return lickCache.cells.has(cellId);
}

/** True in the months the breeding females are in milk (dairy.ts: March to October). */
function isMilkingMonth(): boolean {
  const month = getEconomicMonth();
  return month >= 3 && month <= 10;
}

/**
 * This month's body need for salt of a cell's herds, and the salt the grass and the salt licks give them, in kg of
 * salt, in all and by species. Young stock count as half a head, as the bought salt does. The grass and licks give no
 * more than the need.
 */
export function getCellLivestockSodium(cellId: number): CellLivestockSodium {
  const result: CellLivestockSodium = { needKg: 0, grassKg: 0, lickKg: 0, bySpecies: {} };
  const table = getOrCreateFaunaStockTable();
  if (!table) return result;
  const world = getWorldContext();
  const stateId = world.pack.cells.state?.[cellId] ?? 0;
  const marketId = getMarketCellColumn()[cellId];
  const herbage = getHerbageSodiumShare(cellId);
  const lick = hasSaltLick(cellId) ? getMarketSettings().saltLickShare : 0;
  const milking = isMilkingMonth();
  let feed: Readonly<Record<string, number>> | null = null;
  for (const species of SPECIES) {
    const cohorts = table[`${cellId}:${species}`];
    if (!cohorts) continue;
    const heads = Math.max(0, cohorts.young) * 0.5 + Math.max(0, cohorts.breeding) + Math.max(0, cohorts.old);
    if (!(heads > 0)) continue;
    feed ??= getAnnualFeedDmKgPerHead(stateId, marketId);
    const body = getLivestockBodyProfile(species, stateId, marketId).liveWeightKg;
    const grazedDmKgDay = (feed[species] ?? 0) / 365;
    let needNaG: number;
    if (species === "Horses") {
      needNaG = heads * body * (HORSE_SODIUM_G_PER_KG_DAY + HORSE_SWEAT_BODY_SHARE * SWEAT_SODIUM_G_PER_KG);
    } else {
      const share = LIVESTOCK_SODIUM_DIET_SHARE[species];
      const dmKgDay = body * getMarketSettings().grazingDryMatterIntakeShare;
      const lactating =
        milking && species in ANNUAL_LITERS_PER_LACTATING_FEMALE
          ? Math.max(0, cohorts.breeding) * LACTATING_SHARE_OF_BREEDING_COHORT
          : 0;
      needNaG = (heads * share.dry + lactating * (share.lactating - share.dry)) * dmKgDay * 1000;
    }
    // Horses eat the rest of their ration as oats, with a little salt (decided 2026-12-19, §8 の残ること1).
    const oatsDmKgDay =
      species === "Horses" ? Math.max(0, body * getMarketSettings().grazingDryMatterIntakeShare - grazedDmKgDay) : 0;
    const grassNaG = Math.min(needNaG, heads * (grazedDmKgDay * herbage + oatsDmKgDay * OATS_SODIUM_DM_SHARE) * 1000);
    const lickNaG = Math.max(0, Math.min(needNaG - grassNaG, needNaG * lick));
    const toSaltKgMonth = (naG: number) => (naG / SODIUM_PER_SALT / 1000) * 30;
    const balance = {
      needKg: toSaltKgMonth(needNaG),
      grassKg: toSaltKgMonth(grassNaG),
      lickKg: toSaltKgMonth(lickNaG)
    };
    result.bySpecies[species] = balance;
    result.needKg += balance.needKg;
    result.grassKg += balance.grassKg;
    result.lickKg += balance.lickKg;
  }
  return result;
}

/**
 * Sweat of a wild horse, as a share of its body weight a day: light work, the walk of a free herd to grass and water
 * every day (NRC 2007's light work, docs/plan/livestock-salt-shortage.md §10.3 の1).
 */
export const WILD_HORSE_SWEAT_BODY_SHARE = 0.0025;

/**
 * Share of a cell's wild herds its salt can keep, for wild horses and for the other wild grazers (docs/plan/
 * livestock-salt-shortage.md §10.3 の1): the salt of the grass and the salt licks over the body's need, at most 1. Wild
 * horses graze their whole ration, 2.5% of their weight; the other grazers need the ruminant's share of the dry matter.
 * Both ratios hold for any body weight. Read as the share of the cell's herd that can reach salt.
 */
export function getWildSaltFactors(cellId: number): { horses: number; others: number } {
  const herbage = getHerbageSodiumShare(cellId);
  const lick = hasSaltLick(cellId) ? getMarketSettings().saltLickShare : 0;
  const horseNeedGPerKg = HORSE_SODIUM_G_PER_KG_DAY + WILD_HORSE_SWEAT_BODY_SHARE * SWEAT_SODIUM_G_PER_KG;
  const horseGrass = (getMarketSettings().grazingDryMatterIntakeShare * herbage * 1000) / horseNeedGPerKg;
  const othersGrass = herbage / LIVESTOCK_SODIUM_DIET_SHARE.Cattle.dry;
  const factor = (grass: number) => Math.min(1, Math.min(1, grass) + lick);
  return { horses: factor(horseGrass), others: factor(othersGrass) };
}

/**
 * Settles a cell's salt deficit for the month, species by species (docs/plan/livestock-salt-shortage.md §5.4 の1):
 * the body need beyond the grass, salt licks and bought salt (`givenKg`) adds to it; salt given beyond the need makes it
 * up. The herds sold or dead since last month take their part of it with them. Beyond `saltDeathMonths` times the body
 * reserve (`livestockSaltReserveMonths` of the need) the animals die of the want (§5.4 の7): the overflow over that
 * limit, as a share of it, is the share of the herd lost, returned for the caller to remove; the survivors keep the
 * deficit up to the limit.
 */
export function settleLivestockSaltDeficit(
  row: LivestockFeedLedger,
  species: string,
  needKg: number,
  givenKg: number
): number {
  row.saltDeficitKg ??= {};
  row.saltNeedKg ??= {};
  row.saltCullShare ??= {};
  delete row.saltCullShare[species];
  if (!(needKg > 0)) {
    delete row.saltDeficitKg[species];
    delete row.saltNeedKg[species];
    return 0;
  }
  const lastNeed = row.saltNeedKg[species] ?? 0;
  const herdKept = lastNeed > 0 ? Math.min(1, needKg / lastNeed) : 1;
  const reserve = getMarketSettings().livestockSaltReserveMonths * needKg;
  const owed = (row.saltDeficitKg[species] ?? 0) * herdKept + needKg - Math.max(0, givenKg);
  const limit = reserve * getMarketSettings().saltDeathMonths;
  const dead = limit > 0 ? Math.min(1, Math.max(0, owed - limit) / limit) : 0;
  const deficit = Math.max(0, Math.min(limit, owed)) * (1 - dead);
  if (deficit > 0) row.saltDeficitKg[species] = deficit;
  else delete row.saltDeficitKg[species];
  row.saltNeedKg[species] = needKg;
  // Beyond `saltCullThreshold` of the reserve, keepers sell next month the heads this month's salt did not reach (§5.4 の6).
  const short = Math.max(0, needKg - Math.max(0, givenKg));
  if (short > 0 && reserve > 0 && deficit >= getMarketSettings().saltCullThreshold * reserve)
    row.saltCullShare[species] = Math.min(1, short / needKg);
  // The reserve spent this month, for the year's births (§5.4 の5).
  row.saltYearSpent ??= {};
  const year = row.saltYearSpent[species] ?? [0, 0];
  row.saltYearSpent[species] = [year[0] + (reserve > 0 ? Math.min(1, deficit / reserve) : 0), year[1] + 1];
  // The salt given (grass, licks and bought) against the need, for the heads the year's salt kept (§10.3 の2).
  row.saltYearSupply ??= {};
  const supply = row.saltYearSupply[species] ?? [0, 0];
  row.saltYearSupply[species] = [supply[0] + Math.max(0, givenKg), supply[1] + needKg];
  return dead;
}

/**
 * Share of this year's births a herd keeps (§5.4 の5): 1 less `saltBirthLoss` times its salt reserve spent, averaged
 * over the months since the last renewal. Read once at the renewal, which starts the next year's count; the renewal
 * also closes the year's salt given against the need (`saltSupplyRatio`, §10.3 の2).
 */
export function takeSaltBirthFactor(cellId: number, species: string): number {
  const row = getOrCreateLivestockFeedTable()?.[cellId];
  const supply = row?.saltYearSupply?.[species];
  if (row?.saltYearSupply && supply) {
    delete row.saltYearSupply[species];
    row.saltSupplyRatio ??= {};
    if (supply[1] > 0) row.saltSupplyRatio[species] = supply[0] / supply[1];
    else delete row.saltSupplyRatio[species];
  }
  const year = row?.saltYearSpent?.[species];
  if (!row?.saltYearSpent || !year) return 1;
  delete row.saltYearSpent[species];
  if (!(year[1] > 0)) return 1;
  return 1 - getMarketSettings().saltBirthLoss * Math.min(1, year[0] / year[1]);
}

/**
 * Heads of one species a cell's salt kept last year (§10.3 の2): the herd times the salt given over the need, the grass,
 * salt licks and bought salt together. Infinite where the herd had no salt need settled.
 */
export function getSaltSupportedHeads(cellId: number, species: string, heads: number): number {
  const ratio = getOrCreateLivestockFeedTable()?.[cellId]?.saltSupplyRatio?.[species];
  return ratio === undefined ? Number.POSITIVE_INFINITY : heads * ratio;
}

/** Share of a cell's herd of one species keepers sell next month for want of salt (§5.4 の6). */
export function getSaltCullShare(cellId: number, species: string): number {
  return getOrCreateLivestockFeedTable()?.[cellId]?.saltCullShare?.[species] ?? 0;
}

/** Share of the body's salt reserve a cell's herd of one species has spent, 0 to 1. */
export function getSaltReserveSpent(cellId: number, species: string): number {
  const row = getOrCreateLivestockFeedTable()?.[cellId];
  const need = row?.saltNeedKg?.[species] ?? 0;
  const deficit = row?.saltDeficitKg?.[species] ?? 0;
  if (!(need > 0) || !(deficit > 0)) return 0;
  return Math.min(1, deficit / (getMarketSettings().livestockSaltReserveMonths * need));
}

/** Share of full milk a salt-starved herd gives: 1 less `saltMilkLoss` times its salt reserve spent (§5.4 の2). */
export function getSaltMilkFactor(cellId: number, species: string): number {
  const { saltMilkLoss } = getMarketSettings();
  if (!(saltMilkLoss > 0)) return 1;
  return 1 - saltMilkLoss * getSaltReserveSpent(cellId, species);
}

/**
 * Share of full carcass weight each market's stock of each species give at slaughter for want of salt (§5.4 の3):
 * 1 less `saltMaxCarcassLoss` times the salt reserve spent, averaged over the market's cells by their salt need.
 * Markets and species that lack no salt are absent.
 */
export function getMarketSaltCarcassFactors(): Map<number, Map<string, number>> {
  const factors = new Map<number, Map<string, number>>();
  const { saltMaxCarcassLoss } = getMarketSettings();
  const table = getOrCreateLivestockFeedTable();
  if (!table || !(saltMaxCarcassLoss > 0)) return factors;
  const marketCells = getMarketCellColumn();
  const sums = new Map<string, { need: number; spent: number }>();
  for (const [key, row] of Object.entries(table)) {
    if (!row?.saltDeficitKg) continue;
    for (const species of Object.keys(row.saltDeficitKg)) {
      const need = row.saltNeedKg?.[species] ?? 0;
      if (!(need > 0)) continue;
      const id = `${marketCells[Number(key)] ?? 0}:${species}`;
      const sum = sums.get(id) ?? { need: 0, spent: 0 };
      sum.spent += need * getSaltReserveSpent(Number(key), species);
      sums.set(id, sum);
    }
  }
  if (!sums.size) return factors;
  // The need of the cells with no deficit counts too: the factor is the market's average.
  for (const [key, row] of Object.entries(table)) {
    for (const [species, need] of Object.entries(row?.saltNeedKg ?? {})) {
      const sum = sums.get(`${marketCells[Number(key)] ?? 0}:${species}`);
      if (sum) sum.need += need;
    }
  }
  for (const [id, sum] of sums) {
    if (!(sum.spent > 0) || !(sum.need > 0)) continue;
    const [market, species] = id.split(":");
    const byMarket = factors.get(Number(market)) ?? new Map<string, number>();
    byMarket.set(species, 1 - (saltMaxCarcassLoss * sum.spent) / sum.need);
    factors.set(Number(market), byMarket);
  }
  return factors;
}
