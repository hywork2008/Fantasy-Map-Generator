import type { ApproachProfile } from "@/services/approachProfile";
import type { FixedBurgCrossings } from "@/services/fixedBurgCrossingContract";
import type { RegionalContext } from "@/types/cityRegional";
import type { UrbanMorphologyProfile } from "@/types/urbanMorphology";
import type { BridgeTransport } from "@/utils/bridgeCrossingPolicy";
import type { RequiredSiteBounds } from "@/utils/requiredSiteBounds";

export interface BurgSiteBiome {
  id: number;
  key?: string;
  name: string;
  color: string;
  tags?: readonly string[];
}

/** FMG surface knowledge for the display frame beyond the burg's own coast. */
export interface BurgSiteRegionalSurface {
  /** Other FMG islands and lakes clipped to the frame, largest first. */
  features: { kind: "land" | "water"; ring: [number, number][] }[];
  /** Frame area beyond the FMG map edge: FMG has no terrain there. */
  unknown: [number, number][][];
}

export interface BurgSiteDescriptor {
  /** Cultivated hectares allocated to the cell's urban population; absent without land-use data. */
  farmlandAreaHectares?: number;
  urbanMorphology?: UrbanMorphologyProfile;
  burialProfile?: import("@/data/burialCultures").BurialCultureProfile;
  civilization?: import("@/data/civilizationTraditions").BurgCivilization;
  regionalContext?: RegionalContext;
  /** Optional physical crossing preview; not input to legacy bridge discovery. */
  fixedCrossings?: FixedBurgCrossings;
  version: 2 | 3;
  burg: {
    id: number;
    name: string;
    group: string;
    type: string;
    seed: string;
    population: number;
    /** Required dwellings supplied as a city-generation input. */
    dwellings: number;
    /** Culture Lot occupancy guide (0–1); absent uses the 80% default. */
    lotOccupancy?: number;
    capital: boolean;
    port: boolean;
    riverPlacement?: import("@/types/models").Burg["riverPlacement"];
    riverSiteStatus?: import("@/types/models").Burg["riverSiteStatus"];
    waterfrontCheck?: import("@/types/models").Burg["waterfrontCheck"];
    /** Optional for legacy descriptors; independent of clipped water geometry. */
    waterAccess?: import("@/types/burgWater").BurgWaterAccess;
    /** A standalone site's port toggles (`SiteConfig.ports`): the sea, and the rivers by `riverId`, that take quays.
     * Absent, a port has quays on every water. */
    portWaters?: { sea: boolean; riverIds: number[] };
    citadel: boolean;
    plaza: boolean;
    walls: boolean;
    temple: boolean;
    shanty: boolean;
  };
  frame: {
    regionalMode?: boolean;
    /** Display origin relative to the FMG burg, in local metres. */
    urbanCenterOffsetMeters?: [number, number];
    /** Local metre bounds that frame fitting must retain. */
    requiredBounds?: RequiredSiteBounds;
    originMapUnits: [number, number];
    metersPerMapUnit: number;
    extentMeters: number;
    /** The town's own window when FMG widened the window to the meshless editor's generation range. */
    townExtentMeters?: number;
    cityRadiusMeters: number;
  };
  /**
   * In-world date when the descriptor was exported. City Editor draws the trees of this month by
   * default (docs/plan/bv-tree-seasonal-appearance.md §8). Absent in older descriptors.
   */
  date?: { year: number; month: number };
  climate: {
    temperatureC: number;
    /** Monthly mean temperatures at the burg's grid cell, January first. Absent: trees keep one look. */
    monthlyMeanTemperatureC?: number[];
    /** Unrounded rain/snow water equivalent, January first. Optional in legacy descriptors. */
    annualPrecipitationMm?: number;
    monthlyPrecipitationMm?: number[];
    precipitationModelVersion?: string;
    precipitationSeasonalitySource?: import("@/utils/precipitationSeasonality").PrecipitationSeasonalitySource;
    precipitationSeasonalityConfidence?: number;

    biomeId: number;
    biomeKey?: string;
    biomeName?: string;
    biomeColor?: string;
    /**
     * Compass bearing the wind blows toward: 0 = north, clockwise
     * (same sense as road `entryAzimuthDeg`). Absent: windmills keep a seeded facing.
     */
    prevailingWindDeg?: number;
    /**
     * Monthly 8-sector wind rose at the burg's grid cell (docs/plan/wind-aspect-climate-variability.md
     * §5.8). Sectors N, NE, … NW are directions the wind blows FROM. Absent in older descriptors.
     */
    windRose?: {
      sectors: string[];
      /** 12 entries, January first. */
      monthly: { frequency: number[]; meanSpeed: number[]; calmFraction: number }[];
      annual: { frequency: number[]; meanSpeed: number[]; calmFraction: number };
      /** Bearing the wind blows TOWARD carrying most wind power over the year. */
      prevailingTowardDeg: number;
    };
  };
  biome?: BurgSiteBiome;
  terrain: BurgSiteTerrain;
  /** Total supported crossing allowance; old span-named values are migrated by the shared policy. */
  transport?: BridgeTransport;
  /** Historical period / era from FMG (e.g. "ageOfExploration"). */
  historicalPeriod?: import("@/city-editor/types/primitives").HistoricalPeriod;
  rivers: BurgSiteRiver[];
  waterbody: BurgSiteWaterbody | null;
  regionalSurface?: BurgSiteRegionalSurface;
  roads: BurgSiteRoadEntry[];
  suggestedGates: number;
  suggestedArchetype: BurgSiteArchetype;
  /** Absent when Economy is off or the hand-off predates the profile. Generation then stays as it was. */
  economy?: import("./burgSiteEconomy").BurgSiteEconomy;
}

