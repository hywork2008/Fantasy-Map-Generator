import type { GUILD_DOMAINS, PORT_WAREHOUSE_LAYOUTS, STORAGE_FORMS } from "@/city-editor/data/siteEconomy";

export interface BurgSiteEconomy {
  version: 1;
  year: number;
  commerce: {
    rank: number;
    marketCenter: boolean;
    merchantHouse: "major" | "minor" | null;
    mint: boolean;
    caravanArrivalRank: number;
  };
  guilds: SiteGuild[];
  storage: SiteStorageYard[];
  /** Wayside inns (`inn`) and caravanserais. Other lodging classes are not listed. */
  facilities: SiteLodging[];
  tradePartners: SiteTradePartner[];
  /**
   * The town's grain mills the economy planned, pairs of stones each (docs/plan/grain-milling-methods.md §10):
   * watermills, windmills and horse mills (absent: none). The countryside's village mills are not here.
   * Absent: windmill, watermill and horse mill counts stay on the population bands.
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
  /** Port warehouses. Absent inland and on an older profile: no quay warehouses are drawn. */
  portWarehouse?: SitePortWarehouse;
}

export type PortWarehouseLayout = (typeof PORT_WAREHOUSE_LAYOUTS)[number];

export interface SitePortWarehouse {
  capacitySlots: number;
  /** Floor area over all storeys (m²). */
  floorAreaM2: number;
  layout: PortWarehouseLayout;
  rank: number;
  queuedSlots: number;
  mainGoods: string[];
}

export interface SiteStorageYard {
  form: StorageForm;
  areaM2: number;
  mainGoods: string[];
  inflowAzimuthDeg: number | null;
  /** Forest or quarry bearing. 0 is north, clockwise. Land timber and stone only. */
  supplyAzimuthDeg?: number;
  /** Public-works granary. Stock yards omit this. */
  origin?: "publicWorks";
  waterborne: boolean;
}

export type StorageForm = (typeof STORAGE_FORMS)[number];

export interface SiteGuild {
  domain: GuildDomain;
  status: "chapter" | "informal";
  /** Real people. Zero still produces a hall and yards; it does not produce a craftsman street. */
  practitioners: number;
  prestige: number;
  foundedYear: number | null;
}

export type GuildDomain = (typeof GUILD_DOMAINS)[number];

/** Gate lodging. Courtyard area follows `stableSpaces`. */
export interface SiteLodging {
  kind: "inn" | "caravanserai";
  count: number;
  /** Condition 0..1. */
  scale: number;
  stableSpaces: number;
}

export interface SiteTradePartner {
  burgId: number;
  name: string;
  annualSlots: number;
  mode: "land" | "river" | "sea";
  routeId: number | null;
  mainGoods: string[];
}

export interface SiteMining {
  mines: { type: string; commodities: string[]; crewPeople: number }[];
  smelters: { crewPeople: number }[];
}
