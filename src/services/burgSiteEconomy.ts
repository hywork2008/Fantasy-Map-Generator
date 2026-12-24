/**
 * FMG → City Editor economy profile (docs/plan/fmg-economy-to-city-editor.md §5.1).
 * Host builds it; City Editor keeps a type copy in core/gen/site/burgSiteEconomy.ts.
 * Optional on the descriptor, so a missing profile leaves city generation unchanged.
 */

export const GUILD_DOMAINS = [
  "metallurgy",
  "woodworking",
  "masonry",
  "textiles",
  "leather",
  "glassware",
  "instruments",
  "printing",
  "victualling",
  "brewing",
  "baking"
] as const;

export type GuildDomain = (typeof GUILD_DOMAINS)[number];

export interface SiteGuild {
  domain: GuildDomain;
  /** chapter = formal hall. informal = practitioners only, no hall. */
  status: "chapter" | "informal";
  /**
   * Real people (population points × populationRate).
   * Zero is intentional: the hall and its yards are still built, and no craftsman street is allocated.
   */
  practitioners: number;
  /** Hall standing 0..1 from technique stock and guild treasury. */
  prestige: number;
  foundedYear: number | null;
}

export interface BurgSiteEconomy {
  version: 1;
  /** Simulation year. City Editor shows this as the profile's date. */
  year: number;
  commerce: {
    /** 0..1 stand-in from caravan arrivals. Pair volume lives on tradePartners. */
    rank: number;
    marketCenter: boolean;
    merchantHouse: "major" | "minor" | null;
    mint: boolean;
    /** World rank of Market.caravanArrivalVolume. 0 when this burg is not a market center. */
    caravanArrivalRank: number;
  };
  guilds: SiteGuild[];
  /** Lot→m² yards, already capped to the town disc. */
  storage: SiteStorageYard[];
  /**
   * Wayside inns and caravanserais. Market, waterside and grand lodging stay in town
   * and are not projected. Shipyards and other works are still absent.
   */
  facilities: SiteLodging[];
  /** Up to eight partners from the corridor ledger, busiest first. */
  tradePartners: SiteTradePartner[];
  /**
   * The town's grain mills the economy planned once from its bread and sites, pairs of stones each
   * (docs/plan/grain-milling-methods.md §10): watermills up to what its rivers turn, windmills from
   * the highMedieval period where the wind serves, horse mills (absent: none). Village mills are not here.
   * Absent on an older profile: City Editor keeps its population counts.
   */
  mills?: { wind: number; water: number; horse?: number };
  /**
   * The mines and furnaces that belong to the burg, their crews in real people at full staffing
   * (docs/plan/ce-meshless-mining-town.md §5). Absent without any, and on an older profile. City Editor reads it for a
   * mining town (`burg.group` "mining_town").
   */
  mining?: SiteMining;
  /**
   * Monthly harvest weights (12, January first) of each perennial crop under the burg's climate,
   * keyed by the perennial crop catalogue. City Editor times orchard fruit from them
   * (docs/plan/bv-tree-seasonal-appearance.md §8.1). Absent on an older profile.
   */
  perennialHarvest?: Record<string, number[]>;
  /**
   * Warehouses of a port burg (docs/plan/port-freight-queue-and-warehouses.md §5–§6).
   * Absent on an inland burg and on an older profile.
   */
  portWarehouse?: SitePortWarehouse;
}

/**
 * How a port keeps its sea cargo (§2.4): in the merchants' own houses, a row of warehouses
 * behind the quay, a walled merchants' compound, a state or company storehouse, or dock warehouses.
 */
export const PORT_WAREHOUSE_LAYOUTS = ["merchantHouses", "quayRow", "compound", "stateStore", "dock"] as const;

export type PortWarehouseLayout = (typeof PORT_WAREHOUSE_LAYOUTS)[number];

export interface SitePortWarehouse {
  /** Cargo slots the warehouses hold. Buildings stay when trade falls. */
  capacitySlots: number;
  /** Floor area over all storeys (m²). City Editor divides by the period's storeys. */
  floorAreaM2: number;
  layout: PortWarehouseLayout;
  /** World rank 0..1 of the capacity among ports. */
  rank: number;
  /** Sea cargo waiting for a ship now (slots). */
  queuedSlots: number;
  /** Main sea goods through the port, for labels. */
  mainGoods: string[];
}

/** Gate lodging. `inn` is a wayside inn. The courtyard is sized from `stableSpaces`. */
export interface SiteLodging {
  kind: "inn" | "caravanserai";
  /** Buildings of this class in the burg. */
  count: number;
  /** Condition 0..1. */
  scale: number;
  stableSpaces: number;
}

export const STORAGE_FORMS = [
  "livestockPen",
  "timberYard",
  "stoneYard",
  "fuelStack",
  "granary",
  "cellar",
  "warehouse"
] as const;

export type StorageForm = (typeof STORAGE_FORMS)[number];

export interface SiteStorageYard {
  form: StorageForm;
  /** Ground area in square metres, after the town-disc cap. */
  areaM2: number;
  /** Largest goods in this yard, for labels. */
  mainGoods: string[];
  /** Compass bearing of the partner that sends these goods. 0 is north. */
  inflowAzimuthDeg: number | null;
  /**
   * Compass bearing of the local supply. Forest for a land timber yard, quarry
   * rock for a land stone yard. 0 is north, clockwise. Absent when that side
   * cannot be read. Waterborne yards leave it off and sit on the bank.
   */
  supplyAzimuthDeg?: number;
  /** Public-works granary. Stock yards omit this. */
  origin?: "publicWorks";
  /** Timber rafts and stone barges sit on the bank. */
  waterborne: boolean;
}

export interface SiteTradePartner {
  burgId: number;
  name: string;
  /** Decayed cargo slots on the pair. Partners of one burg compare on this number. */
  annualSlots: number;
  mode: "land" | "river" | "sea";
  /** Busiest land route on the pair. Null when the pair has no land route. */
  routeId: number | null;
  mainGoods: string[];
}

export interface SiteMining {
  mines: { type: string; commodities: string[]; crewPeople: number }[];
  smelters: { crewPeople: number }[];
}
