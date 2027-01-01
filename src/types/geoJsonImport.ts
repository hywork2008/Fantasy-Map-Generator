/** Types of the GeoJSON importer (docs/plan/geojson-importer.md): geometry (§5), the file read (§4), the plan. */
import type { HistoricalPeriod } from "./historicalPeriod";

/** `[lon, lat]` in degrees (WGS84), or `[x, y]` on the map once projected. */
export type GeoPosition = readonly [number, number];
/** Ring 0 is the outline; the others are holes. */
export type PolygonRings = readonly (readonly GeoPosition[])[];

export const GEO_JSON_COORDINATE_MODES = ["earth-region", "map-coordinates", "fit-bounds"] as const;
export type GeoJsonCoordinateMode = (typeof GEO_JSON_COORDINATE_MODES)[number];

export interface GeoBounds {
  readonly west: number;
  readonly east: number;
  readonly south: number;
  readonly north: number;
}

export interface MapRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface GeoJsonProjection {
  readonly mode: GeoJsonCoordinateMode;
  /** Kilometres per map pixel north to south, from the degrees shown: the map's own scale setting may differ. */
  readonly kmPerPixel: number;
  toMap(lon: number, lat: number): [number, number];
}

/** One polygon of an area, projected to the map. Parts compete for cells on their own. */
export interface AreaPart {
  readonly rings: PolygonRings;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  /** Area of the outline without the holes, in square pixels. */
  readonly netArea: number;
}

/** A state, province, culture or religion to lay over the land. Results name it by its place in the list. */
export interface ImportArea {
  readonly parts: readonly AreaPart[];
  /** Higher wins where areas overlap; then the smaller part, then the earlier area. Default 0. */
  readonly priority?: number;
}

export interface FillOptions {
  /** `neutral` leaves land outside every polygon unassigned. */
  readonly mode: "nearest-within-km" | "neutral";
  /** How far an area spreads over unassigned land of the same landmass. */
  readonly maxCoastFillKm: number;
  /** Gives landmasses that no polygon reached to the nearest polygon. */
  readonly fillIsolatedIslands: boolean;
  readonly maxIslandFillKm: number;
  /** A larger landmass is not an island to fill. */
  readonly maxIslandCells: number;
}

/** A town to place. `area` is the index of the state the file names, when it names one. */
export interface ImportTown {
  readonly point: GeoPosition;
  readonly area?: number;
  readonly capital?: boolean;
  readonly port?: boolean;
  readonly priority?: number;
  readonly population?: number;
}

export interface TownPlacement {
  /** Index in the list of towns. */
  readonly town: number;
  readonly cell: number;
  /** Map position: the town's own point when it lies in the cell, else the cell's centre. */
  readonly x: number;
  readonly y: number;
  readonly capital: boolean;
  /** Sea or lake of the port; 0 when the town has none there. */
  readonly port: number;
  /** The port is on a navigable river and on no sea or lake. */
  readonly riverPort: boolean;
  /** Distance from the town's own point, 0 when it was not moved. */
  readonly movedKm: number;
}

export type TownIssue =
  /** Skipped: the point is off the map. */
  | "outside-map"
  /** Skipped: no land within the snap distance. */
  | "off-land"
  /** Skipped: every cell within the snap distance has a town. */
  | "cell-occupied"
  /** Placed as an ordinary town: its state has another capital. */
  | "duplicate-capital"
  /** Placed without a port: no shore or navigable river within the snap distance. */
  | "no-shore";

export type AreaIssue = "no-cells" | "below-min-cells";

export interface StateImportOptions {
  readonly fill: FillOptions;
  readonly maxBurgSnapKm: number;
  /** A state left without a cell takes the one under its capital, or under the middle of its largest polygon. */
  readonly ensureCapitalCell: boolean;
  /** States with fewer cells are left out, such as those only touching the map's edge. */
  readonly minStateCells: number;
}

export interface StateImportResult {
  /** For each cell, the index of its state + 1; 0 is unclaimed land or water. */
  readonly owner: Uint16Array;
  /** For each state, its capital's town index, or -1. */
  readonly capitals: readonly number[];
  /** For each state, its centre cell: the capital's, else the owned cell nearest their middle; -1 without cells. */
  readonly centers: readonly number[];
  readonly towns: readonly TownPlacement[];
  readonly townIssues: readonly { readonly town: number; readonly issue: TownIssue }[];
  readonly areaIssues: readonly { readonly area: number; readonly issue: AreaIssue }[];
  /** Land cells no polygon covered, and how many of them stayed unclaimed after filling. */
  readonly uncovered: number;
  readonly unclaimed: number;
}

// ─── The file, read ───────────────────────────────────────────────────────────

export const GEO_JSON_LAYERS = ["state", "province", "burg", "culture", "religion", "marker"] as const;
export type GeoJsonLayer = (typeof GEO_JSON_LAYERS)[number];

export const STATE_FORMS = ["Monarchy", "Republic", "Theocracy", "Union", "Anarchy"] as const;
export type StateForm = (typeof STATE_FORMS)[number];

/** Property names tried in turn for a field; the importer's own name comes first. */
export type GeoJsonField = "name" | "fromYear" | "toYear" | "population" | "stateKey";

