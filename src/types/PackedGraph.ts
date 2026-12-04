import type { Quadtree } from "d3";
import type {
  Burg,
  Culture,
  Dungeon,
  FrontierFort,
  IceElement,
  LavaFlow,
  Marker,
  Monster,
  PackedGraphFeature,
  Province,
  PrunedRoute,
  Race,
  Religion,
  River,
  Route,
  State,
  SubterraneanDomain,
  Zone
} from "./models";
import type { SettlementFoundationPlan } from "./settlementFoundation";
import type { WorldLanguages } from "./worldLanguages";

export type TypedArray = Uint8Array | Uint16Array | Uint32Array | Int8Array | Int16Array | Float32Array | Float64Array;

export interface PackedGraphCells {
  i: TypedArray; // cell indices
  c: number[][]; // neighboring cells
  v: number[][]; // neighboring vertices
  p: [number, number][]; // cell polygon points
  b: TypedArray; // cell is on border
  h: TypedArray; // cell heights
  q: Quadtree<[number, number, number]>; // cell quadtree index
  /** Terrain type */
  t: TypedArray; // cell terrain types
  r: TypedArray; // river id passing through cell
  /** Next land river cell downstream, or -1 at a mouth / terminal reach. */
  riverDownstream?: Int32Array;
  f: TypedArray; // feature id occupying cell
  fl: TypedArray; // flux presence in cell
  s: TypedArray; // cell suitability
  pop: TypedArray; // cell population
  conf: TypedArray; // cell water confidence
  haven: TypedArray; // cell is a haven
  g: TypedArray; // cell ground type
  culture: TypedArray; // cell culture id
  /**
   * Cell biome code (catalog-local index). Read meaning via BiomesData.keys /
   * definitions — never compare codes by numeric range.
   */
  biomeCode: TypedArray;
  /**
   * Coastal habitat attribute (land coast cells). Catalog-local code; see
   * `CoastalHabitatKey` / coastalHabitatCatalog. Does not replace biome.
   */
  coastalHabitat: TypedArray;
  /**
   * Nearshore habitat attribute (shallow water cells). Catalog-local code; see
   * `NearshoreHabitatKey` / coastalHabitatCatalog.
   */
  nearshoreHabitat: TypedArray;
  /**
   * Optional attribute layers (Phase 4). Climate biome stays separate.
   * `forestCover` is the cell's potential forest capacity (0..1); the live
   * amount of standing timber is exposed as simulation-owned `forestStock`.
   * Other columns use catalog-local codes from biomeAttributes types.
   */
  forestCover?: Float32Array;
  /**
   * Live standing forest stock, 0..forestCover. The array is owned by
   * SimulationContext and exposed here only as a compatibility adapter.
   */
  forestStock?: Float32Array;
  forestCondition?: TypedArray;
  canopy?: TypedArray;
  landCover?: TypedArray;
  specialFeature?: TypedArray;
  harbor: TypedArray; // cell harbour presence
  /** Water cell enclosure score, 0 (open ocean) - 100 (fully landlocked); 0 for land cells. Debug-only. */
  enclosure: TypedArray;
  burg: TypedArray; // cell burg id
  religion: TypedArray; // cell religion id
  state: TypedArray; // cell state id
  area: TypedArray; // cell area
  province: TypedArray; // cell province id
  routes: Record<number, Record<number, number>>;
  danger: TypedArray; // cell threat/danger level
  /**
   * Highest monster rarity whose radius still covers the cell (0 = none).
   * Written by danger rebuild. Missing on old saves until the next rebuild.
   * Spec: docs/plan/dnd/danger-calculation.md
   */
  threatRarity?: Uint8Array;
  /**
   * Wild land class for unclaimed land (Phase 3 oikoumene).
   * 0 none (ocean/governed), 1 claimable_frontier, 2 wild_margin, 3 monster_domain.
   * See `src/generators/wildLandTags.ts`.
   */
  wildLand?: TypedArray;
  capacity: TypedArray; // cell population carrying capacity
  /** Food-derived rural capacity; lower than `capacity` where subsistence is sparse. */
  subsistenceCapacity?: Float32Array;
  /** Baseline fishing, pastoral, and foraging capacity, before agricultural food is reconciled annually. */
  subsistenceNonAgriculturalCapacity?: Float32Array;
  /** Milk-and-meat diet share where rain is too heavy for grain (economy ruralDiet.ts); runtime, recomputed annually. */
  wetPastoralDietShare?: Float32Array;
  /** Part of wetPastoralDietShare the cell's herds actually supply (economy herdDiet.ts); runtime, recomputed annually. */
  herdDietShare?: Float32Array;
  /** Dominant livelihood code from `subsistenceCapacity.ts`; 0 means no stable local subsistence. */
  livelihood?: Uint8Array;
  children: TypedArray; // cell children pop
  maleAdults: TypedArray; // cell male adults pop
  femaleAdults: TypedArray; // cell female adults pop
  elders: TypedArray; // cell elders pop
  /**
   * Underground realm columns (docs/plan/underground-realm-and-supernatural-areas.md §2.1).
   * Absent on non-Fantasy maps and legacy saves — treat as "no underground geography".
   */
  /** Cavity fraction 0..1, from geology + hash jitter (+ any dwarven excavation added later). */
  subterraneanVoid?: Float32Array;
  /** Deepest reachable layer at this cell: 0 none, 1 shallow, 2 deep, 3 abyssal. */
  subterraneanReach?: Uint8Array;
  /** SubterraneanDomain id occupying this cell's underside (0 = none). Indexes pack.subterraneanDomains. */
  subterraneanDomain?: Uint16Array;
  /** Food-derived capacity contributed by the underground food web (§4). Additive with surface subsistence. */
  subterraneanCapacity?: Float32Array;
}

