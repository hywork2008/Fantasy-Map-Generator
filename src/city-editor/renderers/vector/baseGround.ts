import { vectorLandUseClass } from "@/city-editor/generators/vector/generation/landUse";
import { townSiteLand } from "@/city-editor/generators/vector/generation/villageMoatLand";
import { element, polygon } from "@/city-editor/renderers/svgPrimitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorLandUseClass } from "@/city-editor/types/vector/landUse";
import { BLOCK_GROUND_PALETTES, type BlockGroundBiome, buildEarthWeedsPattern } from "./blockTextures";
import { CASTLE_GREEN_METERS } from "./castleGrass";
import { WILD_GROUND_COLORS } from "./groundUseSurfaces";
import type { MapFrame } from "./mapStyleSvg";
import { mixColors } from "./mapStyles";

/** Whose tufts and stones the turf carries. */
const TURF_BIOME: Readonly<Record<VectorLandUseClass, BlockGroundBiome>> = {
  temperate: "temperate",
  boreal: "boreal",
  wetland: "wetland",
  moor: "wetland",
  steppe: "steppe",
  cold: "boreal",
  desert: "desert"
};

const pathData = (polygons: readonly VectorPolygon[]) =>
  polygons
    .flatMap(p => [p.outer, ...p.holes])
    .map(polygon)
    .join(" ");

/** What lies under all else, in the 2D map and in 3D. */
export interface BaseGround {
  landClass: VectorLandUseClass;
  /** Mean colours of the biome's turf, which covers the whole sheet, and of the town's trodden earth on it. */
  turf: string;
  earth: string;
  /** The site's land and the built-up land, which mostly repeat each other. */
  town: VectorPolygon[][];
  /** The castles' own ground, with turf again round it. */
  castles: VectorPolygon[];
}

/**
 * The ground under the town and its land (docs/plan/ce-meshless-map-base-ground.md). What they leave uncovered shows
 * it, so no gap has to be found. None for a document without a site, a bare sheet to draw on.
 */
export function vectorBaseGround(doc: Readonly<VectorCityDocument>): BaseGround | undefined {
  if (!doc.site) return undefined;
  // From the biome alone, not the open land: the ground stays the same when that is worked out later, or hidden.
  const landClass = vectorLandUseClass(doc);
  return {
    landClass,
    turf: WILD_GROUND_COLORS[landClass],
    earth: BLOCK_GROUND_PALETTES[TURF_BIOME[landClass]].earthWeeds.base,
    town: [townSiteLand(doc), doc.urban?.domain ?? []].filter(land => land.length),
    castles: Object.values(doc.environment?.features ?? {})
      .filter(f => f.kind === "castle")
      .map(f => f.boundary)
  };
}

/** The base ground of the 2D map, under everything else: turf, the town's earth with its weeds, and a castle's green. */
export function baseGroundLayer(
  defs: Element,
  sceneId: number,
  doc: Readonly<VectorCityDocument>,
  { frame, paper, townGround }: { frame: MapFrame; paper: string; townGround: string }
): SVGElement {
  const { center, extent } = frame,
    group = element("g", { "data-vector-base-ground": "" }),
    sheet = (fill: string) =>
      element("rect", {
        x: String(center[0] - extent / 2),
        y: String(-center[1] - extent / 2),
        width: String(extent),
        height: String(extent),
        fill
      });
  group.append(sheet(paper));
  const base = vectorBaseGround(doc);
  if (!base) return group;
  const { turf: color, town, castles } = base,
    biome = TURF_BIOME[base.landClass],
    { weedA, weedB, grit } = BLOCK_GROUND_PALETTES[biome].earthWeeds,
    id = `ce-vector-ground-${sceneId}-turf`,
    turf = `url(#${id})`;
  defs.append(
    buildEarthWeedsPattern(
      id,
      {
        base: color,
        // Faint, or the repeated tile shows as a grid of dots over a whole countryside.
        patchA: mixColors(color, weedA, 0.12),
        patchB: mixColors(color, "#ffffff", 0.12),
        weedA,
        weedB: mixColors(color, weedB, 0.35),
        grit
      },
      biome
    )
  );
  group.append(sheet(turf));
  // Apart, not one path: the built-up land mostly repeats the site's, and an even-odd fill would leave out both.
  for (const land of town)
    group.append(element("path", { d: pathData(land), "fill-rule": "evenodd", fill: townGround }));
  if (castles.length)
    group.append(
      element("path", {
        d: pathData(castles),
        fill: turf,
        stroke: turf,
        "stroke-width": String(2 * CASTLE_GREEN_METERS),
        "stroke-linejoin": "round"
      })
    );
  return group;
}
