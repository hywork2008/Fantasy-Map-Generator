import { GUILD_DOMAINS, PORT_WAREHOUSE_LAYOUTS, STORAGE_FORMS } from "@/city-editor/data/siteEconomy";
import type {
  BurgSiteEconomy,
  SiteGuild,
  SiteLodging,
  SiteMining,
  SitePortWarehouse,
  SiteStorageYard,
  SiteTradePartner
} from "@/city-editor/types/contracts/burgSiteEconomy";

/**
 * Type copy of src/services/burgSiteEconomy.ts.
 * The city page does not import the world-map module graph. Keep the two in sync.
 */

const DOMAINS = new Set<string>(GUILD_DOMAINS);
const FORMS = new Set<string>(STORAGE_FORMS);
const LODGING = new Set<string>(["inn", "caravanserai"]);
const PORT_LAYOUTS = new Set<string>(PORT_WAREHOUSE_LAYOUTS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function clamp01(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return Math.min(1, Math.max(0, n));
}

function guildFrom(raw: unknown): SiteGuild | null {
  if (!isRecord(raw) || typeof raw.domain !== "string" || !DOMAINS.has(raw.domain)) return null;
  if (raw.status !== "chapter" && raw.status !== "informal") return null;
  const people = typeof raw.practitioners === "number" && Number.isFinite(raw.practitioners) ? raw.practitioners : 0;
  const founded =
    typeof raw.foundedYear === "number" && Number.isFinite(raw.foundedYear) ? Math.round(raw.foundedYear) : null;
  return {
    domain: raw.domain as SiteGuild["domain"],
    status: raw.status,
    practitioners: Math.max(0, Math.round(people)),
    prestige: clamp01(raw.prestige),
    foundedYear: founded
  };
}

/** Drop a malformed profile. A chapter with zero practitioners is valid and kept. */
export function sanitizeBurgSiteEconomy(raw: unknown): BurgSiteEconomy | null {
  if (!isRecord(raw) || raw.version !== 1 || !Array.isArray(raw.guilds)) return null;
  const year = typeof raw.year === "number" && Number.isFinite(raw.year) ? Math.round(raw.year) : 0;
  const commerce = isRecord(raw.commerce) ? raw.commerce : {};
  const house = commerce.merchantHouse;
  return {
    version: 1,
    year,
    commerce: {
      rank: clamp01(commerce.rank),
      marketCenter: commerce.marketCenter === true,
      merchantHouse: house === "major" || house === "minor" ? house : null,
      mint: commerce.mint === true,
      caravanArrivalRank: clamp01(commerce.caravanArrivalRank)
    },
    guilds: raw.guilds.flatMap(entry => {
      const guild = guildFrom(entry);
      return guild ? [guild] : [];
    }),
    storage: yardsFrom(raw.storage),
    facilities: lodgingFrom(raw.facilities),
    tradePartners: partnersFrom(raw.tradePartners),
    ...millsFrom(raw.mills),
    ...miningFrom(raw.mining),
    ...portWarehouseFrom(raw.portWarehouse)
  };
}

function portWarehouseFrom(raw: unknown): { portWarehouse: SitePortWarehouse } | Record<string, never> {
  if (!isRecord(raw) || typeof raw.layout !== "string" || !PORT_LAYOUTS.has(raw.layout)) return {};
  const capacity = countOf(raw.capacitySlots);
  const floor = countOf(raw.floorAreaM2);
  if (capacity === undefined || floor === undefined) return {};
  return {
    portWarehouse: {
      capacitySlots: capacity,
      floorAreaM2: floor,
      layout: raw.layout as SitePortWarehouse["layout"],
      rank: clamp01(raw.rank),
      queuedSlots: countOf(raw.queuedSlots) ?? 0,
      mainGoods: Array.isArray(raw.mainGoods)
        ? raw.mainGoods.filter((good): good is string => typeof good === "string").slice(0, 3)
        : []
    }
  };
}

function millsFrom(raw: unknown): { mills: { wind: number; water: number; horse?: number } } | Record<string, never> {
  if (!isRecord(raw)) return {};
  const wind = countOf(raw.wind);
  const water = countOf(raw.water);
  if (wind === undefined || water === undefined) return {};
  const horse = countOf(raw.horse);
  return { mills: { wind, water, ...(horse !== undefined ? { horse } : {}) } };
}

function miningFrom(raw: unknown): { mining: SiteMining } | Record<string, never> {
  if (!isRecord(raw)) return {};
  const entries = (list: unknown) => (Array.isArray(list) ? list.filter(isRecord) : []),
    crew = (entry: Record<string, unknown>) => countOf(entry.crewPeople) ?? 0,
    mines = entries(raw.mines).flatMap(entry =>
      crew(entry) > 0
        ? [
            {
              type: typeof entry.type === "string" ? entry.type : "",
              commodities: Array.isArray(entry.commodities)
                ? entry.commodities.filter((c): c is string => typeof c === "string")
                : [],
              crewPeople: crew(entry)
            }
          ]
        : []
    ),
    smelters = entries(raw.smelters).flatMap(entry => (crew(entry) > 0 ? [{ crewPeople: crew(entry) }] : []));
  return mines.length || smelters.length ? { mining: { mines, smelters } } : {};
}

function countOf(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  return Math.round(value);
}

function yardsFrom(raw: unknown): SiteStorageYard[] {
  if (!Array.isArray(raw)) return [];
  const yards: SiteStorageYard[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.form !== "string" || !FORMS.has(entry.form)) continue;
    const area = typeof entry.areaM2 === "number" && Number.isFinite(entry.areaM2) ? entry.areaM2 : 0;
    if (area < 1) continue;
    const azimuth =
      typeof entry.inflowAzimuthDeg === "number" && Number.isFinite(entry.inflowAzimuthDeg)
        ? ((Math.round(entry.inflowAzimuthDeg) % 360) + 360) % 360
        : null;
    const supply =
      typeof entry.supplyAzimuthDeg === "number" && Number.isFinite(entry.supplyAzimuthDeg)
        ? ((Math.round(entry.supplyAzimuthDeg) % 360) + 360) % 360
        : undefined;
    const mainGoods = Array.isArray(entry.mainGoods)
      ? entry.mainGoods.filter((good): good is string => typeof good === "string").slice(0, 3)
      : [];
    yards.push({
      form: entry.form as SiteStorageYard["form"],
      areaM2: Math.round(area),
      mainGoods,
      inflowAzimuthDeg: azimuth,
      ...(supply !== undefined ? { supplyAzimuthDeg: supply } : {}),
      ...(entry.origin === "publicWorks" ? { origin: "publicWorks" as const } : {}),
      waterborne: entry.waterborne === true
    });
  }
  return yards;
}

