import { growthRandom } from "@/utils/urbanMorphology";
import type { PaperTexture } from "./paperTexture";
import type { VectorRenderSurface } from "./renderDataTypes";

/**
 * Looks of the meshless editor's 2D map (docs/plan/ce-meshless-map-styles.md). `standard` keeps the colours of the
 * render data; `parchment` is an old illuminated town plan: terracotta roofs, cream streets, grey-green water.
 */
export const VECTOR_MAP_STYLES = ["standard", "parchment"] as const;
export type VectorMapStyle = (typeof VECTOR_MAP_STYLES)[number];

/** What a style gives a ramp of its own. */
type LookTone =
  | "ground"
  | "square"
  | "road"
  | "water"
  | "wall"
  | "building"
  | "facility"
  | "green"
  | "field"
  /** Contours, hachures and the lines of paths. */
  | "line";
/** What a drawn colour stands for. Workshops lean from the houses to the facilities, spring crops and fallow from the
 * fields to the planting: a town holds too many of them for the full colour. */
export type MapTone = LookTone | "workshop" | "greenField";
const BLENDS: Readonly<Record<"workshop" | "greenField", readonly [LookTone, LookTone, number]>> = {
  workshop: ["building", "facility", 0.4],
  greenField: ["field", "green", 0.35]
};

type Ramp = readonly [dark: string, light: string];

export interface MapStyleLook {
  paper: string;
  tones: Readonly<Record<LookTone, Ramp>>;
  /** The outline of buildings. */
  ink: string;
  /** The shoreline, and the lines following it out on the water. */
  coast: { color: string; ripples: number };
  /** Share of a surface's own colour kept in its tone, 0 to 1. */
  keep: number;
  /** Pictures of stained paper over the map: one across the sheet, and a finer one repeated over it. */
  texture?: { sheet: PaperTexture; grain: PaperTexture; grainTiles: number };
  /** A ruled border around the sheet. */
  border?: string;
}

const LOOKS: Readonly<Record<Exclude<VectorMapStyle, "standard">, MapStyleLook>> = {
  parchment: {
    paper: "#dfbd7c",
    tones: {
      ground: ["#d1904b", "#e4b067"],
      square: ["#f6dfa2", "#fff0bd"],
      road: ["#f1d793", "#fdeab2"],
      water: ["#b0ac80", "#c2be92"],
      wall: ["#54290f", "#93602f"],
      building: ["#b5481c", "#df8545"],
      facility: ["#94290f", "#bf4a22"],
      green: ["#7a7629", "#aa9c42"],
      field: ["#b29046", "#d8b76c"],
      line: ["#6b4520", "#8a6234"]
    },
    ink: "#57230c",
    coast: { color: "#5c3a18", ripples: 2 },
    keep: 0,
    texture: {
      sheet: {
        size: 640,
        cells: 5,
        octaves: 7,
        gain: 0.82,
        contrast: 3.2,
        stain: { color: "#5a2f06", opacity: 0.3 },
        wear: { color: "#ffe6a4", opacity: 0.36 },
        edge: 0.06
      },
      grain: {
        size: 256,
        cells: 32,
        octaves: 4,
        gain: 1.3,
        contrast: 3.2,
        stain: { color: "#5a2a08", opacity: 0.3 },
        wear: { color: "#ffe9a8", opacity: 0.4 }
      },
      grainTiles: 5
    },
    border: "#5a3212"
  }
};

/** The look of a style; undefined for `standard`, whose map is drawn as its render data says. */
export const mapStyleLook = (style: VectorMapStyle): MapStyleLook | undefined =>
  style === "standard" ? undefined : LOOKS[style];

/** The lightness, 0 to 1, of the render data's colours in each tone, spread over the whole ramp. */
const TONE_RANGES: Readonly<Record<MapTone, readonly [number, number]>> = {
  ground: [0.6, 0.85],
  square: [0.7, 0.85],
  road: [0.6, 0.85],
  water: [0.5, 0.7],
  wall: [0.25, 0.6],
  building: [0.3, 0.7],
  facility: [0.3, 0.75],
  green: [0.35, 0.8],
  field: [0.65, 0.85],
  workshop: [0.3, 0.75],
  greenField: [0.65, 0.85],
  line: [0.3, 0.5]
};