export interface GeoJsonImportMapping {
  /** Keeps the features whose years include it. Default: the scenario's own year. */
  readonly targetYear?: number;
  /** Tried before the built-in names. */
  readonly aliases?: Partial<Readonly<Record<GeoJsonField, readonly string[]>>>;
  /** Keeps the features with one of the values. Default: all but Cliopatria's `Type: "RELATION"`. */
  readonly typeFilter?: { readonly field: string; readonly values: readonly string[] };
  /** Features of one name are one state or province. Default true. */
  readonly mergeByName?: boolean;
  /** Leaves out records that only sum up others (Cliopatria's `Components`). Default true. */
  readonly skipComposites?: boolean;
  /** Makes the members of a realm (Cliopatria's `MemberOf`) vassals of the state it is named after. Default true. */
  readonly memberOfAsVassal?: boolean;
}

export interface GeoJsonImportFile {
  readonly name: string;
  readonly text: string;
  /** Layer of the features that do not name one. Default: polygons are states, points are towns. */
  readonly layer?: GeoJsonLayer;
}

interface ParsedFeature {
  readonly key: string;
  readonly name: string;
  readonly priority?: number;
}

interface ParsedArea extends ParsedFeature {
  readonly polygons: readonly PolygonRings[];
  readonly fullName?: string;
  readonly formName?: string;
  readonly color?: string;
  /** Index of the capital in the towns. */
  readonly capital?: number;
}

export interface ParsedState extends ParsedArea {
  readonly form: StateForm;
  readonly type?: string;
  readonly cultureKey?: string;
  readonly religionKey?: string;
  readonly expansionism?: number;
  readonly lock?: boolean;
}

export interface ParsedProvince extends ParsedArea {
  /** Index of its state; absent when the file names none that exists. */
  readonly state?: number;
}

export const TOWN_FACILITIES = ["walls", "citadel", "temple", "plaza", "shanty"] as const;
export type TownFacility = (typeof TOWN_FACILITIES)[number];

export interface ParsedTown extends ParsedFeature {
  readonly position: GeoPosition;
  readonly state?: number;
  readonly province?: number;
  readonly capital?: boolean;
  readonly port?: boolean;
  /** People. */
  readonly population?: number;
  /** The map's own population value, used as it is. */
  readonly fmgPopulation?: number;
  readonly cultureKey?: string;
  readonly type?: string;
  readonly group?: string;
  readonly facilities: Partial<Readonly<Record<TownFacility, boolean>>>;
}

export interface ParsedMarker extends ParsedFeature {
  readonly position: GeoPosition;
  readonly type?: string;
  readonly icon?: string;
  readonly legend?: string;
}

/** Relation of `a` to `b`, both indices of states. The other side follows from it. */
export interface ParsedRelation {
  readonly a: number;
  readonly b: number;
  readonly relation: string;
}

export type GeoJsonIssueCode =
  | "invalid-geometry"
  | "unsupported-geometry"
  | "unsupported-layer"
  | "missing-name"
  | "duplicate-key"
  | "unknown-state"
  | "unknown-province"
  | "unknown-capital"
  | "invalid-property"
  | "invalid-scenario"
  /** The file has several years and none was asked for, so all of them lie over one another. */
  | "year-needed";

export interface GeoJsonIssue {
  readonly code: GeoJsonIssueCode;
  readonly file: string;
  /** Index in the file's features; absent for the file as a whole. */
  readonly feature?: number;
  /** The feature's name, or the field at fault. */
  readonly detail?: string;
}

export interface GeoJsonDocument {
  readonly year?: number;
  readonly historicalPeriod?: HistoricalPeriod;
  readonly targetRegionId?: string;
  readonly attribution?: string;
  readonly states: readonly ParsedState[];
  readonly provinces: readonly ParsedProvince[];
  readonly towns: readonly ParsedTown[];
  readonly markers: readonly ParsedMarker[];
  readonly relations: readonly ParsedRelation[];
  /** Features left out on purpose: other years, relations and summing records. */
  readonly filtered: { readonly year: number; readonly type: number; readonly composite: number };
  readonly issues: readonly GeoJsonIssue[];
}

export type GeoJsonParseError = "invalid-json" | "not-geojson" | "unsupported-crs";

export type GeoJsonParseResult =
  | { readonly ok: true; readonly document: GeoJsonDocument }
  | { readonly ok: false; readonly error: GeoJsonParseError; readonly file: string };

// ─── What importing it would do ───────────────────────────────────────────────

export interface GeoJsonImportReport {
  readonly mode: GeoJsonCoordinateMode;
  /** The file is meant for another Earth region than the map's. */
  readonly otherRegion: boolean;
  /** The climate window was moved, so the weather is another place's. */
  readonly climateMoved: boolean;
  readonly states: {
    readonly placed: number;
    /** Wholly off the map. */
    readonly outside: number;
    readonly leftOut: readonly { readonly name: string; readonly issue: AreaIssue }[];
  };
  readonly provinces: { readonly placed: number; readonly outside: number; readonly leftOut: readonly string[] };
  readonly towns: {
    readonly placed: number;
    readonly outside: number;
    readonly moved: readonly { readonly name: string; readonly km: number }[];
    readonly issues: readonly { readonly name: string; readonly issue: TownIssue }[];
  };
  readonly markers: { readonly placed: number; readonly outside: number };
  readonly land: number;
  readonly uncovered: number;
  readonly unclaimed: number;
}

export interface GeoJsonImportPlan {
  readonly states: StateImportResult;
  readonly provinces: {
    /** For each cell, the index of its province + 1, or 0. */
    readonly owner: Uint16Array;
    /** For each province, the index of its state, or -1. */
    readonly states: readonly number[];
  };
  /** For each marker, its cell and place, or null off the map. */
  readonly markers: readonly ({ readonly cell: number; readonly x: number; readonly y: number } | null)[];
  readonly report: GeoJsonImportReport;
}
