import type { FortFacilityPart } from "@/buildings/fortresses/fortFacilityManifest";
import { growthRandom } from "@/utils/urbanMorphology";
import manifestJson from "./japaneseTownManifest.json";

/**
 * The buildings of a Japanese town and village about 1500, built in Blender (docs/plan/ce-japanese-town-models.md): what
 * scripts/buildJapaneseTownAssets.mjs wrote to public/models/japanese-town/. Their materials are this manifest's boards,
 * earth and bark, the castles' stone, plaster, thatch and tiles, and the town walls' timber.
 */
export const JAPANESE_TOWN_KINDS = [
  "town-house",
  "row-house",
  "long-house",
  "farmhouse",
  "headman-house",
  "manor",
  "farm-shed",
  "town-shed",
  "shop",
  "forge",
  "brewery",
  "tannery",
  "inn",
  "meeting-hall",
  "temple",
  "town-temple",
  "village-temple",
  "head-temple",
  "shrine",
  "main-shrine",
  "worship-hall",
  "torii",
  "inari",
  "foxes",
  "jizo",
  "lantern",
  "gate",
  "belfry",
  "pagoda",
  "precinct-wall",
  "shrine-fence",
  "well",
  "privy",
  "shared-privy",
  "tosu",
  "rice-rack",
  "street-wall",
  "street-wall-corner",
  "plot-fence",
  "mansion-gate",
  "town-gate",
  "hedge",
  "hedge-end",
  "mansion-hall"
] as const;
export type JapaneseTownKind = (typeof JAPANESE_TOWN_KINDS)[number];

export interface JapaneseTownPart extends FortFacilityPart {
  kind: JapaneseTownKind;
  /** The trade a shop is fitted for. */
  use?: string;
  /** Width along the front, height and depth, metres: the walls' plan, which the eaves overhang. */
  size: [number, number, number];
}

export interface JapaneseTownManifest {
  version: 1;
  ktx: string;
  materials: Record<
    string,
    {
      tileMeters: number;
      seed: number;
      textures: Record<"color" | "normal" | "orm", { file: string; bytes: number; sha256: string }>;
    }
  >;
  parts: JapaneseTownPart[];
}

export const JAPANESE_TOWN_MANIFEST = manifestJson as unknown as JapaneseTownManifest;

/** Triangle limits per LOD; the halls of temples and mansions, a handful in a town, have the limits of a fort's buildings. */
export const JAPANESE_TOWN_TRIANGLE_BUDGETS = [9000, 3000, 250] as const;
export const JAPANESE_HALL_TRIANGLE_BUDGETS = [18000, 4500, 800] as const;
/** A town has one or two pagodas at most, each several storeys of eaves, brackets and balustrades. */
export const JAPANESE_PAGODA_TRIANGLE_BUDGETS = [30000, 7600, 1100] as const;
/** Upper limit for everything under public/models/japanese-town; a town loads only the parts it draws. Raised from 20 MB,
 * which the 73 parts before them filled, for a town's guardian shrine and its worship hall, from 21 MB for the long
 * houses of its tenants, from 22 MB for its hedges, of which a town loads one kind (under 1 MB) and their leaves, from
 * 24 MB for its two pagodas, from
 * 26 MB for the temples under other roofs, which had passed it, and the privies, and from 29 MB for the small shrines
 * and stone Jizo by its streets. */
export const JAPANESE_TOWN_FILES_LIMIT_BYTES = 30 * 1024 * 1024;

const PARTS = new Map(JAPANESE_TOWN_MANIFEST.parts.map(part => [part.id, part])),
  BY_KIND = new Map(
    JAPANESE_TOWN_KINDS.map(kind => [kind, JAPANESE_TOWN_MANIFEST.parts.filter(part => part.kind === kind)])
  );

export const japaneseTownPart = (id: string): JapaneseTownPart | undefined => PARTS.get(id);

/** Parts that fit nearly as well as the best are taken as well, for variety. */
const FIT_TOLERANCE = 0.12;
/** A front stretched shows in its doors and lattices; a side hardly does. */
const WIDTH_WEIGHT = 1.6;

/** The part of a kind for a building `width` along its front and `depth` deep; `key` draws one of those that fit. */
export function fittedJapanesePart(
  kind: JapaneseTownKind,
  width: number,
  depth: number,
  key: string,
  use?: string,
  /** A part not to draw. */
  without?: string
): JapaneseTownPart {
  const all = BY_KIND.get(kind)!.filter(part => part.id !== without),
    own = use ? all.filter(part => part.use === use) : [],
    parts = own.length ? own : all.filter(part => !part.use || part.use === kind),
    misfit = ({ size }: JapaneseTownPart) =>
      WIDTH_WEIGHT * Math.abs(Math.log(width / size[0])) + Math.abs(Math.log(depth / size[2])),
    best = Math.min(...parts.map(misfit)),
    fitting = parts.filter(part => misfit(part) <= best + FIT_TOLERANCE);
  return fitting[Math.floor(growthRandom(`japanese-part:${key}`) * fitting.length)];
}
