/** Types of the GeoJSON importer's geometry core (docs/plan/geojson-importer.md §5). */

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
  /** Water feature of the port; 0 when the town has none. */
  readonly port: number;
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
  /** Placed without a port: no shore within the snap distance. */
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
