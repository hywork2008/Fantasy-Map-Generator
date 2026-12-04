/**
 * Coastal temperature effects of the main warm and cold ocean currents (and the Mediterranean as an
 * inland sea), used to bake the global anomaly raster for Earth-region templates.
 * See docs/plan/ocean-current-temperature-correction.md §3. All values are uncalibrated first guesses.
 *
 * Values are anomalies against the real-world zonal mean (not against FMG's latitude baseline).
 * `amplitudeC` changes the seasonal half-amplitude (summer − winter of that hemisphere, halved):
 * negative means milder winters and/or cooler summers.
 */
import { sha256Bytes } from "../utils/sha256";

export interface OceanCurrentClimateVertex {
  /** Degrees, east positive. */
  readonly lon: number;
  /** Degrees, north positive. */
  readonly lat: number;
  /** Coastal annual-mean anomaly against the zonal mean, °C. */
  readonly annualC: number;
  /** Change of the seasonal half-amplitude, °C. */
  readonly amplitudeC: number;
}

export type OceanCurrentClimateKind = "warm" | "cold" | "inland-sea";

export interface OceanCurrentClimateEffect {
  readonly id: string;
  readonly kind: OceanCurrentClimateKind;
  /** Current axis, ordered downstream. Values are interpolated linearly along it. */
  readonly path: readonly OceanCurrentClimateVertex[];
  /** Gaussian width of the effect across the axis at sea. */
  readonly seaHalfWidthKm: number;
  /** e-folding distance over land. */
  readonly inlandReachKm: number;
  /** Elevation above which each step inland is damped further. */
  readonly barrierM?: number;
  /** Factor (0–1] applied on entering each cell above `barrierM`. */
  readonly barrierFactor?: number;
  readonly confidence: "high" | "medium" | "low";
  readonly sources: readonly string[];
}

type ValueColumn = number | readonly number[];

/** Builds a path; a scalar column applies to every vertex, an array must match the vertex count. */
function axis(
  points: readonly (readonly [number, number])[],
  annualC: ValueColumn,
  amplitudeC: ValueColumn
): OceanCurrentClimateVertex[] {
  const at = (column: ValueColumn, index: number, name: string) => {
    if (typeof column === "number") return column;
    if (column.length !== points.length)
      throw new Error(`${name} has ${column.length} values for ${points.length} vertices`);
    return column[index];
  };
  return points.map(([lon, lat], index) => ({
    lon,
    lat,
    annualC: at(annualC, index, "annualC"),
    amplitudeC: at(amplitudeC, index, "amplitudeC")
  }));
}

const NORMALS_EUROPE =
  "WMO 1991–2020 climate normals (approximate): Brest, London, Dublin, Bergen, Tromsø, Warsaw, Moscow";
const NORMALS_AMERICAS = "NOAA NCEI / national 1991–2020 normals (approximate): San Francisco, Lima, Nain";
const NORMALS_AFRICA = "WMO 1991–2020 climate normals (approximate): Walvis Bay, Nouadhibou, Durban";
const NORMALS_JAPAN = "JMA 1991–2020 normals (approximate): Nemuro, Kagoshima";
const NORMALS_MEDITERRANEAN = "WMO 1991–2020 climate normals (approximate): Rome, Athens";
const ZONAL_MEAN = "Zonal annual-mean surface air temperature (reanalysis climatology, approximate)";
const SEAGER_2002 =
  "Seager et al. 2002, Is the Gulf Stream responsible for Europe's mild winters? Q. J. R. Meteorol. Soc. 128";

