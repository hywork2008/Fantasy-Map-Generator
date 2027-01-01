import { shownWaterPoints } from "@/city-editor/generators/vector/waterPoints";
import type { ForestSettings } from "@/city-editor/types/contracts/forest";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type {
  VectorFurlongCourse,
  VectorLandUse,
  VectorLandUseClass,
  VectorLandUseKind
} from "@/city-editor/types/vector/landUse";
import { SPRING_CROPS, type SpringCrop } from "@/city3d/three/cropPeriod";
import type { CropFurlong } from "@/city3d/three/cropStrips";
import { springCropOf } from "@/city3d/three/springCrops";
import { castleGrass } from "./castleGrass";
import type { VectorRenderData, VectorRenderSurface } from "./renderDataTypes";

/** A rainwater cistern's stone curb is this tall above the ground. */
const CISTERN_CURB_METERS = 0.6;
/** The strips lie just over the arable. */
export const FURLONG_ELEVATION_METERS = 0.006;
/** The arable lies this far over the plan; what is seen of it between the strips is headland. */
export const ARABLE_ELEVATION_METERS = 0.005;
/** The flat strips and the arable round them, which crops, soil and grass cover in 3D. */
export const FURLONG_ROLES: Readonly<Record<VectorFurlongCourse, string>> = {
  winter: "land-use-furlong-winter",
  spring: "land-use-furlong-spring",
  fallow: "land-use-furlong-fallow",
  paddy: "land-use-furlong-paddy"
};
export const ARABLE_ROLE = "land-use-arable";
/** The banks between the paddies. */
export const PADDY_ROLE = "land-use-paddy";
/** Land neither tilled, mown nor grazed. On relief the 3D view paints it on the ground. */
export const WILD_ROLE = "land-use-wild";
/** Land painted on a relief rather than laid over it: its edges, unlike a field's, may run into one another. */
export const PAINTED_ROLES: readonly string[] = [WILD_ROLE, "land-use-meadow", "land-use-pasture", "land-use-trodden"];
export const MEADOW_ROLE = "land-use-meadow";
export const TRODDEN_ROLE = "land-use-trodden";

/**
 * What the grass before the walls is drawn as: one with the hay meadow along the rivers, which often runs up to it, and
 * where the land grows no meadow as the open ground round it.
 */
const CLEARANCE_COVER: Readonly<Record<VectorLandUseClass, "meadow" | "pasture" | "wild">> = {
  temperate: "meadow",
  boreal: "meadow",
  wetland: "meadow",
  moor: "meadow",
  steppe: "pasture",
  cold: "pasture",
  desert: "wild"
};

/** Open ground that nobody tills, mows or grazes, by the land the biome gives. */
export const WILD_GROUND_COLORS: Readonly<Record<VectorLandUseClass, string>> = {
  temperate: "#b9c48f",
  boreal: "#b9c48f",
  wetland: "#a9bfa0",
  moor: "#b9c48f",
  steppe: "#d6cf9a",
  cold: "#c9cbbd",
  desert: "#e3d3a4"
};

/** The zones as they are drawn: the ground before the walls, and what carries it on to the castle, is part of the cover
 * it shares. */
function drawnZones(doc: VectorCityDocument, landUse: VectorLandUse) {
  const drawn = new Map<Exclude<VectorLandUseKind, "clearance" | "grove">, VectorPolygon[]>();
  for (const { kind, regions } of landUse.zones) {
    // The woods are drawn as one with the forest.
    if (kind === "grove") continue;
    const as = kind === "clearance" ? CLEARANCE_COVER[landUse.landClass] : kind;
    drawn.set(as, [...(drawn.get(as) ?? []), ...regions]);
  }
  const grass = castleGrass(doc),
    as = CLEARANCE_COVER[landUse.landClass];
  if (grass.length) drawn.set(as, [...(drawn.get(as) ?? []), ...grass]);
  return drawn;
}

/** All the woods of a document: those raised with its natural ground and those among its fields. */
export function vectorWoods(
  doc: VectorCityDocument
): { regions: VectorPolygon[]; density: ForestSettings["density"] } | undefined {
  const raised = doc.environment?.forest,
    among = doc.environment?.landUse?.zones.find(zone => zone.kind === "grove")?.regions ?? [],
    settings = doc.context.requestedSettings,
    regions = [...(raised?.regions ?? []), ...among];
  return regions.length
    ? { regions, density: raised?.density ?? settings?.forestDensity ?? settings?.forestSettings?.density ?? "dense" }
    : undefined;
}

