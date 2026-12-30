import type { HistoricalPeriod, Point } from "@/city-editor/types/primitives";
import type { VectorGeneration, VectorSite } from "./generation";
import type { VectorBuilding, VectorUrban } from "./urban";

export type VectorHandleMode = "corner" | "aligned" | "symmetric";
export type VectorSegment = (
  | { id: string; kind: "line"; from: Point; to: Point }
  | { id: string; kind: "cubic"; from: Point; control1: Point; control2: Point; to: Point }
) & { startMode?: VectorHandleMode };

export interface CurveAnchor {
  pathId: string;
  segmentId: string;
  t: number;
}

export type VectorPreset = {
  kind: "preset";
  center: Point;
  widthMeters: number;
  heightMeters: number;
  /** Bearing of the local width axis: north 0, clockwise. */
  bearingDegrees: number;
  cornerRadiusMeters?: number;
} & ({ preset: "ellipse" | "rectangle" } | { preset: "polygon"; sides: number });

export type VectorPathSource =
  | VectorPreset
  | {
      kind: "curve";
      closed: boolean;
      segments: VectorSegment[];
      freehandToleranceMeters?: number;
    };

export interface WidthStation {
  anchor: CurveAnchor;
  leftMeters: number;
  rightMeters: number;
}

export interface VectorPath {
  id: string;
  revision: number;
  role: "road" | "river" | "wall";
  origin: "imported" | "automatic" | "manual";
  editPolicy: "fixed" | "editable";
  source: VectorPathSource;
  width: { leftMeters: number; rightMeters: number; stations: WidthStation[]; interpolation?: "linear" };
}

export interface VectorNode {
  id: string;
  position: Point;
  anchors: CurveAnchor[];
}

export interface VectorRoadEdge {
  id: string;
  pathId: string;
  fromNodeId: string;
  toNodeId: string;
  from: CurveAnchor;
  to: CurveAnchor;
}

export interface VectorGate {
  id: string;
  wallPathId: string;
  nodeId: string;
  anchor: CurveAnchor;
  widthMeters: number;
  kind: "passage" | "water";
  circuitId?: string;
}

export interface VectorBridge {
  id: string;
  roadPathId: string;
  /** Absent on a dry bridge (docs/plan/ce-meshless-dry-bridge.md): it spans a ditch or a valley, not a river. */
  riverAnchor?: CurveAnchor;
  from: CurveAnchor;
  to: CurveAnchor;
  /** A dry bridge's walking surface at `from` and `to`, in the relief's metres; a river's bridge stands on its banks. */
  deckMeters?: [number, number];
  structure: "stone" | "timber";
  dryLandingMeters: number;
  editPolicy: VectorPath["editPolicy"];
}

export interface VectorWallCircuit {
  id: string;
  pathId: string;
  parentCircuitId?: string;
}

export interface VectorRegion {
  use?: import("./urban").VectorUse;
  density?: number;
  maxHeightMeters?: number;
  id: string;
  kind: "district" | "reservation" | "forest" | "farm" | "park" | "cemetery";
  outer: Point[];
  holes: Point[][];
}

export interface VectorPlacement {
  id: string;
  modelId: string;
  position: Point;
  facingDegrees: number;
  origin: VectorPath["origin"];
  editPolicy: VectorPath["editPolicy"];
  site: { outer: Point[]; holes: Point[][] };
  accesses: CurveAnchor[];
  appearance?: {
    quality: import("@/buildings/placementContract").PlacementQuality;
    palette?: import("@/buildings/medieval/marketAppearance").MarketPalette;
    activity?: "market-day" | "closed";
  };
  building?: VectorBuilding;
  /** The model is drawn mirrored across its local x axis (a tannery keeps its intake upstream on either bank). */
  mirrored?: boolean;
  /** A trade workhome's or a guild house's street front (docs/plan/bv-workhome-facade-variation.md §4.7, W5b); a
   * workhome saved without one keeps the Codex study it was sized on. */
  exterior?: import("@/buildings/medieval/streetHouses").StreetHouseExterior;
  display?: {
    kind: "housing" | "facility" | "landmark" | "object";
    /** Only of a plain outline (`massing`), as `VectorBuilding.heightMeters`. */
    heightMeters?: number;
    footprint: import("./generation").VectorPolygon[];
    provenance: "copied" | "massing";
    note: string;
    dwellings?: number;
  };
}