export const OCEAN_CURRENT_CLIMATE_EFFECTS: readonly OceanCurrentClimateEffect[] = [
  {
    id: "north-atlantic-drift",
    kind: "warm",
    path: axis(
      [
        [-45, 45],
        [-25, 48],
        [-10, 50],
        [-6, 57],
        [3, 62],
        [12, 68],
        [17, 72],
        [35, 71],
        [12, 78]
      ],
      [2, 4, 7.5, 8, 10, 14.5, 14.5, 10, 12],
      [-2, -3, -4, -4, -5, -5, -6, -6, -6]
    ),
    seaHalfWidthKm: 500,
    inlandReachKm: 2000,
    barrierM: 1500,
    barrierFactor: 0.7,
    confidence: "high",
    sources: [NORMALS_EUROPE, ZONAL_MEAN, SEAGER_2002]
  },
  {
    id: "irminger",
    kind: "warm",
    path: axis(
      [
        [-30, 58],
        [-22, 63],
        [-18, 66]
      ],
      [8, 10, 9],
      -5
    ),
    seaHalfWidthKm: 300,
    inlandReachKm: 300,
    barrierM: 1000,
    barrierFactor: 0.5,
    confidence: "medium",
    sources: [ZONAL_MEAN, "Icelandic Met Office normals (approximate): Reykjavík"]
  },
  {
    id: "gulf-stream",
    kind: "warm",
    path: axis(
      [
        [-80, 26],
        [-75, 35],
        [-65, 39],
        [-50, 42]
      ],
      [1.5, 2.5, 3, 3],
      -1
    ),
    seaHalfWidthKm: 250,
    inlandReachKm: 80,
    confidence: "medium",
    sources: [ZONAL_MEAN, SEAGER_2002]
  },
  {
    id: "alaska",
    kind: "warm",
    path: axis(
      [
        [-130, 48],
        [-131, 53],
        [-136, 57],
        [-148, 59],
        [-160, 56]
      ],
      [4.5, 5.5, 6, 5, 4],
      -4
    ),
    seaHalfWidthKm: 400,
    inlandReachKm: 200,
    barrierM: 1500,
    barrierFactor: 0.3,
    confidence: "high",
    sources: [ZONAL_MEAN, "NOAA NCEI 1991–2020 normals (approximate): Sitka, Juneau, Kodiak"]
  },
  {
    id: "kuroshio",
    kind: "warm",
    path: axis(
      [
        [122, 24],
        [130, 30],
        [138, 34],
        [145, 36]
      ],
      [1, 1, 1.5, 1.5],
      -1
    ),
    seaHalfWidthKm: 200,
    inlandReachKm: 60,
    barrierM: 1000,
    barrierFactor: 0.5,
    confidence: "medium",
    sources: [NORMALS_JAPAN, ZONAL_MEAN]
  },
  {
    id: "tsushima",
    kind: "warm",
    path: axis(
      [
        [129, 34],
        [135, 38],
        [140, 42]
      ],
      1,
      -0.5
    ),
    seaHalfWidthKm: 150,
    inlandReachKm: 60,
    barrierM: 1000,
    barrierFactor: 0.5,
    confidence: "low",
    sources: [NORMALS_JAPAN, ZONAL_MEAN]
  },
  {
    id: "east-australian",
    kind: "warm",
    path: axis(
      [
        [154, -24],
        [152, -32],
        [151, -37]
      ],
      [1.5, 2, 1.5],
      -1
    ),
    seaHalfWidthKm: 250,
    inlandReachKm: 100,
    barrierM: 1000,
    barrierFactor: 0.5,
    confidence: "medium",
    sources: [ZONAL_MEAN, "Bureau of Meteorology normals (approximate): Brisbane, Sydney"]
  },
  {
    id: "agulhas",
    kind: "warm",
    path: axis(
      [
        [36, -24],
        [31, -30],
        [25, -35]
      ],
      [1.5, 2.5, 1.5],
      -1
    ),
    seaHalfWidthKm: 250,
    inlandReachKm: 100,
    barrierM: 1500,
    barrierFactor: 0.5,
    confidence: "medium",
    sources: [NORMALS_AFRICA, ZONAL_MEAN]
  },
  {
    id: "brazil",
    kind: "warm",
    path: axis(
      [
        [-38, -15],
        [-43, -23],
        [-48, -30]
      ],
      [1, 2, 1.5],
      -0.5
    ),
    seaHalfWidthKm: 300,
    inlandReachKm: 150,
    barrierM: 1000,
    barrierFactor: 0.5,
    confidence: "medium",
    sources: [ZONAL_MEAN, "INMET normals (approximate): Rio de Janeiro"]
  },
  {
    id: "california",
    kind: "cold",
    path: axis(
      [
        [-125, 42],
        [-123, 38],
        [-118, 33],
        [-114, 27]
      ],
      [-1, -1.5, -1, -1.5],
      -3.5
    ),
    seaHalfWidthKm: 300,
    inlandReachKm: 60,
    barrierM: 800,
    barrierFactor: 0.3,
    confidence: "high",
    sources: [NORMALS_AMERICAS, ZONAL_MEAN]
  },
  {
    id: "humboldt",
    kind: "cold",
    path: axis(
      [
        [-74, -40],
        [-72, -30],
        [-71, -20],
        [-77, -12],
        [-81, -5],
        [-82, -1]
      ],
      [-1, -3, -4.5, -6, -5, -3],
      0
    ),
    seaHalfWidthKm: 400,
    inlandReachKm: 80,
    barrierM: 1000,
    barrierFactor: 0.2,
    confidence: "high",
    sources: [NORMALS_AMERICAS, ZONAL_MEAN]
  },
  {
    id: "benguela",
    kind: "cold",
    path: axis(
      [
        [18, -34],
        [15, -28],
        [14, -23],
        [12, -18],
        [12, -15]
      ],
      [-0.5, -3.5, -4.5, -4, -2],
      -1
    ),
    seaHalfWidthKm: 300,
    inlandReachKm: 80,
    barrierM: 1000,
    barrierFactor: 0.3,
    confidence: "high",
    sources: [NORMALS_AFRICA, ZONAL_MEAN]
  },
  {
    id: "canary",
    kind: "cold",
    path: axis(
      [
        [-10, 36],
        [-12, 30],
        [-17, 21],
        [-17, 15]
      ],
      [0, -1.5, -3, -1.5],
      -1
    ),
    seaHalfWidthKm: 300,
    inlandReachKm: 100,
    barrierM: 1500,
    barrierFactor: 0.5,
    confidence: "medium",
    sources: [NORMALS_AFRICA, ZONAL_MEAN]
  },
  {
    id: "labrador",
    kind: "cold",
    path: axis(
      [
        [-62, 60],
        [-58, 55],
        [-52, 48],
        [-55, 44]
      ],
      [-3, -4, -3, -2],
      0
    ),
    seaHalfWidthKm: 300,
    inlandReachKm: 300,
    confidence: "medium",
    sources: [NORMALS_AMERICAS, ZONAL_MEAN]
  },
  {
    id: "oyashio",
    kind: "cold",
    path: axis(
      [
        [163, 55],
        [155, 48],
        [146, 43],
        [142, 39]
      ],
      [-3, -4, -4.5, -2.5],
      0
    ),
    seaHalfWidthKm: 300,
    inlandReachKm: 100,
    barrierM: 1000,
    barrierFactor: 0.5,
    confidence: "medium",
    sources: [NORMALS_JAPAN, ZONAL_MEAN]
  },
  {
    id: "somali-oman-upwelling",
    kind: "cold",
    path: axis(
      [
        [51, 10],
        [55, 17],
        [58, 20]
      ],
      [-0.5, -1, -0.5],
      -3
    ),
    seaHalfWidthKm: 250,
    inlandReachKm: 60,
    barrierM: 800,
    barrierFactor: 0.3,
    confidence: "low",
    sources: [ZONAL_MEAN, "WMO 1991–2020 climate normals (approximate): Salalah"]
  },
  {
    id: "mediterranean",
    kind: "inland-sea",
    path: axis(
      [
        [-5, 36],
        [3, 38.5],
        [12, 39],
        [18, 37],
        [25, 35.5],
        [33, 34]
      ],
      [2.5, 3, 3.5, 3.5, 3.5, 3],
      -1.5
    ),
    seaHalfWidthKm: 450,
    inlandReachKm: 150,
    barrierM: 1000,
    barrierFactor: 0.5,
    confidence: "low",
    sources: [NORMALS_MEDITERRANEAN, ZONAL_MEAN]
  }
];

/** JSON with object keys sorted, so the hash ignores key order, comments and formatting. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * SHA-256 (hex) of the effect table, written into the baked raster header. The runtime and the raster
 * test compare it so an edited table without a re-baked raster is caught (docs §4-5).
 */
export function oceanCurrentClimateTableHash(
  effects: readonly OceanCurrentClimateEffect[] = OCEAN_CURRENT_CLIMATE_EFFECTS
): string {
  const digest = sha256Bytes(new TextEncoder().encode(canonicalJson(effects)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}
