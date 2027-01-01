import { makeRng } from "@/city-editor/generators/prng";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import {
  type LandCoverSettings,
  WOOD_PATTERNS,
  type WoodPattern,
  type WoodWeights
} from "@/city-editor/types/contracts/landCover";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { VectorLandUseClass } from "@/city-editor/types/vector/landUse";

type NamedPattern = Exclude<WoodPattern, "auto" | "custom">;
/** The weights behind each pattern: how woods look, not measured shares of any real country (§4.2). */
export const PATTERN_WEIGHTS: Readonly<Record<NamedPattern, WoodWeights>> = {
  riverside: { awkward: 80, river: 75, sizeMeters: 80, distance: 0, side: 0, bearingDegrees: 0, copses: 40 },
  scattered: { awkward: 80, river: 0, sizeMeters: 65, distance: 0, side: 0, bearingDegrees: 0, copses: 50 },
  blocks: { awkward: 80, river: 0, sizeMeters: 220, distance: 0, side: 0, bearingDegrees: 0, copses: 30 },
  outer: { awkward: 80, river: 0, sizeMeters: 110, distance: 80, side: 0, bearingDegrees: 0, copses: 50 },
  side: { awkward: 80, river: 0, sizeMeters: 130, distance: 0, side: 80, bearingDegrees: 0, copses: 40 }
};
const NAMED = Object.keys(PATTERN_WEIGHTS) as NamedPattern[];

/** The share of farmland a town takes by itself, in percent, by its land; none keeps to the reach of its farming. */
const FARMLAND: Readonly<Record<VectorLandUseClass, readonly [number, number] | undefined>> = {
  temperate: [85, 93],
  boreal: [35, 65],
  wetland: [35, 65],
  moor: [60, 90],
  steppe: [60, 90],
  desert: undefined,
  cold: undefined
};
const JAPANESE_FARMLAND = [78, 88] as const;
/** How much of what is not farmed is wood where trees are scarce; the rest is the land's own ground. */
const SCARCE_WOOD = 0.45;

export interface ResolvedLandCover {
  kind: "natural" | "mixed";
  /** Percent of the land farmed; undefined: as far as the land's farming reaches, and no woods. */
  farmland?: number;
  weights: WoodWeights;
  /** Whether the share was asked for: it then goes before what the town could reach. */
  asked: boolean;
  /** Share of the unfarmed land that is wood. */
  wooded: number;
}

const validShare = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;

/** The land beyond a town as its settings ask for it: the older forest modes stand for the ends of the share. */
export function chosenLandCover(
  settings: Partial<Pick<GenerationSettings, "landCover" | "forestSettings">> | undefined
): LandCoverSettings {
  if (settings?.landCover) return settings.landCover;
  const mode = settings?.forestSettings?.mode;
  return {
    version: 1,
    kind: "mixed",
    ...(mode === "surroundings" ? { farmland: 0 } : mode === "farmland" ? { farmland: 100 } : {})
  };
}

const mixed = (a: WoodWeights, b: WoodWeights, share: number): WoodWeights =>
  Object.fromEntries(
    (Object.keys(a) as (keyof WoodWeights)[]).map(key => [key, a[key] * (1 - share) + b[key] * share])
  ) as unknown as WoodWeights;

/** What the settings leave open, by the town's land and seed (§5). */
export function resolveLandCover(
  settings: Partial<Pick<GenerationSettings, "landCover" | "forestSettings" | "plotFabric">> | undefined,
  { seed, landClass, river }: { seed: string; landClass: VectorLandUseClass; river: boolean }
): ResolvedLandCover {
  const chosen = chosenLandCover(settings),
    asked = validShare(chosen.farmland),
    japanese = plotRegionOf(settings?.plotFabric) === "japan",
    rng = makeRng(`${seed}:land-cover`),
    roll = rng(),
    range = japanese && landClass === "temperate" ? JAPANESE_FARMLAND : FARMLAND[landClass],
    farmland = asked ? chosen.farmland : range && range[0] + (range[1] - range[0]) * roll,
    pattern = WOOD_PATTERNS.includes(chosen.pattern as WoodPattern) ? chosen.pattern! : "auto",
    bearing = rng() * 360,
    size = 0.75 + rng() * 0.6;
  let weights: WoodWeights;
  if (pattern === "custom") weights = { ...PATTERN_WEIGHTS.scattered, ...chosen.weights };
  else if (pattern !== "auto") weights = { ...PATTERN_WEIGHTS[pattern], bearingDegrees: bearing };
  else {
    // A chief pattern and a lesser one; the Japanese towns oftener have their woods beyond the fields or by the river.
    const open = [...NAMED, ...(japanese ? (["outer", "riverside"] as const) : [])].filter(
        p => river || p !== "riverside"
      ),
      chief = open[rng.int(0, open.length)],
      others = open.filter(p => p !== chief),
      lesser = others[rng.int(0, others.length)];
    weights = mixed(PATTERN_WEIGHTS[chief], PATTERN_WEIGHTS[lesser], 0.2 + rng() * 0.2);
    weights.sizeMeters *= size;
    weights.bearingDegrees = bearing;
  }
  return {
    kind: chosen.kind,
    ...(farmland === undefined ? {} : { farmland }),
    weights,
    asked,
    wooded: !asked && (landClass === "moor" || landClass === "steppe") ? SCARCE_WOOD : 1
  };
}