/** Saved geometry ledger. No editable cell mesh or render-time generation. */
/** A fort's stronghold as its ground was built (`StrongholdBlueprint`). */
export interface VectorFortStrongholdSummary {
  reliefClass: import("@/city-editor/types/generationSettings").FortReliefClass;
  archetype: import("@/city-editor/types/generationSettings").FortTerrainArchetype;
  /** The castle over the lowest ground near it; in a fort saved before 2026-12-23, over its foot hub. */
  castleRiseMeters: number;
  /** The rise the class and `Relief scale` asked for, where the caps held it lower (`fort-relief-capped`). */
  askedRiseMeters?: number;
}

/** Summary of a Terrain-mode heightmap generation (docs/plan/ce-meshless-terrain-mode.md §5.1). */
export interface VectorTerrainSummary {
  archetype: import("@/city-editor/types/generationSettings").TerrainArchetype;
  reliefClass: import("@/city-editor/types/generationSettings").TerrainReliefClass;
  minElevationMeters: number;
  maxElevationMeters: number;
  riverCount: number;
  lakeCount: number;
  hasCoast: boolean;
}

export interface VectorCityDocument {
  format: "fmg-vector-city";
  version: 8;
  revision: number;
  frame: {
    extentMeters: number;
    /** The map the town's size gives (multiplier 1), where it differs from the map: read where the map's size stands
     * for the town's (docs/plan/ce-meshless-widened-frame.md §10.2). Absent: the map itself. */
    townExtentMeters?: number;
    /** A document generated on a range wider than its map, until it is cut to this map (plan §10.2, step 4). */
    mapExtentMeters?: number;
    /** The generation range of a document cut to its map: its ground and waters, laid on it, are read on it. */
    rangeExtentMeters?: number;
  };
  context: {
    historicalPeriod: HistoricalPeriod;
    targetPopulation: number;
    bridgeSkewTier?: 0 | 1 | 2;
    /** The map's multiplier Generate city was asked for (docs/plan/ce-meshless-widened-frame.md §13). Absent: 1. */
    frameScale?: number;
    /** The generation range in site radii Generate city was asked for (plan §13). Absent: 10. */
    frameLimit?: number;
    /** The settlement group the city was generated as (docs/plan/ce-meshless-burg-group-generation.md §4.1); the
     * group chosen, `auto` included, stays in `requestedSettings`. */
    settlementGroup?: import("@/city-editor/types/generationSettings").ResolvedSettlementGroup;
    /** An unwalled town laid out in uneven blocks along its main roads (docs/plan/ce-meshless-unwalled-irregular-town.md):
     * the skeleton lays its roads first, then its land, its civic centre and its streets. `radiusMeters`: the round site
     * holding the land it needs, on which its roads are routed. Absent: the town is laid on its site as given. */
    townPlan?: {
      kind: "patches";
      radiusMeters: number;
      civic: import("./generation").VectorCivicOptions;
      /** The land the town took first, from its centre: its core, where an open round town's is the middle of its disc.
       * Set with its blocks; absent in a town laid out before it was kept. */
      core?: import("./generation").VectorPolygon[];
      /** Land at the town's edge its houses left, given back to the fields by the urban pass. */
      vacant?: import("./generation").VectorPolygon[];
    };
    /** The stronghold a fort's ground was built for (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §5.2,
     * §13), shown beside its `Relief scale`. Absent: no stronghold ground. */
    fortStronghold?: VectorFortStrongholdSummary;
    /** Summary of the Terrain-mode heightmap document (docs/plan/ce-meshless-terrain-mode.md §5.1). */
    terrainSummary?: VectorTerrainSummary;
    /** Mesh-editor generation settings the city was requested with (native v8), without the FMG descriptor,
     * which the site keeps. Kept as given, so settings meshless cannot generate yet are shown, not lost. */
    requestedSettings?: Omit<import("@/city-editor/types/generation").GenerationSettings, "descriptor">;
  };
  paths: Record<string, VectorPath>;
  connections: {
    nodes: Record<string, VectorNode>;
    edges: Record<string, VectorRoadEdge>;
    gates: Record<string, VectorGate>;
    circuits: Record<string, VectorWallCircuit>;
    bridges: Record<string, VectorBridge>;
    wallRoads: Record<
      string,
      { id: string; pathId: string; outerCircuitId: string; innerCircuitId: string; clearanceMeters: number }
    >;
  };
  regions: Record<string, VectorRegion>;
  placements: Record<string, VectorPlacement>;
  site?: VectorSite;
  generation?: VectorGeneration;
  urban?: VectorUrban;
  environment?: import("./environment").VectorEnvironment;
  /** Generated districts, street blocks and houses (native v8). Houses here are not in `placements`. */
  fabric?: import("./fabric").VectorFabric;
  legacyCopy?: {
    sourceJson: string;
    report: { id: string; status: "converted" | "snapshot" | "unsupported"; category: string; reason: string }[];
  };
  recipe: { algorithm: "vector-city-v1"; seed: string };
}