function lodgingFrom(raw: unknown): SiteLodging[] {
  if (!Array.isArray(raw)) return [];
  const lodging: SiteLodging[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.kind !== "string" || !LODGING.has(entry.kind)) continue;
    const count = typeof entry.count === "number" && Number.isFinite(entry.count) ? Math.round(entry.count) : 0;
    if (count < 1) continue;
    const stables =
      typeof entry.stableSpaces === "number" && Number.isFinite(entry.stableSpaces)
        ? Math.round(entry.stableSpaces)
        : 0;
    lodging.push({
      kind: entry.kind as SiteLodging["kind"],
      count,
      scale: clamp01(entry.scale),
      stableSpaces: Math.max(0, stables)
    });
  }
  return lodging;
}

function partnersFrom(raw: unknown): SiteTradePartner[] {
  if (!Array.isArray(raw)) return [];
  const partners: SiteTradePartner[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || !Number.isInteger(entry.burgId) || (entry.burgId as number) <= 0) continue;
    if (typeof entry.name !== "string") continue;
    const slots = typeof entry.annualSlots === "number" && Number.isFinite(entry.annualSlots) ? entry.annualSlots : 0;
    const mode = entry.mode === "river" || entry.mode === "sea" ? entry.mode : entry.mode === "land" ? "land" : null;
    if (!mode) continue;
    const routeId = Number.isInteger(entry.routeId) ? (entry.routeId as number) : null;
    const mainGoods = Array.isArray(entry.mainGoods)
      ? entry.mainGoods.filter((good): good is string => typeof good === "string")
      : [];
    partners.push({
      burgId: entry.burgId as number,
      name: entry.name,
      annualSlots: Math.max(0, slots),
      mode,
      routeId,
      mainGoods
    });
  }
  return partners;
}