export type BurgSiteArchetype = "harbor" | "riverCrossing" | "hillTop" | "crossroads";

export interface BurgSiteRiver {
  /** Estimated local water depth, not a surveyed navigation depth. */
  depthMeters?: number | null;
  /** FMG estimate at the burg cell, or nearest sampled river cell. */
  hydrology?: import("@/types/models").RiverCellHydrology & { cellId: number };
  navigationVessel?: import("@/utils/riverCrossing.types").NavigationVessel;
  crossing?: import("@/utils/riverCrossing.types").RiverCrossingPlan;
  riverId: number;
  name: string;
  type: string;
  /** True physical width (m) at the closest approach to the town center. */
  widthMeters: number;
  /** Downstream flow azimuth at the closest approach (compass degrees). */
  axisAzimuthDeg: number;
  /** Unsigned distance (m) from the town center to the physical centerline. */
  offsetMeters: number;
  /** offsetMeters / cityRadiusMeters. 0 → bisects the town, >= 1 → outside the core. */
  offsetRatio: number;
  /** Which bank the town center sits on, looking downstream. */
  cityBank: "left" | "right";
  /** True when the centerline passes inside the city radius. */
  crossesSite: boolean;
  /** FMG world truth: the river flows through the burg's own cell. */
  throughBurgCell: boolean;
  /** Physical map-geometry distance; equal to offsetMeters in new exports. */
  rawOffsetMeters: number;
  /** Legacy bank-translation flag. New FMG exports always set false. */
  snappedToBank: boolean;
  /** The real bank does not fit the display budget. Do not invent a nearer river. */
  frontage?: "beyond-budget";
  /** Centerline polyline(s) clipped to the window, upstream → downstream, local meters. */
  segments: { points: [number, number][]; widthsMeters: number[] }[];
  parentRiverId: number | null;
  leftBankSegments: [number, number][][];
  rightBankSegments: [number, number][][];
  /** FMG cell elevations a few cells up and down the river from the burg, in `segments` order.
   * The local heightfield is one cell wide, so City Editor orients its centreline from this. */
  flowElevation?: { upstreamMeters: number; downstreamMeters: number };
  downstream: {
    terminal: "ocean" | "lake" | "mapEdge" | "confluence" | "unknown";
    distanceMeters: number;
    bearingDeg: number;
  };
}

export interface BurgSiteRoadEntry {
  /** World connection identity, independent of display clipping. */
  approachId?: string;
  sharedCrossingId?: number;
  sharedRouteIds?: number[];
  nextBurgs?: BurgSiteRoadNextBurg[];
  /** Full shared crossing and far-bank branch, kept separate from the common CE entrance. */
  sharedBranches?: { routeId: number; path: [number, number][]; nextBurg: BurgSiteRoadNextBurg | null }[];
  routeId: number;
  /** "roads" | "trails" | "searoutes". */
  group: string;
  name?: string;
  /** Azimuth where the leg crosses the city radius — a gate-candidate direction. */
  entryAzimuthDeg: number;
  /** False when the route terminates inside the city radius. */
  reachesEdge: boolean;
  /** Leg polyline from the town center outward, clipped to the window, local meters. */
  path: [number, number][];
  nextBurg: BurgSiteRoadNextBurg | null;
  /** Route.traffic. Absent when the world route has no recorded departures. */
  traffic?: number;
  /** 0..1 among land routes that have traffic. */
  trafficRank?: number;
  /**
   * This approach's measured traffic from the Economy approach ledger
   * (docs/plan/approach-traffic-observatory.md §4, §7.3). `share` is its part of the town's
   * cargo slots plus pass-through departures, 0..1. Read by CE only with
   * `approachGrowthSource: "traffic"`.
   */
  approachTraffic?: { cargoSlots: number; through: number; share: number };
  /**
   * Gate character (docs/plan/approach-commerce-quarters.md §5): ledger, prior, or a blend.
   * Same values as `observe/gates`. City Editor drops the field unless approach commerce is on.
   */
  approachProfile?: ApproachProfile;
}

export interface BurgSiteRoadNextBurg {
  id: number;
  name: string;
  distanceMeters: number;
  stateId?: number;
  stateName?: string;
  isDomestic?: boolean;
  diplomacyRelation?:
    | "domestic"
    | "Ally"
    | "Friendly"
    | "Neutral"
    | "Suspicion"
    | "Enemy"
    | "Unknown"
    | "Rival"
    | "Vassal"
    | "Suzerain";
  population?: number;
  scale?: "hamlet" | "village" | "town" | "city";
  role?: "generic" | "granary" | "market" | "fortress" | "capital";
  capital?: boolean;
  walls?: boolean;
  citadel?: boolean;
  treasury?: number;
  wealth?: number;
}

export interface BurgSiteWaterbody {
  kind: "ocean" | "lake";
  name?: string;
  group?: string;
  isPort: boolean;
  /** Azimuth from the town center toward the adjacent water. */
  shoreAzimuthDeg: number;
  /** Shortest distance from the FMG burg center to the surveyed shoreline, in meters. */
  shoreDistanceMeters?: number;
  /** Shoreline polylines clipped to the window, local meters. Water on the haven side. */
  shoreline: [number, number][][];
  /** Per `shoreline` run, the side of its travel direction that is water. */
  shorelineWaterSide?: ("left" | "right")[];
}

export interface BurgSiteTerrain {
  elevationMeters: number;
  downhillAzimuthDeg: number | null;
  gradePercent: number;
  heightfield: {
    size: number;
    spacingMeters: number;
    elevationsMeters: number[];
    waterMask: (0 | 1)[];
  };
}