export interface PackedGraphVertices {
  i: TypedArray; // vertex indices
  c: [number, number, number][]; // neighboring cells
  v: number[][]; // neighboring vertices
  x: TypedArray; // x coordinates
  y: TypedArray; // y coordinates
  p: [number, number][]; // vertex points
}

export interface PackedGraph {
  /** Compatibility accessor; canonical owner is simulation.landUse. */
  landUse?: import("./landUse").LandUseSnapshot;
  cells: PackedGraphCells;
  vertices: PackedGraphVertices;
  rivers: River[];
  /**
   * Downhill lava flows from active volcanic craters. Absent/empty on maps with no active
   * volcanoes and on saves from before this field existed.
   */
  lavaFlows?: LavaFlow[];
  features: PackedGraphFeature[];
  burgs: Burg[];
  states: State[];
  cultures: Culture[];
  languageWorld?: WorldLanguages;
  /**
   * Species / folk table. Culture.race and Character.race index into this array.
   * Absent only on legacy maps until load migration seeds the default catalog.
   */
  races?: Race[];
  routes: Route[];
  /**
   * Debug record of the candidate routes that route generation discarded (impassable river
   * crossing, blocked ship passage) and of the detours built for them. Absent on legacy maps.
   */
  prunedRoutes?: PrunedRoute[];
  /**
   * Harbours (docs/plan/fmg-harbour-model.md §4). Absent until stage H3 makes them the source;
   * before that `services/harbourModel.ts` derives them read-only from the port flags.
   */
  harbours?: import("./harbour").Harbour[];
  /** Debug record of the last harbour-model port check at generation (services/harbourSiting.ts). */
  harbourSiting?: import("../services/harbourSiting").HarbourSettlement;
  /** Debug record of the last harbour-model lane generation (services/harbourLanes.ts, H4b). */
  harbourLanes?: import("../services/harbourLanes").HarbourLaneRecord;
  /** Debug record of the last bank-graph land road generation (services/bankRouteGraph.ts, H5). */
  bankRoutes?: import("../services/bankRouteGraph").BankRouteRecord;
  religions: Religion[];
  zones: Zone[];
  markers: Marker[];
  frontierForts: FrontierFort[];
  ice: IceElement[];
  provinces: Province[];
  monsters: Monster[];
  /**
   * High Fantasy dungeon sites (fixed boss + treasure). Absent/empty on
   * non-fantasy maps. Spec: docs/plan/high-fantasy-dungeons.md
   */
  dungeons?: Dungeon[];
  /**
   * Pre-polity human geography. Absent on legacy and `standard` maps, where
   * the historical all-suitable-cell placement remains the compatibility
   * adapter.
   */
  settlementFoundation?: SettlementFoundationPlan;
  /** River-Port Lab debug generation (docs/plan/river-port-lab.md): options used and unmet quotas. */
  riverPortLab?: {
    options: import("../debug/riverPortLab/labOptions.types").RiverPortLabOptions;
    shortfall: Partial<Record<import("../debug/riverPortLab/classifyRiverSite").LabSiteKind, number>>;
    supply: Partial<Record<import("../debug/riverPortLab/classifyRiverSite").LabSiteKind, number>>;
  };
  /**
   * Underground realm domains (cave systems, Dwarf holds, wild fauna reaches) projected onto
   * surface cells. Absent/empty on non-Fantasy maps and legacy saves.
   * Spec: docs/plan/underground-realm-and-supernatural-areas.md
   */
  subterraneanDomains?: SubterraneanDomain[];
}