/** The open land by its use, and the woodland over it. */
export function landUseSurfaces(doc: VectorCityDocument): VectorRenderSurface[] {
  const surfaces: VectorRenderSurface[] = [];
  // Open land by use (U5b), under the woodland: tilled, mown, grazed, and wild ground in the biome's ground colour.
  const landUse = doc.environment?.landUse;
  if (landUse) {
    const colors = {
      arable: "#d9c98c",
      paddy: "#b9b98a",
      meadow: "#b0ca86",
      pasture: "#c3d394",
      wild: WILD_GROUND_COLORS[landUse.landClass],
      trodden: "#cbc199"
    } as const;
    for (const [kind, polygons] of drawnZones(doc, landUse))
      surfaces.push({
        id: `environment:land-use:${kind}`,
        kind: "feature",
        featureKind: "farm",
        pieceRole: `land-use-${kind}`,
        polygons,
        color: colors[kind],
        elevationMeters: ARABLE_ELEVATION_METERS,
        heightMeters: 0
      });
    // Furlongs (U5c): each great field in its course of the rotation, each selion in its holder's own shade of the
    // course ("each patch growing its own crop", Slater 1907); the arable between bundles shows as headland.
    const shades: Record<VectorFurlongCourse, string[]> = {
      winter: ["#cfb56a", "#d9c27a", "#e2cd8a", "#c6ab62"],
      spring: ["#bfc37a", "#c9cb86", "#d3d394", "#b6bb72"],
      fallow: ["#b8bf94", "#c2c79f", "#aeb68a", "#c9c9a6"],
      paddy: ["#9cc0a0", "#a8c9a5", "#93b8a0", "#b2cfa8"]
    };
    const buckets = new Map<string, VectorPolygon[]>();
    for (const f of landUse.furlongs ?? [])
      f.strips.forEach((strip, i) => {
        // Neighbours always differ; the shade otherwise follows a fixed hash of the furlong and selion.
        const h = (i * 2 + ((Number(f.id.replace(/\D/g, "")) * 7 + ((i * i) % 5)) % 2)) % 4,
          key = `${f.course}:${h}`;
        buckets.set(key, [...(buckets.get(key) ?? []), strip]);
      });
    for (const [key, polygons] of buckets) {
      const [course, h] = key.split(":") as [VectorFurlongCourse, string];
      surfaces.push({
        id: `environment:land-use:furlong-${course}-${h}`,
        kind: "feature",
        featureKind: "farm",
        pieceRole: `land-use-furlong-${course}`,
        polygons,
        color: shades[course][Number(h)],
        elevationMeters: FURLONG_ELEVATION_METERS,
        heightMeters: 0
      });
    }
  }
  const woods = vectorWoods(doc);
  if (woods)
    surfaces.push({
      id: "environment:forest",
      kind: "feature",
      featureKind: "forest",
      pieceRole: `forest-${woods.density}`,
      polygons: woods.regions,
      color: "#5f7f4e",
      elevationMeters: 0.01,
      heightMeters: 0
    });
  return surfaces;
}

/** The great field under winter corn, which the 3D view draws as standing wheat. */
export const wheatFurlongs = (doc: VectorCityDocument): CropFurlong[] => furlongsIn(doc, "winter");

/** The paddies of a Japanese town or village. */
export const paddyFurlongs = (doc: VectorCityDocument): CropFurlong[] => furlongsIn(doc, "paddy");

const furlongsIn = (doc: VectorCityDocument, course: VectorFurlongCourse): CropFurlong[] =>
  (doc.environment?.landUse?.furlongs ?? [])
    .filter(f => f.course === course)
    .map(({ id, angle, strips }) => ({ id, angle, strips }));

/** The meadow with the grass before the walls that is drawn as one with it, and the ground trodden bare there. */
export function grassland(doc: VectorCityDocument): VectorRenderData["grassland"] {
  const landUse = doc.environment?.landUse,
    drawn = landUse && drawnZones(doc, landUse),
    [meadow, trodden] = [drawn?.get("meadow") ?? [], drawn?.get("trodden") ?? []];
  return meadow.length || trodden.length ? { meadow, trodden } : undefined;
}

/** The rest of the arable as the 3D view draws it; the plan and the city's data know only the courses. */
export interface OpenFields {
  /** The spring field's strips by what each holder has sown. */
  spring: Partial<Record<SpringCrop, CropFurlong[]>>;
  fallow: CropFurlong[];
  /** All of the arable, strips and headlands. */
  arable: VectorPolygon[];
}

export function openFields(doc: VectorCityDocument): OpenFields | undefined {
  const arable = (doc.environment?.landUse?.zones ?? []).flatMap(zone => (zone.kind === "arable" ? zone.regions : []));
  if (!arable.length) return undefined;
  const sown = furlongsIn(doc, "spring"),
    spring: OpenFields["spring"] = {};
  for (const crop of SPRING_CROPS) {
    const furlongs = sown
      .map(f => ({ ...f, strips: f.strips.filter((_, i) => springCropOf(f.id, i) === crop) }))
      .filter(f => f.strips.length);
    if (furlongs.length) spring[crop] = furlongs;
  }
  return { spring, fallow: furlongsIn(doc, "fallow"), arable };
}

