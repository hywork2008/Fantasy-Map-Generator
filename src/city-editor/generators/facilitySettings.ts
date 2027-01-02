import type { GuildDomain, SiteLodging, SiteStorageYard } from "@/city-editor/types/contracts/burgSiteEconomy";
import type { CityDocument } from "@/city-editor/types/document";

import { FACILITY_LABELS, type FacilityKind, SINGLE_FACILITIES } from "@/city-editor/types/facilities";
import type { PlannedGuildFacility } from "./guildFacilities";

export { FACILITY_LABELS, type FacilityKind } from "@/city-editor/types/facilities";

export const HALL_DOMAINS: GuildDomain[] = [
  "textiles",
  "leather",
  "woodworking",
  "masonry",
  "metallurgy",
  "glassware",
  "instruments",
  "printing",
  "victualling",
  "brewing",
  "baking"
];
export const YARD_DOMAINS = {
  bleachingField: "textiles",
  timberYard: "woodworking",
  stoneYard: "masonry",
  limeKiln: "masonry",
  smithyYard: "metallurgy",
  sandYard: "glassware"
} as const;
export const MAX_FACILITY_COUNT = 6;
export const maxFacilityCount = (kind: string) => (SINGLE_FACILITIES.has(kind) ? 1 : MAX_FACILITY_COUNT);
export function validFacilityCounts(value: unknown): boolean {
  return (
    value === undefined ||
    (!!value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.entries(value).every(
        ([key, count]) =>
          Object.hasOwn(FACILITY_LABELS, key) && Number.isInteger(count) && count >= 0 && count <= maxFacilityCount(key)
      ))
  );
}
export function setFacilityCount(document: CityDocument, kind: FacilityKind, count: number | undefined): CityDocument {
  const facilityCounts = { ...document.facilityCounts };
  if (count === undefined) delete facilityCounts[kind];
  else facilityCounts[kind] = Math.max(0, Math.min(maxFacilityCount(kind), Math.round(count)));
  return { ...document, facilityCounts };
}
export function facilityStorage(document: CityDocument, original: SiteStorageYard[]): SiteStorageYard[] {
  const counts = document.facilityCounts ?? {};
  let result = [...original];
  for (const kind of [
    "livestockPen",
    "timberYard",
    "stoneYard",
    "fuelStack",
    "granary",
    "warehouse",
    "publicGranary"
  ] as const) {
    const count = counts[kind];
    if (count === undefined) continue;
    const form = kind === "publicGranary" ? "granary" : kind;
    const origin = kind === "publicGranary" ? ("publicWorks" as const) : undefined;
    result = result.filter(yard => yard.form !== form || yard.origin !== origin);
    // Timber and stone yards are placed by the guild-yard recipe above.
    if (kind === "timberYard" || kind === "stoneYard") continue;
    for (let i = 0; i < count; i++)
      result.push({ form, origin, areaM2: 300, mainGoods: [], inflowAzimuthDeg: null, waterborne: false });
  }
  return result;
}

export type FacilityCounts = Partial<Record<FacilityKind, number>>;

/** The religious houses a town founds with the set counts: a set kind is replaced by that many houses of it. */
export function facilityMonasteryKinds<K extends string>(defaults: readonly K[], counts: FacilityCounts = {}): K[] {
  let kinds = [...defaults];
  for (const kind of ["abbey", "friary", "orthodoxMonastery"] as const) {
    const requested = counts[kind];
    if (requested === undefined) continue;
    kinds = kinds.filter(k => k !== kind);
    kinds.push(...Array.from({ length: requested }, () => kind as unknown as K));
  }
  return kinds;
}

/** The guild works with the set counts: a set hall or yard kind is dropped from the economy's plan and added that
 * many times as a chapter of its own. Tanneries keep the economy's plan. */
export function facilityWorksPlan(plan: PlannedGuildFacility[], counts: FacilityCounts = {}): PlannedGuildFacility[] {
  const works = plan.map(g => ({
    ...g,
    hall: counts[g.domain] === undefined && g.hall,
    ancillary: g.ancillary.filter(kind => kind === "tannery" || counts[kind] === undefined)
  }));
  for (const domain of HALL_DOMAINS)
    for (let i = 0; i < (counts[domain] ?? 0); i++)
      works.push({
        domain,
        status: "chapter",
        practitioners: 0,
        hall: true,
        belfry: false,
        workshopWeight: 0,
        ancillary: []
      });
  for (const [kind, domain] of Object.entries(YARD_DOMAINS))
    for (let i = 0; i < (counts[kind as keyof typeof YARD_DOMAINS] ?? 0); i++)
      works.push({
        domain,
        status: "chapter",
        practitioners: 0,
        hall: false,
        belfry: false,
        workshopWeight: 0,
        ancillary: [kind as keyof typeof YARD_DOMAINS]
      });
  return works;
}

/** The wayside lodgings with the set counts: a set kind replaces the economy's, one small yard each. */
export function facilityLodging(economy: readonly SiteLodging[], counts: FacilityCounts = {}): SiteLodging[] {
  const lodging = economy.filter(item => counts[item.kind] === undefined);
  for (const kind of ["inn", "caravanserai"] as const)
    for (let i = 0; i < (counts[kind] ?? 0); i++) lodging.push({ kind, count: 1, scale: 1, stableSpaces: 8 });
  return lodging;
}

/** The facility counts a meshless city was generated with (`GenerationSettings.facilityCounts`), or none when the
 * stored value is not a valid set of counts. */
export function requestedFacilityCounts(settings: { facilityCounts?: unknown } | undefined): FacilityCounts {
  const counts = settings?.facilityCounts;
  return counts !== undefined && validFacilityCounts(counts) ? (counts as FacilityCounts) : {};
}