type Rgb = [number, number, number];

function parseHex(color: string): Rgb | undefined {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color),
    long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (short) return short.slice(1).map(v => Number.parseInt(v + v, 16)) as Rgb;
  return long ? (long.slice(1).map(v => Number.parseInt(v, 16)) as Rgb) : undefined;
}
const mix = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => v + (b[i] - v) * t) as Rgb;
const toHex = (rgb: Rgb) => `#${rgb.map(v => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

export const mixColors = (a: string, b: string, t: number): string => toHex(mix(parseHex(a)!, parseHex(b)!, t));

function rampOf(look: MapStyleLook, tone: MapTone): readonly [Rgb, Rgb] {
  if (tone !== "workshop" && tone !== "greenField") return look.tones[tone].map(c => parseHex(c)!) as [Rgb, Rgb];
  const [from, to, share] = BLENDS[tone],
    a = rampOf(look, from),
    b = rampOf(look, to);
  return [mix(a[0], b[0], share), mix(a[1], b[1], share)];
}

/** A drawn colour in a style: its lightness picks the place on the tone's ramp. What is no hex colour stays.
 * `shift` moves the place, for surfaces that share one drawn colour. */
export function styledColor(look: MapStyleLook, tone: MapTone, color: string, shift = 0): string {
  const own = parseHex(color);
  if (!own) return color;
  const lightness = (own[0] * 0.299 + own[1] * 0.587 + own[2] * 0.114) / 255,
    [from, to] = TONE_RANGES[tone],
    at = Math.min(1, Math.max(0, (lightness - from) / (to - from) + shift)),
    [dark, light] = rampOf(look, tone);
  return toHex(mix(mix(dark, light, at), own, look.keep));
}

/** Water and planting by hue, for the many small surfaces and drawings that say so by their colour alone. */
export function toneByHue(color: string): "water" | "green" | undefined {
  const rgb = parseHex(color);
  if (!rgb) return undefined;
  const [r, g, b] = rgb,
    max = Math.max(r, g, b),
    chroma = max - Math.min(r, g, b);
  if (chroma < 0.12 * max) return undefined;
  if (max === r) return undefined;
  const hue = max === g ? 120 + (60 * (b - r)) / chroma : 240 + (60 * (r - g)) / chroma;
  if (hue >= 165 && hue <= 250) return "water";
  return hue >= 68 && hue < 165 ? "green" : undefined;
}

/** What a surface of the 2D map stands for. */
export function surfaceTone(surface: Readonly<VectorRenderSurface>): MapTone {
  const role = surface.pieceRole ?? "";
  switch (surface.kind) {
    case "river":
      return "water";
    case "wall":
      return "wall";
    case "block":
      return "ground";
    case "building":
      if (surface.buildingKind === "landmark") return "facility";
      return surface.buildingKind === "facility" ? "workshop" : "building";
    case "junction":
    case "road":
    case "bridge":
    case "access":
      return toneByHue(surface.color) === "water" ? "water" : "road";
  }
  if (role === "land-use-trodden") return "ground";
  if (role === "land-use-furlong-spring" || role === "land-use-furlong-fallow") return "greenField";
  if (
    role.startsWith("land-use-furlong") ||
    role === "land-use-arable" ||
    role === "land-use-paddy" ||
    role === "farm-plot" ||
    role === "farm-row"
  )
    return "field";
  const hue = toneByHue(surface.color);
  if (hue) return hue;
  if (surface.featureKind === "castle" && !/ground|court/.test(role)) return "wall";
  if (/wall|curtain|rampart/.test(role)) return "wall";
  if (surface.featureKind === "market") return "square";
  if (/access|path|route/.test(role)) return "road";
  if (surface.featureKind === "farm") return "field";
  return surface.heightMeters >= 1 ? "facility" : "ground";
}

/** A surface's colour in a style. The houses of one street block share a drawing, so each block has its own shade. */
export function styledSurface(look: MapStyleLook, surface: Readonly<VectorRenderSurface>): string {
  const tone = surfaceTone(surface),
    varied = tone === "building" || tone === "workshop";
  return styledColor(look, tone, surface.color, varied ? growthRandom(`map-shade:${surface.id}`) * 0.8 - 0.4 : 0);
}