/** Wells, basins, cisterns and ponds with their access paths. */
export function waterPointSurfaces(doc: VectorCityDocument): VectorRenderSurface[] {
  const surfaces: VectorRenderSurface[] = [];
  // Water points (P7d), in the mesh editor's colours (aerialLandmarksSvg): rim, water, access path.
  for (const w of shownWaterPoints(doc)) {
    const disc = (r: number) => ({
      outer: Array.from(
        { length: 12 },
        (_, k): Point => [
          w.center[0] + Math.cos((k / 12) * Math.PI * 2) * r,
          w.center[1] + Math.sin((k / 12) * Math.PI * 2) * r
        ]
      ),
      holes: []
    });
    const [a, b] = [w.access[0], w.access.at(-1)!],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
      n: Point = [(-(b[1] - a[1]) / l) * 0.5, ((b[0] - a[0]) / l) * 0.5];
    surfaces.push(
      {
        id: `urban:water:${w.id}:access`,
        kind: "feature",
        featureKind: "well",
        pieceRole: "access",
        polygons: [
          {
            outer: [
              [a[0] + n[0], a[1] + n[1]],
              [b[0] + n[0], b[1] + n[1]],
              [b[0] - n[0], b[1] - n[1]],
              [a[0] - n[0], a[1] - n[1]]
            ],
            holes: []
          }
        ],
        color: "#c9b48f",
        elevationMeters: 0.03,
        heightMeters: 0
      },
      {
        id: `urban:water:${w.id}`,
        kind: "feature",
        featureKind: "well",
        pieceRole: w.kind === "well" || w.kind === "publicBasin" ? "bv-well" : w.kind,
        // A cistern has no BV model: its stone curb stands round the water as a low ring.
        polygons: [
          w.kind === "cistern" ? { outer: disc(w.radius).outer, holes: [disc(w.radius * 0.65).outer] } : disc(w.radius)
        ],
        color: w.kind === "pond" ? "#88a5a0" : "#d0c8b7",
        elevationMeters: 0.05,
        heightMeters: w.kind === "cistern" ? CISTERN_CURB_METERS : 0
      }
    );
    if (w.kind !== "pond")
      surfaces.push({
        id: `urban:water:${w.id}:water`,
        kind: "feature",
        featureKind: "well",
        pieceRole: w.kind === "well" || w.kind === "publicBasin" ? "bv-well" : "water",
        polygons: [disc(w.radius * 0.65)],
        color: "#719ca8",
        // A cistern's water stands just below its curb's top.
        elevationMeters: w.kind === "cistern" ? CISTERN_CURB_METERS - 0.15 : 0.06,
        heightMeters: 0
      });
  }
  return surfaces;
}

/** The park wards. */
export function parkSurfaces(doc: VectorCityDocument): VectorRenderSurface[] {
  const surfaces: VectorRenderSurface[] = [];
  // Park wards (P7c): the mesh editor's lawn, walkway and canopy colours (openSpaceSites).
  for (const park of doc.urban?.parks ?? []) {
    surfaces.push({
      id: `urban:park:${park.id}`,
      kind: "feature",
      featureKind: "park",
      pieceRole: "lawn",
      polygons: park.lawns.map(outer => ({ outer, holes: [] })),
      color: "#7ea867",
      elevationMeters: 0.025,
      heightMeters: 0
    });
    const walk = park.paths.flatMap(line =>
      line.slice(1).flatMap((b, i) => {
        const a = line[i],
          l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l < 1e-6) return [];
        const n: Point = [(-(b[1] - a[1]) / l) * 0.9, ((b[0] - a[0]) / l) * 0.9];
        return [
          {
            outer: [
              [a[0] + n[0], a[1] + n[1]],
              [b[0] + n[0], b[1] + n[1]],
              [b[0] - n[0], b[1] - n[1]],
              [a[0] - n[0], a[1] - n[1]]
            ] as Point[],
            holes: []
          }
        ];
      })
    );
    if (walk.length)
      surfaces.push({
        id: `urban:park:${park.id}:walk`,
        kind: "feature",
        featureKind: "park",
        pieceRole: "walk",
        polygons: walk,
        color: "#d8d1bf",
        elevationMeters: 0.045,
        heightMeters: 0
      });
    if (park.trees.length)
      surfaces.push({
        id: `urban:park:${park.id}:trees`,
        kind: "feature",
        featureKind: "park",
        // 3D draws the species models instead (P2d-1); the 2D plan keeps the crowns.
        pieceRole: "landscape-tree",
        polygons: park.trees.map(t => ({
          outer: Array.from(
            { length: 10 },
            (_, k): Point => [
              t.center[0] + Math.cos((k / 10) * Math.PI * 2) * t.radius,
              t.center[1] + Math.sin((k / 10) * Math.PI * 2) * t.radius
            ]
          ),
          holes: []
        })),
        color: "#4f7a45",
        elevationMeters: 0.07,
        heightMeters: 0
      });
  }
  return surfaces;
}
