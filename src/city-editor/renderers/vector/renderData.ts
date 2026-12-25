import type { BuildingAppearance, BuildingAppearanceProfile } from "@/buildings/appearance/types";
import type { CastleKitInput } from "@/buildings/fortresses/castleKit";
import { TREE_SPECIES, type TreeSpecies, treeLodProfile } from "@/buildings/landscape/trees";
import { packedMarketPitch } from "@/buildings/medieval/marketPresentation";
import type { VillageHouseProfile, VillageHouseSpec } from "@/buildings/medieval/opusVillageHouses";
import { planAxes } from "@/buildings/placementContract";
import { placementEntrances } from "@/buildings/placementModels";
import { lotMassing, massingContext } from "@/city-editor/generators/buildingMassing";
import { nearestOnPolyline, pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { treeSpeciesForClimate } from "@/city-editor/generators/landscapeTreeSpecies";
import type { RoadStairs } from "@/city-editor/generators/roadGrading";
import { alignTerraceRoofs } from "@/city-editor/generators/terraceRoofs";
import { type ContourLine, fieldContours } from "@/city-editor/generators/terrainField/contours";
import type { TownWaterKind } from "@/city-editor/generators/townWater";
import { vectorStockadeAssembly } from "@/city-editor/generators/vector/compound/stockadeAssembly";
import { STOCKADE_FEATURE_ID } from "@/city-editor/generators/vector/compound/tradingPostCompound";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import {
  cellHouseCount,
  cellHouseRing,
  fabricHouseId,
  unpackLine,
  unpackPoints
} from "@/city-editor/generators/vector/fabric/pack";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { vectorCastleAssembly } from "@/city-editor/generators/vector/generation/castleKitAssembly";
import {
  CASTLE_OUTPOST_WALL_SHARE,
  vectorCastleOutposts
} from "@/city-editor/generators/vector/generation/castleOutpostWorks";
import { vectorLandscapeClimate } from "@/city-editor/generators/vector/generation/forest";
import {
  vectorAppearanceContext,
  vectorSiteBiome,
  vectorTownProfile
} from "@/city-editor/generators/vector/generation/housingCulture";
import { vectorHouseHeightKey, vectorHousingHeights } from "@/city-editor/generators/vector/generation/housingHeights";
import { cropVectorCityToMap } from "@/city-editor/generators/vector/generation/mapCrop";
import { tanneryWaterWorks } from "@/city-editor/generators/vector/generation/tanneryWaterWorks";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { bridgeGeometry, gateOpening, junctionSurface } from "@/city-editor/generators/vector/geometry/network";
import { regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { sampledWidth, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import {
  EXPOSURE_MAX_METERS,
  LANDMARK_EXPOSURE_MAX_METERS,
  vectorTerrain
} from "@/city-editor/generators/vector/terrain";
import { scarpBrows, scarpFaceAt, type VectorScarp } from "@/city-editor/generators/vector/terrain/scarp";
import { assertVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { collectOpenSpacePlan, type OpenSpacePlan } from "@/city-editor/renderers/openSpaceSites";
import type { BuildingMassing } from "@/city-editor/types/contracts/buildingMassing";
import type { BurgSiteBiome } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { HarborCargoPile, HarborCrane } from "@/city-editor/types/contracts/harborFabric";
import type { CemeteryPlan } from "@/city-editor/types/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath, VectorPlacement } from "@/city-editor/types/vector/document";
import type { VectorFabricCell, VectorFabricLines } from "@/city-editor/types/vector/fabric";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorHarborShip } from "@/city-editor/types/vector/harbor";
import type { VectorLandscapeTree } from "@/city-editor/types/vector/landscape";
import type { VectorFurlongCourse } from "@/city-editor/types/vector/landUse";
import type { Monastery } from "@/city-editor/types/vector/monastery";
import type { VectorStage } from "@/city-editor/types/vector/urban";
import type { FacilityPlans } from "@/city3d/three/facilityMeshes";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import { growthRandom } from "@/utils/urbanMorphology";
import { castleGateWorkSurfaces, castleOutpostSurfaces, isLegacyOutworkPiece } from "./castleGateWorks";
import { vectorCommerceSurfaces } from "./commerce";
import { vectorDefenseSurfaces } from "./defense";
import { vectorFerryBoat, vectorFerryPiers, vectorFerrySurfaces } from "./ferry";
import { vectorGuildSurfaces } from "./guild";
import { vectorHarborSurfaces } from "./harbor";
import { vectorHouseAppearance } from "./houseAppearance";
import { vectorInnSurfaces } from "./inn";
import { vectorOpenLandmarkSurfaces } from "./landmark";
import { vectorLandscapeSurfaces } from "./landscape";
import { vectorMonasterySurfaces } from "./monastery";
import { ringCover, type VectorStreetSurface, vectorStreetSurface } from "./reliefStreets";
import { type ReliefCut, type ReliefPrism, STONE_COLOR } from "./reliefYards";
import { planRiverRevetments } from "./riverRevetments";
import { vectorRoadRibbons } from "./roadRibbons";
import { vectorGateFloors, vectorStructures } from "./structureMassing";
import { vectorVillageProfile, villageHouse3d } from "./villageHouses";
import { vectorWatermillSurfaces } from "./watermill";
export type VectorSurfaceKind =
  | "region"
  | "block"
  | "junction"
  | "road"
  | "river"
  | "wall"
  | "bridge"
  | "access"
  | "building"
  | "feature";
export interface VectorRenderSurface {
  id: string;
  kind: VectorSurfaceKind;
  polygons: VectorPolygon[];
  color: string;
  heightMeters: number;
  elevationMeters: number;
  placement?: VectorPlacement;
  harborShip?: VectorHarborShip;
  harborCrane?: HarborCrane;
  harborPile?: HarborCargoPile;
  provisional?: boolean;
  buildingKind?: string;
  heightAt?: (point: Point) => number;
  featureKind?: string;
  pieceRole?: string;
  elevations?: { bottom: number[]; top: number[] }[];
  /** Drawn in 3D by `prisms` instead (levelled yards and their walls on relief); kept as the pick target. */
  hidden3d?: boolean;
  /** Generated houses of one street block, aligned with `polygons` (a clipped house may repeat its id). */
  houses?: {
    ids: string[];
    heightsMeters: number[];
    elevationsMeters: number[];
    /** The mesh editor's walls, roof and colour per house (P3a), parallel to `ids`. */
    massing?: BuildingMassing[];
    /** Regional roof and wall colours per house (P3b), parallel to `massing`. */
    appearance?: (BuildingAppearance | undefined)[];
    /** Each house's door on its wall and the point it reaches on its street (the fabric entrance), parallel to `ids`:
     * the 3D house turns its door there. */
    doors?: [Point, Point][];
    /** A roadside village's buildings, parallel to `ids` in place of `massing`: the Opus village model each one takes
     * (docs/plan/ce-meshless-roadside-burgage-village.md V4). */
    village?: VillageHouse3d[];
  };
}
/** A village building drawn by its Opus model, fitted to its footprint: its centre, and the turn that brings the
 * model's long side along the footprint's and its front to the road (a barn's to its yard). */
export interface VillageHouse3d {
  spec: VillageHouseSpec;
  center: Point;
  /** Radians, CE frame: the model's +x along the footprint's long side. */
  angle: number;
}
/** Storey height of generated houses. */
export const FABRIC_STOREY_METERS = 3.2;
export interface VectorRenderData {
  revision: number;
  stage: VectorStage;
  center: Point;
  extentMeters: number;
  surfaces: VectorRenderSurface[];
  paths: VectorPath[];
  nodes: { id: string; position: Point }[];
  warnings: string[];
  contours?: ContourLine[];
  contourIntervalMeters?: number;
  /** Short strokes down a stronghold's cliffs from their brow, drawn in place of the contours there (§11.2). */
  cliffHachures?: [Point, Point][];
  groundCutouts?: VectorPolygon[];
  landscapeTrees?: (VectorLandscapeTree & { elevationMeters: number })[];
  /** Wells and public basins drawn as the mesh editor's BV waterworks in 3D. */
  wells?: { id: string; point: Point; kind: "well" | "publicBasin"; elevationMeters: number }[];
  terrain?: { points: [number, number, number][]; indices: number[]; colors?: number[] };
  /** Roads on relief (§5.2): their surface, the faces from their edges to the ground, and flights of steps. */
  reliefRoads?: {
    surfaceAt: (point: Point) => number;
    edgeFaces: number[];
    /** The same faces by kind (cut, retaining, footway, junction, highway), for the checks of §10. */
    faces: { kind: string; triangles: number[] }[];
    stairs: RoadStairs[];
    /** Each house's floor and the street level before its door, for the checks of §10. */
    entrances: { id: string; floor: number; level: number | null }[];
    streets: VectorStreetSurface;
  };
  /** Level ground on relief (natural relief §5.1, §5.7): building plinths, yard terraces and their walls. */
  prisms?: ReliefPrism[];
  /** The finished ground for the mesh editor's 3D parts on relief: absolute heights and level foundations. */
  ground?: {
    heightAt: (point: Point) => number;
    foundationAt: (ring: readonly Point[]) => number;
    /** The water's level at a point (a mill wheel's race), else a metre under the ground. */
    waterAt: (point: Point) => number;
  };
  /** Walls (with towers and gates) and bridges as the mesh editor's structure massing, for 3D. Only owners
   * drawn in this stage; the 2D view keeps the surfaces. */
  structures?: ReturnType<typeof vectorStructures>;
  /** The culture profile of the mesh editor's BV town towers and gates (P2d-2). */
  wallProfile?: BuildingAppearanceProfile;
  /** The town's historical period, which picks the stone curtain towers' model. */
  wallPeriod?: HistoricalPeriod;
  /** A roadside village's region for its Opus village models: its houses, and the 3D shape of its workshops' street
   * houses (docs/plan/ce-meshless-roadside-burgage-village.md V7). */
  villageProfile?: VillageHouseProfile;
  /** Facility plans and religious houses drawn as the mesh editor's BV facilities in 3D (P2d-4). */
  facilities?: FacilityPlans;
  monasteries?: Monastery[];
  /** The generated castle as the castle kit's parts (castle overhaul C6), its court at `baseMeters`; its raised
   * pieces, curtain and gate give way to it in 3D. */
  castle?: {
    input: CastleKitInput;
    baseMeters: number;
    terrace?: Point[];
    innerTerrace?: { ring: Point[]; topMeters: number };
  };
  /** A trading post's palisaded court as the castle kit's timber parts (docs/plan/ce-meshless-burg-group-generation.md
   * G5), its court at `baseMeters`; its feature's raised pieces give way to it. */
  stockade?: { input: CastleKitInput; baseMeters: number };
  /** The scattered castle's outposts as the castle kit's parts, one kit each on its own floor (scattered castle §7.1). */
  castleOutposts?: { input: CastleKitInput; baseMeters: number }[];
  /** Cemeteries' graves, markers, chapels, walls and trees as the mesh editor's open-space models in 3D (P2d-5). */
  openSpaces?: OpenSpacePlan;
  /** Woodland drawn as the mesh editor's forest in 3D (P2d-6): its regions, density, seed and climate. */
  forest?: {
    regions: VectorPolygon[];
    density: "sparse" | "standard" | "dense";
    seed: string;
    climate: ReturnType<typeof vectorLandscapeClimate>;
  };
  /** The FMG burg's site descriptor, for the trees' seasonal look (P2d-8); absent for a standalone town. */
  seasonDescriptor?: import("@/city-editor/types/contracts/burgSiteDescriptor").BurgSiteDescriptor;
  /** Harbour piers as the mesh editor's timber piers in 3D (P2d-3). */
  piers?: { id: string; deck: Point[]; depth: number }[];
  /** Ferry boats moored at their town jetties (P9g-3), for 3D on a flat site. */
  ferryBoats?: ReturnType<typeof vectorFerryBoat>[];
  /** Roads of this stage as the mesh editor's wearing-course ribbons, for 3D. */
  roads?: ReturnType<typeof vectorRoadRibbons>;
  /** Flat sites only: the drawn water by the mesh editor's water kind, for its water and bank meshes in 3D.
   * The `river` surfaces stay as pick targets. Relief and harbours keep their own surfaces. */
  water?: { id: string; kind: TownWaterKind; polygons: VectorPolygon[] }[];
}
/** A plot wall this close to a facility's site belongs to the facility's own enclosure, and is left out. */
const FACILITY_WALL_GAP_METERS = 0.3;
/** A rainwater cistern's stone curb is this tall above the ground. */
const CISTERN_CURB_METERS = 0.6;
/** Yard ground and boundary walls of a burgage street block are this tall; walls this wide. */
const PLOT_WALL_METERS = { height: 1.1, width: 0.25 };
/** A quay's stone face reaches this far below its top: past the deepest bed beside it (P8i-3). */
const QUAY_FACE_DEPTH_METERS = 12;
/** A lattice cell the natural ground falls across steeper than this (rise over run) is a cliff's, refined (§11.1). */
const CLIFF_CELL_GRADE = 1.5;
const NATURAL_CLIFF_CELL_GRADE = 1.0;
const MAX_NATURAL_CLIFF_CELLS = 4000;
const MAX_NATURAL_CLIFF_HACHURES = 1200;

function niceTerrainContourInterval(spanMeters: number): number {
  if (spanMeters <= 28) return 2;
  if (spanMeters <= 90) return 5;
  if (spanMeters <= 240) return 10;
  return 20;
}

/**
 * A burgage street block's plots as surfaces (plan §5.4, B4): the yards as one ground (every plot, the vacant ones as
 * gardens; the houses stand on it), the walls between plots and along their backs (never across the fronts, which
 * the houses close), and a binaire block's venelles. Binaire plots are the houses themselves: they have no yard.
 */
export function burgagePlotSurfaces(
  cell: VectorFabricCell,
  warnings: string[] = [],
  /** Facility sites: a facility's model brings its own yard and walls, so no plot wall runs through or along it. */
  facilitySites: Point[][] = []
): VectorRenderSurface[] {
  const plots = cell.plots;
  if (!plots) return [];
  const out: VectorRenderSurface[] = [];
  const venelles = plots.venelles;
  if (venelles?.widths.length) {
    let strips = venelles.widths.flatMap((w, i) => strip(unpackLine(venelles, i, cell.origin), w));
    try {
      strips = regionBoolean(strips, [], "union", false);
    } catch {
      warnings.push(`burgage-venelles:${cell.id}`);
    }
    out.push({
      id: `${cell.id}~venelles`,
      kind: "feature",
      featureKind: "burgage",
      pieceRole: "venelle",
      polygons: strips,
      color: "#6f6658",
      heightMeters: 0,
      elevationMeters: 0.03
    });
    return out;
  }
  // Only plots a house was built on are yards (a vacant plot, a park's lawn, outskirts the town did not need, are no
  // one's): no ground, walls or trees of their own.
  const all = plots.offsets.map((start, i) =>
      unpackPoints(plots.coords, cell.origin, start, plots.offsets[i + 1] ?? plots.coords.length / 2)
    ),
    built = builtPlots(cell, all),
    rings = all.filter((_, i) => built[i]);
  if (!rings.length) return out;
  const parts = rings.map(outer => ({ outer, holes: [] as Point[][] }));
  let yards: VectorPolygon[];
  try {
    yards = regionBoolean(parts, [], "union", false);
  } catch {
    warnings.push(`burgage-yards:${cell.id}`);
    yards = parts;
  }
  out.push({
    id: `${cell.id}~yards`,
    kind: "feature",
    featureKind: "burgage",
    pieceRole: "yard",
    polygons: yards,
    color: "#b5b27f",
    heightMeters: 0,
    elevationMeters: 0.02
  });
  // Each edge once: the sides plots share, their backs, and the corners' sides; never a plot's front.
  const fronts = all
    .map((_, i) => unpackPoints(plots.fronts, cell.origin, i * 2, i * 2 + 2))
    .filter((_, i) => built[i]);
  const key = (a: Point, b: Point) => {
    const p = `${Math.round(a[0] * 10)},${Math.round(a[1] * 10)}`,
      q = `${Math.round(b[0] * 10)},${Math.round(b[1] * 10)}`;
    return p < q ? `${p}|${q}` : `${q}|${p}`;
  };
  const seen = new Set<string>(),
    walls: VectorPolygon[] = [];
  const near = (r: Point[]) => r.some(p => Math.hypot(p[0] - cell.origin[0], p[1] - cell.origin[1]) < 400),
    // Each site with its box grown by the gap: a wall's midpoint outside it is neither in the site nor near its edge.
    sites = facilitySites.filter(near).map(site => {
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (const [x, y] of site) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
      const g = FACILITY_WALL_GAP_METERS;
      return { site, minX: minX - g, minY: minY - g, maxX: maxX + g, maxY: maxY + g };
    });
  rings.forEach((ring, i) => {
    const [fa, fb] = fronts[i];
    ring.forEach((a, k) => {
      const b = ring[(k + 1) % ring.length];
      const onFront = [a, b].every(p => nearestOnPolyline(p, [fa, fb]).dist < 0.02);
      const id = key(a, b),
        mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (onFront || seen.has(id) || Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.3) return;
      if (
        sites.some(
          ({ site, minX, minY, maxX, maxY }) =>
            mid[0] >= minX &&
            mid[0] <= maxX &&
            mid[1] >= minY &&
            mid[1] <= maxY &&
            (pointInPolygon(mid, site) ||
              site.some(
                (p, j) => nearestOnPolyline(mid, [p, site[(j + 1) % site.length]]).dist < FACILITY_WALL_GAP_METERS
              ))
        )
      )
        return;
      seen.add(id);
      // In whole centimetres, like the plots: walls meeting at a corner then share their points exactly.
      walls.push(
        ...strip([a, b], PLOT_WALL_METERS.width).map(w => ({
          outer: w.outer.map((p): Point => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]),
          holes: []
        }))
      );
    });
  });
  if (!walls.length) return out;
  let merged: VectorPolygon[];
  try {
    merged = regionBoolean(walls, [], "union", false);
    // A wall running into a facility's site stops at its edge: the facility's model brings its own enclosure.
    const all = rings.flat(),
      x0 = Math.min(...all.map(p => p[0])),
      y0 = Math.min(...all.map(p => p[1])),
      x1 = Math.max(...all.map(p => p[0])),
      y1 = Math.max(...all.map(p => p[1])),
      crossed = sites
        .map(s => s.site)
        .filter(
          site =>
            site.some(p => p[0] >= x0) &&
            site.some(p => p[0] <= x1) &&
            site.some(p => p[1] >= y0) &&
            site.some(p => p[1] <= y1)
        );
    if (crossed.length)
      merged = regionBoolean(
        merged,
        crossed.map(outer => ({ outer, holes: [] })),
        "difference",
        false
      );
  } catch {
    // Unjoined, every wall would be its own mesh in 3D; the block keeps its yards without them.
    warnings.push(`burgage-walls:${cell.id}`);
    return out;
  }
  out.push({
    id: `${cell.id}~walls`,
    kind: "feature",
    featureKind: "burgage",
    pieceRole: "plot-wall",
    polygons: merged,
    color: "#8f7d63",
    heightMeters: PLOT_WALL_METERS.height,
    elevationMeters: 0.02
  });
  return out;
}

/** Which of a street block's plots a house stands on (its front house or a rear one). */
function builtPlots(cell: VectorFabricCell, rings: Point[][]): boolean[] {
  const detached = new Set(cell.detached),
    houses: Point[] = [];
  for (let i = 0; i < cellHouseCount(cell); i++)
    if (!detached.has(i)) houses.push(polygonCentroid(cellHouseRing(cell, i)));
  return rings.map(ring => houses.some(h => pointInPolygon(h, ring)));
}

/**
 * The door of a house on a burgage plot, from the plot itself (docs/plan/ce-burgage-plot-fabric.md §8.8): on the
 * house's side nearest the plot's front, opening towards the front: a front house onto its street, a house behind it
 * onto its court. Taken from the plot, not the saved entrance, so a city saved before the entrances followed the plots
 * (v64/v65) shows its doors right too. Undefined for a house on no plot.
 */
function plotDoorOf(cell: VectorFabricCell): (ring: Point[]) => [Point, Point] | undefined {
  const plots = cell.plots;
  if (!plots || plots.venelles?.widths.length) return () => undefined;
  const rings = plots.offsets.map((start, i) =>
      unpackPoints(plots.coords, cell.origin, start, plots.offsets[i + 1] ?? plots.coords.length / 2)
    ),
    fronts = rings.map((_, i) => unpackPoints(plots.fronts, cell.origin, i * 2, i * 2 + 2));
  return ring => {
    const centre = polygonCentroid(ring),
      k = rings.findIndex(r => pointInPolygon(centre, r));
    if (k < 0) return undefined;
    const [a, b] = fronts[k],
      mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      length = Math.hypot(mid[0] - centre[0], mid[1] - centre[1]);
    if (length < 1e-6) return undefined;
    let door = ring[0],
      gap = Infinity;
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length],
        m: Point = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2],
        d = nearestOnPolyline(m, [a, b]).dist;
      if (d < gap) {
        gap = d;
        door = m;
      }
    });
    const out: Point = [(mid[0] - centre[0]) / length, (mid[1] - centre[1]) / length];
    return [door, [door[0] + out[0] * 3, door[1] + out[1] * 3]];
  };
}

/** Fruit trees of burgage yards (plan §5.4, B5): an apple or a pear in the back half of a deep plot, two in a vacant
 * one. Placed from the plot's own geometry, so a redraw puts them back where they were. */
export function burgageYardTrees(cell: VectorFabricCell, blocked: Point[][]): VectorLandscapeTree[] {
  const plots = cell.plots;
  if (!plots || plots.venelles?.widths.length) return [];
  const trees: VectorLandscapeTree[] = [];
  const near = blocked.filter(r => r.some(p => Math.hypot(p[0] - cell.origin[0], p[1] - cell.origin[1]) < 400));
  const rings = plots.offsets.map((start, i) =>
      unpackPoints(plots.coords, cell.origin, start, plots.offsets[i + 1] ?? plots.coords.length / 2)
    ),
    built = builtPlots(cell, rings);
  plots.offsets.forEach((_, i) => {
    // Only a yard keeps fruit trees.
    if (!built[i]) return;
    const ring = rings[i],
      [a, b] = unpackPoints(plots.fronts, cell.origin, i * 2, i * 2 + 2),
      frontage = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (frontage < 3) return;
    const u: Point = [(b[0] - a[0]) / frontage, (b[1] - a[1]) / frontage],
      c = ring.reduce((n, p) => [n[0] + p[0] / ring.length, n[1] + p[1] / ring.length] as Point, [0, 0] as Point);
    let v: Point = [-u[1], u[0]];
    if ((c[0] - a[0]) * v[0] + (c[1] - a[1]) * v[1] < 0) v = [-v[0], -v[1]];
    const depth = Math.max(...ring.map(p => (p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1]));
    if (depth < YARD_TREE_MIN_DEPTH) return;
    const hash = growthRandom(`${cell.id}:yard-tree:${i}`),
      vacant = !near.some(r => pointInPolygon(c, r) || r.some(p => pointInPolygon(p, ring)));
    const at = vacant ? [0.55, 0.85] : hash < 0.6 ? [0.8] : [];
    at.forEach((share, k) => {
      const side = (k % 2 ? -1 : 1) * (hash - 0.5) * frontage * 0.4,
        radius = 2 + hash * 1,
        point: Point = [
          a[0] + u[0] * (frontage / 2 + side) + v[0] * depth * share,
          a[1] + u[1] * (frontage / 2 + side) + v[1] * depth * share
        ];
      // Clear of the plot's own sides and of every building.
      if (!pointInPolygon(point, ring)) return;
      if (ring.some((p, j) => nearestOnPolyline(point, [p, ring[(j + 1) % ring.length]]).dist < radius * 0.7)) return;
      if (
        near.some(r => pointInPolygon(point, r) || r.some(p => Math.hypot(p[0] - point[0], p[1] - point[1]) < radius))
      )
        return;
      trees.push({
        id: `${cell.id}~tree${i}.${k}`,
        ownerId: cell.id,
        point,
        radiusMeters: radius,
        heightMeters: 4.5 + hash * 2.5,
        angleRadians: hash * Math.PI * 2,
        species: (hash + k * 0.37) % 1 < 0.6 ? "domestic_apple" : "european_pear"
      });
    });
  });
  return trees;
}

/** Plots shallower than this keep no tree behind their house. */
const YARD_TREE_MIN_DEPTH = 20;

/** The 2D crowns of trees; 3D draws their species models instead. */
function treeCrowns(id: string, trees: VectorLandscapeTree[]): VectorRenderSurface {
  return {
    id,
    kind: "feature",
    featureKind: "burgage",
    pieceRole: "landscape-tree",
    polygons: trees.map(t => ({
      outer: Array.from(
        { length: 10 },
        (_, k): Point => [
          t.point[0] + Math.cos((k / 10) * Math.PI * 2) * t.radiusMeters,
          t.point[1] + Math.sin((k / 10) * Math.PI * 2) * t.radiusMeters
        ]
      ),
      holes: []
    })),
    color: "#6f9455",
    heightMeters: 0,
    elevationMeters: 0.06
  };
}

/** A line as quadrilaterals `width` wide, one per segment. */
function strip(points: Point[], width: number): VectorPolygon[] {
  return points.slice(1).flatMap((b, i) => {
    const a = points[i],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) return [];
    const n: Point = [(-(b[1] - a[1]) / l) * (width / 2), ((b[0] - a[0]) / l) * (width / 2)];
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
  });
}

/** Adopted geometry only. The same clipped surfaces feed screen SVG, exports and 3D. */
/** A building's access point further than this from its footprint is no street before its door (§5.1). */
const STREET_REACH_METERS = 6;

/** Spacing of the hachures along a brow, and the least fall below it that draws one. */
const HACHURE_SPACING_METERS = 4;
const HACHURE_MIN_DROP_METERS = 4;
/** A scarp's face draws hachures where it falls at least this (an earth face on a hill is 5 m, §7.2). */
const SCARP_HACHURE_MIN_DROP_METERS = 2.5;
/** An earth scarp face's colour in 3D: bare cut earth, darker than the ground it was cut from (§8.1). */
const SCARP_EARTH_COLOR = [0.72, 0.62, 0.47];

/**
 * Hachures down each rock's cliffs (§11.2): every `HACHURE_SPACING_METERS` along its summit's and terraces' brows, a
 * stroke outward where the ground falls at least `HACHURE_MIN_DROP_METERS` within 8 m, longer for a higher fall.
 */
function strongholdCliffHachures(doc: VectorCityDocument, height: (p: Point) => number): [Point, Point][] {
  const out: [Point, Point][] = [];
  for (const part of doc.environment?.relief?.parts ?? []) {
    if (part.kind !== "rock-mass") continue;
    for (const brow of [part.brow, ...(part.terraces ?? []).map(t => t.brow)]) {
      const centre = polygonCentroid(brow);
      for (let i = 0; i < brow.length; i++) {
        const a = brow[i],
          b = brow[(i + 1) % brow.length],
          length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length < 1e-6) continue;
        let n: Point = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
        const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (n[0] * (mid[0] - centre[0]) + n[1] * (mid[1] - centre[1]) < 0) n = [-n[0], -n[1]];
        for (let t = HACHURE_SPACING_METERS / 2; t < length; t += HACHURE_SPACING_METERS) {
          const p: Point = [a[0] + ((b[0] - a[0]) * t) / length, a[1] + ((b[1] - a[1]) * t) / length],
            top = height([p[0] - n[0] * 3, p[1] - n[1] * 3]),
            drop = top - height([p[0] + n[0] * 8, p[1] + n[1] * 8]);
          if (drop < HACHURE_MIN_DROP_METERS) continue;
          const reach = Math.min(12, 2.5 + drop * 0.12);
          out.push([p, [p[0] + n[0] * reach, p[1] + n[1] * reach]]);
        }
      }
    }
  }
  return out;
}

/**
 * Hachures down a castle scarp's face (castle scarp §8.2, K4): from its brow at the berm's outer edge, every ring point
 * (about `HACHURE_SPACING_METERS`) where the face falls at least `SCARP_HACHURE_MIN_DROP_METERS`, longer for a
 * higher face. Its gentle side (§18) and openings draw none.
 */
function scarpHachures(scarps: VectorScarp[], height: (p: Point) => number): [Point, Point][] {
  const out: [Point, Point][] = [];
  for (const e of scarps)
    for (const { point: p, outward: n, drop } of scarpBrows(e, height, SCARP_HACHURE_MIN_DROP_METERS)) {
      const reach = Math.min(10, 2 + drop * 0.35);
      out.push([p, [p[0] + n[0] * reach, p[1] + n[1] * reach]]);
    }
  return out;
}

/**
 * Brow-filtered cliff hachures for steep natural heightmap slopes without an explicit rock-mass brow.
 */
function naturalCliffHachures(
  cliffs: Uint8Array,
  count: number,
  originX: number,
  originY: number,
  step: number,
  naturalY: Float32Array,
  grid: number,
  height: (p: Point) => number,
  waterAt: (p: Point) => number | null
): [Point, Point][] {
  const out: [Point, Point][] = [];
  const seenBins = new Set<string>();
  const span = 2 * step || 1;
  for (let y = 1; y < count - 1; y++) {
    for (let x = 1; x < count - 1; x++) {
      if (cliffs[y * count + x] !== 1) continue;
      const p: Point = [originX + (x + 0.5) * step, originY + (y + 0.5) * step];
      if (waterAt(p) !== null) continue;

      const i00 = y * grid + x;
      const n00 = naturalY[i00];
      const n10 = naturalY[i00 + 1];
      const n01 = naturalY[i00 + grid];
      const n11 = naturalY[i00 + grid + 1];
      const gx = (n10 + n11 - (n00 + n01)) / span;
      const gy = (n01 + n11 - (n00 + n10)) / span;
      const mag = Math.hypot(gx, gy);
      if (mag < 1.0) continue;

      const d: Point = [-gx / mag, -gy / mag];
      const ux = Math.round(x - d[0]);
      const uy = Math.round(y - d[1]);
      if (ux >= 0 && ux < count && uy >= 0 && uy < count && cliffs[uy * count + ux] === 1) continue;

      const binKey = `${Math.floor(p[0] / HACHURE_SPACING_METERS)},${Math.floor(p[1] / HACHURE_SPACING_METERS)}`;
      if (seenBins.has(binKey)) continue;

      const drop = height([p[0] - d[0] * 2, p[1] - d[1] * 2]) - height([p[0] + d[0] * 8, p[1] + d[1] * 8]);
      if (drop < 7.5) continue;

      seenBins.add(binKey);
      const reach = Math.min(12, 2.5 + drop * 0.12);
      out.push([p, [p[0] + d[0] * reach, p[1] + d[1] * reach]]);
    }
  }
  if (out.length <= MAX_NATURAL_CLIFF_HACHURES) return out;
  const sampled: [Point, Point][] = [];
  for (let i = 0; i < MAX_NATURAL_CLIFF_HACHURES; i++) {
    const idx = Math.floor((i * out.length) / MAX_NATURAL_CLIFF_HACHURES);
    sampled.push(out[idx]);
  }
  return sampled;
}

export function vectorRenderData(
  source: VectorCityDocument,
  stage: VectorStage = source.urban ? "housing" : "regions"
): VectorRenderData {
  assertVectorDocument(source);
  // A town generated wider than its map and not cut to it yet (its input or skeleton, before the urban pass) is drawn
  // as it will stand on its map (docs/plan/ce-meshless-widened-frame.md §10.2).
  const doc = cropVectorCityToMap(source);
  const urban = doc.urban?.inputRevision === doc.revision ? doc.urban : undefined,
    checkpoint = urban?.checkpoints.find(c => c.id === stage),
    hidden = new Set(
      checkpoint
        ? Object.keys(doc.paths).filter(id => !checkpoint.pathIds.includes(id))
        : stage === "inputs"
          ? Object.keys(doc.generation?.pathRevisions ?? {})
          : []
    );
  let paths = Object.values(doc.paths).filter(p => !hidden.has(p.id));
  let extent = doc.frame.extentMeters,
    center: Point = doc.site?.center ?? [0, 0];
  if (
    !doc.site &&
    !doc.environment?.terrain &&
    (Object.keys(doc.paths).length ||
      Object.keys(doc.regions).length ||
      Object.keys(doc.environment?.features ?? {}).length)
  ) {
    let minX = -extent / 2,
      maxX = extent / 2,
      minY = -extent / 2,
      maxY = extent / 2;
    for (const path of Object.values(doc.paths))
      for (const p of pathSurface(path).outer) {
        minX = Math.min(minX, p[0]);
        maxX = Math.max(maxX, p[0]);
        minY = Math.min(minY, p[1]);
        maxY = Math.max(maxY, p[1]);
      }
    for (const ring of [
      ...Object.values(doc.regions).map(r => r.outer),
      ...Object.values(doc.environment?.features ?? {}).flatMap(f => [
        f.boundary.outer,
        ...f.pieces.map(p => p.polygon.outer)
      ])
    ])
      for (const p of ring) {
        minX = Math.min(minX, p[0]);
        maxX = Math.max(maxX, p[0]);
        minY = Math.min(minY, p[1]);
        maxY = Math.max(maxY, p[1]);
      }
    center = [(minX + maxX) / 2, (minY + maxY) / 2];
    extent = Math.max(maxX - minX, maxY - minY) * 1.05;
  }
  const frame: VectorPolygon = {
      outer: [
        [center[0] - extent / 2, center[1] - extent / 2],
        [center[0] + extent / 2, center[1] - extent / 2],
        [center[0] + extent / 2, center[1] + extent / 2],
        [center[0] - extent / 2, center[1] + extent / 2]
      ],
      holes: []
    },
    surfaces: VectorRenderSurface[] = [],
    warnings: string[] = [];
  /** Yard trees of burgage plots (B5): derived from the plots when drawn, never saved. */
  const yardTrees: VectorLandscapeTree[] = [];
  const terrain = vectorTerrain(doc);
  const hiddenFeatures = new Set(doc.environment?.hidden ?? []);
  const hiddenPaths = new Set(
    Object.values(doc.environment?.features ?? {})
      .filter(f => hiddenFeatures.has(f.id))
      .flatMap(f => f.pathIds)
  );
  for (const id of hiddenPaths) hidden.add(id);
  paths = paths.filter(p => !hiddenPaths.has(p.id));
  const prisms: ReliefPrism[] = [],
    cuts: ReliefCut[] = [];
  // The finished ground: the natural ground, cut down where level ground (a yard terrace) lies below it. Indexed on
  // first use, once every cut is known (natural relief §4.1, §7.1).
  let cutIndex: Map<string, ReliefCut[]> | undefined;
  const CUT_CELL = 24;
  // Town streets are the ground smoothed, junctions level, highways graded and sunk in (natural relief §5.2).
  const roads = terrain.relief
    ? vectorStreetSurface(vectorRoadRibbons(doc).ribbons, terrain.heightAt, {
        townPoints: [
          ...Object.values(doc.placements).flatMap(p => (p.building ? [polygonCentroid(p.site.outer)] : [])),
          ...Object.values(doc.fabric?.cells ?? {}).flatMap(cell =>
            Array.from({ length: cellHouseCount(cell) }, (_, i) => polygonCentroid(cellHouseRing(cell, i)))
          )
        ],
        bridgeHeads: terrain.bridgeHeads,
        ...(terrain.holdsLevels ? { heldLevel: terrain.roadLevelAt } : {}),
        gates: vectorGateFloors(doc),
        // Market places are level ground of their own: one plane each (§5.3).
        squares: Object.values(doc.environment?.features ?? {})
          .filter(f => f.kind === "market")
          .map(f => f.boundary.outer),
        // What stands on a square or a street keeps the steps at its edge off it.
        squareObstacles: [
          ...Object.values(doc.placements).map(p => p.site.outer),
          ...Object.values(doc.environment?.features ?? {})
            .filter(f => f.kind === "market")
            .flatMap(f =>
              f.pieces
                .filter(
                  piece =>
                    piece.role !== "ground" &&
                    !piece.id.includes(":aisle:") &&
                    !(piece.role === "stall" && f.settings.activity === "closed")
                )
                .map(piece => piece.polygon.outer)
            )
        ]
      })
    : undefined;
  const entrances: { id: string; floor: number; level: number | null }[] = [];
  /** Landmark placements whose BV models declare doorways that may need external stairs down their plinths. */
  const pendingStairs: { placement: VectorPlacement; floor: number }[] = [];
  /** The street's edge before a door, or undefined when no street lies near (§5.1). */
  const streetLevel = (p: Point) => roads?.entranceLevel(p) ?? undefined;
  /**
   * A building's floor at its street (§5.1), unless the street stands so far above its ground that the plinth would
   * pass the exposure the generation built it under (a street along the brow of a drop above its lot, not the one it
   * was built to): then the street is out of reach and the building stands on its door's own ground.
   */
  const reachedFloor = (
    ring: Point[],
    street: Point | undefined,
    entry: number | undefined,
    door: Point | undefined,
    exposureMax: number
  ) => {
    const level = terrain.floorAt(ring, entry !== undefined ? street : door, entry ?? (door && terrain.heightAt(door)));
    if (entry === undefined || level.floor - level.low <= exposureMax) return { level, entry };
    return { level: terrain.floorAt(ring, door, door && terrain.heightAt(door)), entry: undefined };
  };
  const roadSurfaceAt = (p: Point) => roads?.roadAt(p) ?? groundAt(p);
  const yardGroundFromNatural = (p: Point, natural: number): number => {
    if (!cuts.length) return natural;
    if (!cutIndex) {
      cutIndex = new Map();
      for (const cut of cuts) {
        const xs = cut.ring.map(q => q[0]),
          ys = cut.ring.map(q => q[1]);
        for (let x = Math.floor(Math.min(...xs) / CUT_CELL); x <= Math.floor(Math.max(...xs) / CUT_CELL); x++)
          for (let y = Math.floor(Math.min(...ys) / CUT_CELL); y <= Math.floor(Math.max(...ys) / CUT_CELL); y++) {
            const key = `${x},${y}`;
            cutIndex.set(key, [...(cutIndex.get(key) ?? []), cut]);
          }
      }
    }
    let h = natural;
    for (const cut of cutIndex.get(`${Math.floor(p[0] / CUT_CELL)},${Math.floor(p[1] / CUT_CELL)}`) ?? [])
      if (h > cut.level - 0.25 && pointInPolygon(p, cut.ring)) h = cut.level - 0.25;
    return h;
  };
  const groundAtFromNatural = (p: Point, natural: number): number => {
    const h = yardGroundFromNatural(p, natural);
    return roads ? roads.finishGround(p, h) : h;
  };
  const groundAt = (p: Point): number => groundAtFromNatural(p, terrain.heightAt(p));
  const yardGroundAt = (p: Point): number => yardGroundFromNatural(p, terrain.heightAt(p));
  const plinth = (id: string, ring: Point[], level: { floor: number; low: number }, capColor?: string) => {
    if (level.floor - level.low > 0.05) {
      const top = capColor ? level.floor - 0.02 : level.floor;
      prisms.push({
        id,
        ring,
        bottom: ring.map(() => level.low - 0.3),
        top: ring.map(() => top),
        sideColor: STONE_COLOR,
        ...(capColor ? { capColor } : {})
      });
    }
  };
  /** Ground height at a footprint on a tilted square (§5.3): level at the highest corner, plinth down to the lowest. */
  const squareFootprintLevel = (ring: readonly Point[]) => {
    if (!roads || roads.squareAt(polygonCentroid(ring as Point[])) === null) return null;
    let low = Infinity,
      high = -Infinity;
    for (const p of [polygonCentroid(ring as Point[]), ...ring]) {
      const h = roads.squareAt(p, 2);
      if (h === null) continue;
      if (h < low) low = h;
      if (h > high) high = h;
    }
    return Number.isFinite(high) ? { floor: high + 0.05, low, high } : null;
  };
  const add = (item: VectorRenderSurface) => {
    if (hiddenPaths.has(item.id)) return;
    if (terrain.hasRelief) {
      // A flight let into a square's edge opens its surface (§5.3).
      if (
        item.kind === "feature" &&
        item.featureKind === "market" &&
        item.pieceRole === "ground" &&
        roads?.squareNotches.length
      )
        item.polygons = regionBoolean(
          item.polygons,
          roads.squareNotches.map(outer => ({ outer, holes: [] })),
          "difference"
        );
      if (item.kind === "building" && terrain.relief) {
        // A building's floor meets its street or, when set back in a yard, its door's own ground; a plinth carries the
        // downhill side down to the ground without cutting the terrain mesh under closed buildings (§5.1).
        const ring = item.polygons[0].outer,
          access = item.placement?.accesses[0],
          // Street-block facilities (workhomes, workshops) link to fabric streets via `building.entrances[0].connector`
          // rather than `accesses` (which only reference top-level `doc.paths`).
          entrance = item.placement?.building?.entrances?.[0],
          reach =
            (access && doc.paths[access.pathId] ? evaluateAnchor(doc.paths[access.pathId], access) : undefined) ??
            entrance?.connector.at(-1),
          // A stall or a cross on a square, or a works set back in its yard, reaches no street.
          street =
            reach && nearestOnPolyline(reach, [...ring, ring[0]]).dist <= STREET_REACH_METERS ? reach : undefined,
          entry = street ? streetLevel(street) : undefined,
          squareLevel = squareFootprintLevel(ring),
          modelEntrances = item.placement
            ? placementEntrances(item.placement.modelId, item.placement.appearance?.quality)
            : [];
        // Large churches on a slope embed their uphill masonry up to 1.5 m (below their windows) so their downhill
        // portals do not perch on an excessive cliff (§5.1).
        let level: { floor: number; low: number; high: number },
          entered = entry;
        if (squareLevel) level = squareLevel;
        else if (item.placement && modelEntrances.length) {
          const range = terrain.groundRange(ring),
            { axisX, axisZ } = planAxes((item.placement.facingDegrees * Math.PI) / 180),
            doorGrounds = modelEntrances.map(e => {
              const p: Point = [
                item.placement!.position[0] +
                  (e.local[0] + e.outward[0]) * axisX[0] +
                  (e.local[1] + e.outward[1]) * axisZ[0],
                item.placement!.position[1] +
                  (e.local[0] + e.outward[0]) * axisX[1] +
                  (e.local[1] + e.outward[1]) * axisZ[1]
              ];
              return Math.min(terrain.heightAt(p), roads?.roadAt(p) ?? Infinity);
            }),
            target = doorGrounds.reduce((sum, h) => sum + h, 0) / doorGrounds.length + 0.15,
            floor = Math.min(range.high + 0.15, Math.max(target, range.high - 1.5));
          level = { floor, low: range.low, high: range.high };
        } else {
          // A rear building set back in a yard levels its floor to its door's own ground rather than floating at the
          // uphill corner, so its doorway meets the yard naturally (§5.1).
          const reached = reachedFloor(
            ring,
            street,
            entry,
            entrance?.point,
            item.buildingKind === "housing" ? EXPOSURE_MAX_METERS : LANDMARK_EXPOSURE_MAX_METERS
          );
          level = reached.level;
          entered = reached.entry;
        }
        entrances.push({ id: item.id, floor: level.floor, level: entered ?? null });
        item.elevationMeters += level.floor - 0.1;
        plinth(item.id, ring, level, modelEntrances.length ? "#d4cbb8" : undefined);
        if (item.placement && modelEntrances.length)
          pendingStairs.push({ placement: item.placement, floor: level.floor });
      } else if (item.kind === "building")
        item.elevationMeters += terrain.foundationAt(item.id, item.polygons[0].outer);
      else if (item.kind !== "bridge")
        item.heightAt =
          item.kind === "river"
            ? p => terrain.waterAt(p) ?? terrain.heightAt(p)
            : item.kind === "feature" && item.featureKind === "market" && roads
              ? p => roads.squareAt(p, 0.5) ?? groundAt(p)
              : ["road", "junction", "access"].includes(item.kind)
                ? roads
                  ? item.kind === "junction"
                    ? p => roads.junctionAt(p, 3) ?? roadSurfaceAt(p)
                    : roadSurfaceAt
                  : terrain.surfaceAt
                : groundAt;
    }
    const clipped = regionBoolean(item.polygons, [frame], "intersection");
    if (clipped.length) surfaces.push({ ...item, polygons: clipped });
  };
  const withinFrame = (ring: Point[]) =>
    ring.every(
      p =>
        p[0] > center[0] - extent / 2 &&
        p[0] < center[0] + extent / 2 &&
        p[1] > center[1] - extent / 2 &&
        p[1] < center[1] + extent / 2
    );
  for (const r of Object.values(doc.regions))
    add({
      id: r.id,
      kind: "region",
      polygons: doc.environment?.harbor
        ? regionBoolean([r], doc.environment.harbor.navigation.water, "difference")
        : [r],
      color: {
        forest: "#72976a",
        farm: "#b7ae71",
        park: "#a1bb87",
        cemetery: "#c1beb1",
        district: "#bfc8ab",
        reservation: "#bfc8ab"
      }[r.kind],
      heightMeters: 0,
      elevationMeters: 0.005
    });
  const early = urban && ["inputs", "skeleton", "regions"].includes(stage),
    nodes = (
      stage === "inputs" && doc.generation?.inputRevision === doc.revision
        ? (urban?.baseGeneration ?? doc.generation).inputNodes
        : Object.values(early ? urban.baseConnections.nodes : doc.connections.nodes)
    )
      .map(n => ({ ...n, anchors: n.anchors.filter(a => !hidden.has(a.pathId)) }))
      .filter(n => n.anchors.length),
    sceneDoc = { ...doc, connections: { ...doc.connections, nodes: Object.fromEntries(nodes.map(n => [n.id, n])) } };
  for (const n of nodes) {
    const j = junctionSurface(sceneDoc, n.id);
    if (j)
      add({ id: n.id, kind: "junction", polygons: [j], color: "#c7ae84", heightMeters: 0.03, elevationMeters: 0.02 });
  }
  if (
    ["regions", "blocksAndLanes", "facilities", "housing"].includes(stage) &&
    doc.generation?.inputRevision === doc.revision
  )
    for (const b of urban && stage === "regions" ? urban.baseGeneration.blocks : doc.generation.blocks)
      add({
        id: b.id,
        kind: "block",
        polygons: [b],
        color:
          urban && stage !== "regions"
            ? { commerce: "#ddd0a6", craft: "#d5c2ab", hazard: "#c9b6b0", river: "#b9cec7", residential: "#d5d1a9" }[
                urban.districts.find(d => d.id === b.id)?.use ?? "residential"
              ]
            : b.reachable
              ? "#d5d1a9"
              : "#d9c9b9",
        heightMeters: 0,
        elevationMeters: 0.01
      });
  for (const p of paths.filter(p => p.role === "road"))
    add({
      id: p.id,
      kind: "road",
      polygons: [pathSurface(p)],
      color: "#c7ae84",
      heightMeters: 0.04,
      elevationMeters: 0.02
    });
  for (const w of doc.environment?.harbor ? [] : (doc.site?.water ?? []))
    add({ id: w.id, kind: "river", polygons: w.polygons, color: "#71abc4", heightMeters: 0, elevationMeters: 0.08 });
  // A harbour's water stands for the site's water and lies under its bridges, as the site's water does.
  const harbor = doc.environment?.harbor ? vectorHarborSurfaces(doc.environment.harbor) : [];
  surfaces.push(...harbor.filter(h => h.pieceRole === "harbor-water"));
  const defenseWalls = new Set(Object.values(doc.environment?.defenses ?? {}).flatMap(p => p.circuit.wallPathIds));
  for (const p of paths.filter(p => p.role !== "road" && !defenseWalls.has(p.id))) {
    if (p.role === "river" && doc.site?.water.some(w => w.riverPathId === p.id)) continue;
    const polygons =
      p.role === "wall"
        ? regionBoolean(
            [pathSurface(p)],
            Object.values(doc.connections.gates)
              .filter(g => g.wallPathId === p.id)
              .map(g => ({ outer: gateOpening(doc, g), holes: [] })),
            "difference"
          )
        : [pathSurface(p)];
    add({
      id: p.id,
      kind: p.role,
      polygons,
      color: p.role === "wall" ? "#655b53" : "#71abc4",
      heightMeters:
        p.role === "wall"
          ? (Object.values(doc.environment?.features ?? {}).find(f => f.pathIds.includes(p.id))?.settings
              .heightMeters ?? 10) * 0.6
          : 0,
      elevationMeters: p.role === "wall" ? 0.1 : 0.08
    });
  }
  const waters = vectorWaterSurfaces(doc);
  for (const b of Object.values(doc.connections.bridges)) {
    if (hidden.has(b.roadPathId)) continue;
    // Its ground was raised, or dug, since it was laid: too little stands under its deck to draw it (dry bridge §3).
    if (terrain.dryBridges.some(d => d.id === b.id && !d.clear)) {
      warnings.push(`dry-bridge-low:${b.id}`);
      continue;
    }
    add({
      id: b.id,
      kind: "bridge",
      polygons: [{ outer: bridgeGeometry(doc, b, waters).deck, holes: [] }],
      color: b.structure === "stone" ? "#a69d8c" : "#a98050",
      heightMeters: 0.3,
      elevationMeters: terrain.hasRelief ? terrain.bridgeElevation(b.id) : 0.16
    });
  }
  const hiddenPlacements = new Set(
    Object.values(doc.environment?.features ?? {})
      .filter(f => hiddenFeatures.has(f.id))
      .flatMap(f => f.placementIds)
  );
  for (const p of Object.values(doc.placements)) {
    if (hiddenPlacements.has(p.id) || packedMarketPitch(p.modelId, p.appearance?.activity)) continue;
    if (checkpoint && !checkpoint.placementIds.includes(p.id)) continue;
    for (const e of p.building?.entrances ?? []) {
      const path: VectorPath = {
        id: p.id,
        revision: 0,
        role: "road",
        origin: "automatic",
        editPolicy: "editable",
        source: curveSource(e.connector, "polyline", false),
        width: { leftMeters: e.widthMeters / 2, rightMeters: e.widthMeters / 2, stations: [] }
      };
      add({
        id: p.id,
        kind: "access",
        polygons: [pathSurface(path)],
        color: "#c7ae84",
        heightMeters: 0.02,
        elevationMeters: 0.025
      });
    }
    // A wet tannery's revetment out to the bank, and its intake and effluent channels across it (tanners' row T2b).
    const works = tanneryWaterWorks(doc, p);
    if (works) {
      if (works.revetment.length)
        add({
          id: p.id,
          kind: "access",
          polygons: works.revetment,
          color: "#a39883",
          heightMeters: 0.05,
          elevationMeters: 0.03
        });
      if (works.channels.length)
        add({
          id: p.id,
          kind: "access",
          polygons: works.channels,
          color: "#5f97b0",
          heightMeters: 0.02,
          elevationMeters: 0.09
        });
    }
    const b = p.building,
      display = p.display;
    add({
      id: p.id,
      kind: "building",
      polygons: b?.footprint ?? display?.footprint ?? [p.site],
      color: b?.kind === "facility" || display?.kind === "facility" ? "#ac7858" : "#99816b",
      heightMeters: b?.heightMeters ?? display?.heightMeters ?? (b?.storeys ? b.storeys * 3.2 : 6),
      elevationMeters: 0.1,
      placement: p,
      provisional: b?.provenance === "provisional" || display?.provenance === "massing",
      buildingKind: b?.kind ?? display?.kind ?? "manual"
    });
  }
  // Generated districts: streets and lanes from the lane stage, houses with the housing stage.
  if (doc.fabric && (!urban || ["blocksAndLanes", "facilities", "housing"].includes(stage))) {
    // Streets of a district and lanes of a street block are drawn as one surface: their union, because lines
    // overlap at every junction. A union over the clipping budget falls back to one surface per line.
    const surface = (id: string, points: Point[], widthMeters: number): VectorPolygon | undefined => {
      try {
        const path: VectorPath = {
          id,
          revision: 0,
          role: "road",
          origin: "automatic",
          editPolicy: "editable",
          source: curveSource(points, "polyline", false),
          width: { leftMeters: widthMeters / 2, rightMeters: widthMeters / 2, stations: [] }
        };
        return pathSurface(path);
      } catch {
        warnings.push(`fabric-line:${id}`);
        return undefined;
      }
    };
    const road = (id: string, polygons: VectorPolygon[]) =>
      add({ id, kind: "road", polygons, color: "#c7ae84", heightMeters: 0.04, elevationMeters: 0.02 });
    const lines = (
      owner: string,
      kind: "s" | "l",
      packed: VectorFabricLines,
      origin: Point,
      detached: { index: number }[] = []
    ) => {
      const parts: [string, VectorPolygon][] = [];
      for (let i = 0; i < packed.widths.length; i++) {
        // A line moved to a `VectorPath` is drawn as that path.
        if (detached.some(l => l.index === i)) continue;
        const id = `${owner}~${kind}${i}`,
          polygon = surface(id, unpackLine(packed, i, origin), packed.widths[i]);
        if (polygon) parts.push([id, polygon]);
      }
      if (!parts.length) return;
      try {
        road(
          `${owner}~${kind}`,
          regionBoolean(
            parts.map(p => p[1]),
            [],
            "union",
            false
          )
        );
      } catch {
        for (const [id, polygon] of parts) road(id, [polygon]);
      }
    };
    // The mesh editor's massing rules read the period, climate and culture of the FMG burg.
    const descriptor = doc.site?.descriptor,
      massing = massingContext({
        period: doc.context.historicalPeriod,
        // A standalone town's chosen biome too (P9j-3), as the mesh editor's massing reads the city's biome.
        biome: descriptor?.biome ?? (vectorSiteBiome(descriptor, doc.context.requestedSettings) as BurgSiteBiome),
        civilization: descriptor?.civilization,
        seed: doc.recipe.seed
      }),
      heights = vectorHousingHeights(doc),
      appearance = vectorHouseAppearance(doc),
      // A roadside village draws its single-storey buildings with the Opus village models (plan V4).
      villageProfile = doc.urban?.settings.plotFabric === "burgage-village" ? vectorVillageProfile(doc) : undefined;
    for (const district of Object.values(doc.fabric.districts))
      lines(district.id, "s", district.streets, district.origin, district.detachedLines);
    const facilitySites = Object.values(doc.placements).flatMap(p =>
      p.building?.kind === "facility" ? [p.site.outer] : []
    );
    for (const cell of Object.values(doc.fabric.cells)) {
      lines(cell.id, "l", cell.lanes, cell.origin, cell.detachedLines);
      // Burgage plots (docs/plan/ce-burgage-plot-fabric.md B4): yards and their boundary walls, under the houses.
      // On relief each house's floor is levelled first: its yard's terraces start from it (natural relief §5.7).
      const plotDoor = plotDoorOf(cell),
        floors = new Map<number, { floor: number; low: number; high: number }>();
      if (terrain.relief)
        for (let i = 0; i < cellHouseCount(cell); i++) {
          const ring = cellHouseRing(cell, i),
            [door, access] = plotDoor(ring) ?? unpackPoints(cell.houses.entrances, cell.origin, 2 * i, 2 * i + 2),
            // A front house takes the street's level; a rear house set back in its yard levels its floor to its own
            // doorway's ground so its door meets the yard naturally (§5.1).
            nearStreet = nearestOnPolyline(access, [...ring, ring[0]]).dist <= STREET_REACH_METERS,
            { level, entry } = reachedFloor(
              ring,
              access,
              nearStreet ? streetLevel(access) : undefined,
              door,
              EXPOSURE_MAX_METERS
            );
          floors.set(i, level);
          entrances.push({ id: fabricHouseId(cell.id, i), floor: level.floor, level: entry ?? null });
        }
      if (cell.plots && cellHouseCount(cell)) {
        // Yards and plot walls follow the natural relief without cutting the ground mesh, avoiding sawtooth cuts along
        // plot edges; buildings keep level floors and stone plinths (§5.1, §5.7).
        const plotSurfaces = burgagePlotSurfaces(cell, warnings, facilitySites);
        plotSurfaces.forEach(add);
        // Fruit trees in the yards' back halves, clear of every house and of every facility's whole site (B5).
        const houseRings = Array.from({ length: cellHouseCount(cell) }, (_, i) => cellHouseRing(cell, i)),
          trees = burgageYardTrees(cell, [...houseRings, ...facilitySites]);
        yardTrees.push(...trees);
        if (trees.length) add(treeCrowns(`${cell.id}~trees`, trees));
      }
      if (urban && stage !== "housing") continue;
      // One surface per street block: 2D draws it as one path, 3D batches it by storeys.
      const detached = new Set(cell.detached),
        polygons: VectorPolygon[] = [],
        houses: NonNullable<VectorRenderSurface["houses"]> = {
          ids: [],
          heightsMeters: [],
          elevationsMeters: [],
          massing: [],
          appearance: [],
          doors: []
        },
        plain: { id: string; massing: BuildingMassing }[] = [],
        plainRings: Point[][] = [];
      if (villageProfile) houses.village = [];
      for (let i = 0; i < cellHouseCount(cell); i++) {
        if (detached.has(i)) continue;
        const id = fabricHouseId(cell.id, i),
          ring = cellHouseRing(cell, i),
          parts = withinFrame(ring)
            ? [{ outer: ring, holes: [] }]
            : regionBoolean([{ outer: ring, holes: [] }], [frame], "intersection"),
          [door, access] = plotDoor(ring) ?? unpackPoints(cell.houses.entrances, cell.origin, 2 * i, 2 * i + 2),
          level = terrain.relief ? (floors.get(i) ?? terrain.floorAt(ring, access)) : undefined,
          elevation = level ? level.floor : 0.1 + (terrain.hasRelief ? terrain.foundationAt(id, ring) : 0);
        if (level) plinth(id, ring, level);
        for (const part of parts) {
          polygons.push(part);
          houses.ids.push(id);
          houses.doors!.push([door, access]);
          houses.heightsMeters.push(cell.houses.storeys[i] * FABRIC_STOREY_METERS);
          houses.elevationsMeters.push(elevation);
          if (houses.village) {
            houses.village.push(villageHouse3d(cell, i, villageProfile!, id));
            continue;
          }
          const storeys = cell.houses.storeys[i];
          plainRings.push(part.outer);
          plain.push({
            id,
            massing: lotMassing(
              massing,
              { polygon: part.outer, role: "main" },
              storeys,
              heights.floors(vectorHouseHeightKey(cell.id, cell.houses.draws[i]), storeys),
              undefined,
              id
            )
          });
        }
      }
      // Houses that share walls roof as a terrace (house-kit.md §5.2): ridges along the row, no hip between houses.
      if (!houses.village && plain.length > 1) {
        const aligned = alignTerraceRoofs(
          plain.map((house, k) => ({ polygon: plainRings[k], massing: house.massing }))
        );
        aligned.forEach((massing, k) => {
          plain[k].massing = massing;
        });
      }
      for (const styled of appearance(cell.id, !cell.inside, plain)) {
        houses.massing!.push(styled.massing);
        houses.appearance!.push(styled.appearance);
      }
      if (polygons.length)
        surfaces.push({
          id: cell.id,
          kind: "building",
          polygons,
          color: "#99816b",
          heightMeters: Math.max(...houses.heightsMeters),
          elevationMeters: Math.min(...houses.elevationsMeters),
          buildingKind: "housing",
          houses
        });
    }
  }
  for (const feature of Object.values(doc.environment?.features ?? {})) {
    if (hiddenFeatures.has(feature.id)) continue;
    const color = {
      castle: "#bbb4a1",
      bastion: "#b3b398",
      harbor: "#b9ad90",
      market: "#d7c69b",
      temple: "#d4cbb8",
      cemetery: "#c1beb1",
      park: "#a1bb87",
      farm: "#b7ae71",
      forest: "#72976a",
      stockade: "#b6a47f",
      palace: "#d6c9a8"
    }[feature.kind];
    // A feature's own earthworks (a castle's motte and ditch) are drawn by the ground itself: its flat surfaces, laid
    // over a mound or into a ditch, would only fight the ground there (natural relief §7.1).
    const earthworks = (doc.environment?.relief?.earthworks ?? []).some(w => w.ownerId === feature.id);
    add({
      id: feature.id,
      kind: "feature",
      polygons: [feature.boundary],
      color,
      heightMeters: 0,
      elevationMeters: 0.015,
      featureKind: feature.kind,
      pieceRole: "ground",
      ...(earthworks ? { hidden3d: true } : {})
    });
    for (const piece of feature.pieces) {
      if (feature.kind === "market" && feature.settings.activity === "closed" && piece.role === "stall") continue;
      const item: VectorRenderSurface = {
        id: piece.id,
        kind: "feature",
        polygons: [piece.polygon],
        color: piece.color,
        heightMeters: piece.heightMeters,
        elevationMeters: 0.06,
        featureKind: feature.kind,
        pieceRole: piece.role,
        ...(earthworks && piece.role === "ground" ? { hidden3d: true } : {})
      };
      if (terrain.hasRelief && piece.role !== "ground") {
        const squareLevel = piece.role === "ship" ? null : squareFootprintLevel(piece.polygon.outer);
        if (squareLevel) {
          item.elevationMeters += squareLevel.floor - 0.06;
          plinth(piece.id, piece.polygon.outer, squareLevel);
        } else if (piece.role === "structure" && terrain.relief) {
          // A castle's or a precinct's building is levelled as a house is: on its highest ground, with a stone plinth
          // down to its lowest (§5.1), so on a slope or a motte's flank it neither floats nor sinks.
          const level = terrain.floorAt(piece.polygon.outer);
          item.elevationMeters += level.floor - 0.06;
          plinth(piece.id, piece.polygon.outer, level);
        } else
          item.elevationMeters +=
            piece.role === "ship"
              ? (terrain.waterAt(piece.polygon.outer[0]) ?? terrain.heightAt(piece.polygon.outer[0]))
              : terrain.foundationAt(piece.id, piece.polygon.outer);
        // Structures stand level; their base is shared with the saved plot or sampled foundation.
        const clipped = regionBoolean(item.polygons, [frame], "intersection");
        if (clipped.length) surfaces.push({ ...item, polygons: clipped });
      } else add(item);
    }
  }
  // Ground reservations precede roads and walls in the plan view; details remain above them.
  const grounds = surfaces.filter(s => s.kind === "feature" && s.pieceRole === "ground" && s.heightMeters === 0);
  for (const ground of grounds) {
    surfaces.splice(surfaces.indexOf(ground), 1);
  }
  surfaces.unshift(...grounds);
  for (const plan of Object.values(doc.environment?.defenses ?? {}))
    surfaces.push(...vectorDefenseSurfaces(plan, frame));
  surfaces.push(...harbor.filter(h => h.pieceRole !== "harbor-water"));
  for (const ferry of Object.values(doc.environment?.ferries ?? {})) surfaces.push(...vectorFerrySurfaces(ferry));
  for (const house of Object.values(doc.environment?.monasteries ?? {}))
    surfaces.push(...vectorMonasterySurfaces(house));
  if (doc.environment?.guilds) surfaces.push(...vectorGuildSurfaces(doc.environment.guilds));
  if (doc.environment?.inns) surfaces.push(...vectorInnSurfaces(doc.environment.inns));
  if (doc.environment?.commerce) surfaces.push(...vectorCommerceSurfaces(doc.environment.commerce));
  if (doc.environment?.watermills) surfaces.push(...vectorWatermillSurfaces(doc.environment.watermills));
  if (doc.environment?.landmarks) surfaces.push(...vectorOpenLandmarkSurfaces(doc.environment.landmarks));
  // Open land by use (U5b), under the woodland: tilled, mown, grazed, and wild ground in the biome's ground colour.
  const landUse = doc.environment?.landUse;
  if (landUse) {
    const wildColor =
      landUse.landClass === "desert"
        ? "#e3d3a4"
        : landUse.landClass === "steppe"
          ? "#d6cf9a"
          : landUse.landClass === "wetland"
            ? "#a9bfa0"
            : landUse.landClass === "cold"
              ? "#c9cbbd"
              : "#b9c48f";
    const colors = { arable: "#d9c98c", meadow: "#a8cc7e", pasture: "#c3d394", wild: wildColor } as const;
    for (const zone of landUse.zones)
      surfaces.push({
        id: `environment:land-use:${zone.kind}`,
        kind: "feature",
        featureKind: "farm",
        pieceRole: `land-use-${zone.kind}`,
        polygons: zone.regions,
        color: colors[zone.kind],
        elevationMeters: 0.005,
        heightMeters: 0
      });
    // Furlongs (U5c): each great field in its course of the rotation, each selion in its holder's own shade of the
    // course ("each patch growing its own crop", Slater 1907); the arable between bundles shows as headland.
    const shades: Record<VectorFurlongCourse, string[]> = {
      winter: ["#cfb56a", "#d9c27a", "#e2cd8a", "#c6ab62"],
      spring: ["#bfc37a", "#c9cb86", "#d3d394", "#b6bb72"],
      fallow: ["#b8bf94", "#c2c79f", "#aeb68a", "#c9c9a6"]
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
        elevationMeters: 0.006,
        heightMeters: 0
      });
    }
  }
  if (doc.environment?.forest)
    surfaces.push({
      id: "environment:forest",
      kind: "feature",
      featureKind: "forest",
      pieceRole: `forest-${doc.environment.forest.density}`,
      polygons: doc.environment.forest.regions,
      color: "#5f7f4e",
      elevationMeters: 0.01,
      heightMeters: 0
    });
  // Water points (P7d), in the mesh editor's colours (aerialLandmarksSvg): rim, water, access path.
  for (const w of doc.urban?.wells ?? []) {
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
  if (doc.environment?.landscape)
    for (const surface of vectorLandscapeSurfaces(doc.environment.landscape)) add(surface);
  if (terrain.relief) {
    // BV facilities drawn outside `doc.placements` stand on their foundation level: give them stone plinths so they do
    // not float downhill (§5.1).
    const addFacilityFootprint = (id: string, ring: Point[]) => {
      if (ring.length < 3) return;
      const level = terrain.floorAt(ring);
      plinth(id, ring, level);
    };
    for (const inn of doc.environment?.inns ?? []) addFacilityFootprint(inn.id, inn.footprint);
    for (const hall of doc.environment?.guilds?.halls ?? []) addFacilityFootprint(hall.id, hall.footprint);
    for (const yard of doc.environment?.guilds?.yards ?? []) addFacilityFootprint(yard.id, yard.polygon);
    for (const yard of doc.environment?.commerce?.yards ?? []) addFacilityFootprint(yard.id, yard.polygon);
    for (const store of doc.environment?.commerce?.warehouses ?? []) addFacilityFootprint(store.id, store.footprint);
    for (const item of doc.environment?.landmarks?.gallows ?? []) {
      const r = item.moundRadius;
      addFacilityFootprint(item.id, [
        [item.center[0] - r, item.center[1] - r],
        [item.center[0] + r, item.center[1] - r],
        [item.center[0] + r, item.center[1] + r],
        [item.center[0] - r, item.center[1] + r]
      ]);
    }
    for (const mill of doc.environment?.landmarks?.windmills ?? []) {
      const r = 3.5,
        ring = Array.from(
          { length: 8 },
          (_, k): Point => [
            mill.center[0] + Math.cos((k / 8) * Math.PI * 2) * r,
            mill.center[1] + Math.sin((k / 8) * Math.PI * 2) * r
          ]
        ),
        floor = terrain.heightAt(mill.center),
        { low } = terrain.groundRange(ring);
      plinth(mill.id, ring, { floor, low });
    }
  }
  const castle = surfaces.some(s => s.id === CASTLE_FEATURE_ID) ? vectorCastleAssembly(doc) : undefined,
    stockade = surfaces.some(s => s.id === STOCKADE_FEATURE_ID) ? vectorStockadeAssembly(doc) : undefined,
    castleCurtain = `${CASTLE_FEATURE_ID}:curtain`;
  if (castle) {
    // The works before the gate are drawn from what the kit raises (fort approach consistency §9); a document saved
    // with the style's outwork among the castle's pieces leaves that piece out.
    for (let i = surfaces.length - 1; i >= 0; i--) {
      const s = surfaces[i];
      if (
        s.featureKind === "castle" &&
        s.pieceRole === "structure" &&
        s.polygons.length === 1 &&
        isLegacyOutworkPiece(s.polygons[0].outer, castle.legacyOutworkOutlines)
      ) {
        surfaces.splice(i, 1);
        const prism = prisms.findIndex(p => p.id === s.id);
        if (prism >= 0) prisms.splice(prism, 1);
      }
    }
    for (const item of castleGateWorkSurfaces(castle.gateWorks)) add(item);
  }
  // The scattered castle's outposts (scattered castle §7): walls of the main castle's curtain's material and height.
  const curtainWall = castle?.input.walls[0],
    outposts = curtainWall ? vectorCastleOutposts(doc, curtainWall) : [];
  if (outposts.length && curtainWall)
    for (const item of castleOutpostSurfaces(
      outposts.map(o => o.works),
      curtainWall.thicknessMeters * CASTLE_OUTPOST_WALL_SHARE
    ))
      add(item);
  // The castle's court on a slope: its platform built up with a stone face where the ground falls below it, the ground
  // cut down to it where the ground rises above it (natural relief §5.5). Added before the terrain mesh is sampled so
  // the ground lattice cuts down cleanly beneath the court.
  if (castle?.terrace) {
    const grounds = castle.terrace.map(p => terrain.heightAt(p)),
      surface = castle.baseMeters - 0.02;
    prisms.push({
      id: `${CASTLE_FEATURE_ID}:terrace`,
      ring: castle.terrace,
      bottom: grounds.map(g => Math.min(g, surface) - 0.3),
      top: castle.terrace.map(() => surface),
      sideColor: STONE_COLOR,
      capColor: "#cfc3a8"
    });
    cuts.push({ ring: castle.terrace, level: castle.baseMeters });
  }
  if (castle?.innerTerrace) {
    const top = castle.innerTerrace.topMeters - 0.02,
      bottom = castle.baseMeters - 0.3;
    prisms.push({
      id: `${CASTLE_FEATURE_ID}:inner-terrace`,
      ring: castle.innerTerrace.ring,
      bottom: castle.innerTerrace.ring.map(() => bottom),
      top: castle.innerTerrace.ring.map(() => top),
      sideColor: STONE_COLOR,
      capColor: "#dfd5bc"
    });
  }
  cutIndex = undefined;
  let terrainMesh: VectorRenderData["terrain"],
    contours: ContourLine[] | undefined,
    contourIntervalMeters: number | undefined,
    cliffHachures: [Point, Point][] | undefined;
  if (terrain.hasRelief) {
    // Fine enough for a motte or a castle hill: about 4 m in a town frame, no more than 385² vertices, with cells
    // straddling building/yard/castle/street cuts refined to ~1 m so coarse triangles never drape over levelled ground
    // (docs/plan/ce-meshless-natural-relief.md §7.1).
    const count = Math.max(64, Math.min(384, Math.ceil(extent / 4))),
      grid = count + 1,
      step = extent / count,
      originX = center[0] - extent / 2,
      originY = center[1] - extent / 2,
      points: [number, number, number][] = [],
      indices: number[] = [],
      colors: number[] = [],
      naturalY = new Float32Array(grid * grid),
      finishedY = new Float32Array(grid * grid),
      cutDepth = new Float32Array(grid * grid);
    for (let y = 0; y <= count; y++)
      for (let x = 0; x <= count; x++) {
        const p: Point = [originX + x * step, originY + y * step],
          nat = terrain.heightAt(p),
          fin = groundAtFromNatural(p, nat),
          idx = y * grid + x;
        naturalY[idx] = nat;
        finishedY[idx] = fin;
        cutDepth[idx] = Math.max(0, nat - fin);
        points.push([p[0], fin - 0.01, p[1]]);
      }
    const natAt = (x: number, y: number) =>
      naturalY[Math.min(count, Math.max(0, y)) * grid + Math.min(count, Math.max(0, x))];
    // Earth on gentle ground, grey rock on natural slopes steeper than 1:1 (§7.1). Using the natural slope avoids
    // painting vertical cut edges around buildings and yards as bare rock.
    const earthOrRock = (slope: number) => {
      const rock = Math.min(1, Math.max(0, (slope - 0.7) / 0.5));
      return [0.925 + (0.55 - 0.925) * rock, 0.902 + (0.54 - 0.902) * rock, 0.851 + (0.52 - 0.851) * rock];
    };
    // A castle scarp's face shows what it is cut in (castle scarp §8.1, K4): bare earth on a hill, rock above.
    const scarps = (doc.environment?.relief?.earthworks ?? []).filter((w): w is VectorScarp => w.kind === "scarp"),
      scarpFace = (p: Point, ground: number) => {
        for (const e of scarps) {
          const face = scarpFaceAt(e, p, ground);
          if (face) return face;
        }
        return undefined;
      },
      groundColor = (p: Point, ground: number, slope: number) => {
        const face = scarps.length ? scarpFace(p, ground) : undefined;
        if (face === "earth") return SCARP_EARTH_COLOR;
        return earthOrRock(face ? Math.max(slope, 1.2) : slope);
      };
    for (let y = 0; y <= count; y++)
      for (let x = 0; x <= count; x++)
        colors.push(
          ...groundColor(
            [originX + x * step, originY + y * step],
            naturalY[y * grid + x],
            Math.hypot(natAt(x + 1, y) - natAt(x - 1, y), natAt(x, y + 1) - natAt(x, y - 1)) / (2 * step)
          )
        );
    // A stronghold's cliffs (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §11.1), generalized to natural
    // heightmap cliffs without a `rock-mass` (bounded by MAX_NATURAL_CLIFF_CELLS): steep cells are refined to ~1 m
    // so cliff brows and scarp faces stay sharp and coloured with rock gradient slopes.
    const hasRockMass = (doc.environment?.relief?.parts ?? []).some(part => part.kind === "rock-mass");
    let cliffs: Uint8Array | undefined;
    if (terrain.relief && hasRockMass) {
      cliffs = new Uint8Array(count * count);
      for (let y = 0; y < count; y++)
        for (let x = 0; x < count; x++) {
          const i00 = y * grid + x,
            n00 = naturalY[i00],
            n10 = naturalY[i00 + 1],
            n01 = naturalY[i00 + grid],
            n11 = naturalY[i00 + grid + 1];
          if (Math.max(n00, n10, n01, n11) - Math.min(n00, n10, n01, n11) > step * CLIFF_CELL_GRADE)
            cliffs[y * count + x] = 1;
        }
    } else if (terrain.relief) {
      const candidates: { idx: number; drop: number }[] = [];
      for (let y = 0; y < count; y++)
        for (let x = 0; x < count; x++) {
          const i00 = y * grid + x,
            n00 = naturalY[i00],
            n10 = naturalY[i00 + 1],
            n01 = naturalY[i00 + grid],
            n11 = naturalY[i00 + grid + 1],
            drop = Math.max(n00, n10, n01, n11) - Math.min(n00, n10, n01, n11);
          if (drop > step * NATURAL_CLIFF_CELL_GRADE) candidates.push({ idx: y * count + x, drop });
        }
      if (candidates.length) {
        cliffs = new Uint8Array(count * count);
        if (candidates.length > MAX_NATURAL_CLIFF_CELLS) candidates.sort((a, b) => b.drop - a.drop);
        const keep = Math.min(candidates.length, MAX_NATURAL_CLIFF_CELLS);
        for (let i = 0; i < keep; i++) cliffs[candidates[i].idx] = 1;
      }
    }
    const sub = terrain.relief ? Math.max(2, Math.min(4, Math.ceil(step / 1))) : 1,
      refined = new Uint8Array(count * count);
    if (sub > 1) {
      const mark = new Uint8Array(count * count);
      for (let y = 0; y < count; y++)
        for (let x = 0; x < count; x++) {
          const i00 = y * grid + x,
            c00 = cutDepth[i00],
            c10 = cutDepth[i00 + 1],
            c01 = cutDepth[i00 + grid],
            c11 = cutDepth[i00 + grid + 1];
          if (Math.max(c00, c10, c01, c11) - Math.min(c00, c10, c01, c11) > 0.15) mark[y * count + x] = 1;
        }
      if (cliffs) for (let i = 0; i < mark.length; i++) if (cliffs[i]) mark[i] = 1;
      // A scarp's face is drawn finely however gentle (an earth face is 40°, under the cliff grade), so its brow and
      // foot stay sharp lines and the berm does not sag into it (castle scarp §8.1).
      if (scarps.length)
        for (let y = 0; y < count; y++)
          for (let x = 0; x < count; x++) {
            if (mark[y * count + x]) continue;
            // The face runs 5 to 6 m out (§7.2), wider than a cell, so one of a face cell's corners lies on it.
            const i00 = y * grid + x;
            if (
              scarpFace([originX + x * step, originY + y * step], naturalY[i00]) ||
              scarpFace([originX + (x + 1) * step, originY + y * step], naturalY[i00 + 1]) ||
              scarpFace([originX + x * step, originY + (y + 1) * step], naturalY[i00 + grid]) ||
              scarpFace([originX + (x + 1) * step, originY + (y + 1) * step], naturalY[i00 + grid + 1])
            )
              mark[y * count + x] = 1;
          }
      // The cut at a wall's foot on natural ground is narrower than a cell: the cells along the wall are drawn finely.
      for (const e of scarps) {
        const reach = Math.max(...e.toeMeters);
        if (reach > 3 * step) continue;
        const cells = Math.ceil(reach / step);
        for (const p of e.ring) {
          const cx = Math.floor((p[0] - originX) / step),
            cy = Math.floor((p[1] - originY) / step);
          for (let y = Math.max(0, cy - cells); y <= Math.min(count - 1, cy + cells); y++)
            for (let x = Math.max(0, cx - cells); x <= Math.min(count - 1, cx + cells); x++) mark[y * count + x] = 1;
        }
      }
      for (let y = 0; y < count; y++)
        for (let x = 0; x < count; x++) {
          if (!mark[y * count + x]) continue;
          refined[y * count + x] = 1;
          if (x > 0) refined[y * count + x - 1] = 1;
          if (x + 1 < count) refined[y * count + x + 1] = 1;
          if (y > 0) refined[(y - 1) * count + x] = 1;
          if (y + 1 < count) refined[(y + 1) * count + x] = 1;
        }
      // Also refine every cell overlapping a building/yard/castle cut so narrow footprints between grid points cut cleanly.
      for (const cut of cuts) {
        let minX = Infinity,
          minY = Infinity,
          maxX = -Infinity,
          maxY = -Infinity;
        for (const [qx, qy] of cut.ring) {
          if (qx < minX) minX = qx;
          if (qx > maxX) maxX = qx;
          if (qy < minY) minY = qy;
          if (qy > maxY) maxY = qy;
        }
        const x0 = Math.max(0, Math.floor((minX - originX) / step) - 1),
          x1 = Math.min(count - 1, Math.floor((maxX - originX) / step) + 1),
          y0 = Math.max(0, Math.floor((minY - originY) / step) - 1),
          y1 = Math.min(count - 1, Math.floor((maxY - originY) / step) + 1);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) refined[y * count + x] = 1;
      }
    }
    const pushQuad = (i00: number, i10: number, i01: number, i11: number) => {
      // Pick the lower diagonal so a high corner outside a cut drapes as little as possible into the lowered side.
      if (points[i00][1] + points[i11][1] < points[i10][1] + points[i01][1]) indices.push(i00, i10, i11, i00, i11, i01);
      else indices.push(i00, i10, i01, i10, i11, i01);
    };
    const isRefined = (x: number, y: number) =>
      x >= 0 && x < count && y >= 0 && y < count && refined[y * count + x] === 1;
    // The natural heights of a refined cell's sub-grid with a one-point margin, so every sub-vertex is coloured by its
    // own fine slope from the same samples its neighbour cell takes (no 4 m colour seams; docs/plan/
    // ce-meshless-real-castle-references.md §11, the 3D ground's steps).
    const natStride = sub + 3;
    const natBuf = new Float64Array(natStride * natStride);
    // Fine natural heights by fine-grid index: neighbouring refined cells share their edges and margins.
    const fineSpan = count * sub + 3,
      fineNatural = new Map<number, number>();
    // Sub-vertices shared by two refined cells, by position: a refined cell reuses the vertex its neighbour made on
    // their common edge (and the coarse grid's corners), so `computeVertexNormals` averages across the edge instead of
    // leaving a shading seam round every refined cell.
    const shared = new Map<number, number>();
    const subKey = (gx: number, gy: number) => gy * (count * sub + 1) + gx;
    for (let y = 0; y < count; y++)
      for (let x = 0; x < count; x++) {
        const i00 = y * grid + x,
          i10 = i00 + 1,
          i01 = i00 + grid,
          i11 = i01 + 1;
        if (!refined[y * count + x]) {
          // On ground no cut touches, the diagonal nearer the true height at the cell's centre: the "lower" rule
          // flips from cell to cell on a natural slope and saws it into steps.
          if (cutDepth[i00] + cutDepth[i10] + cutDepth[i01] + cutDepth[i11] === 0) {
            // The centre by Catmull-Rom over the 4 × 4 coarse heights round the cell, like the lattice itself.
            const cr = (a: number, b: number, c: number, d: number) => (9 * (b + c) - a - d) / 16;
            const row = (ry: number) => cr(natAt(x - 1, ry), natAt(x, ry), natAt(x + 1, ry), natAt(x + 2, ry));
            const mid = cr(row(y - 1), row(y), row(y + 1), row(y + 2)) - 0.01;
            if (
              Math.abs((points[i00][1] + points[i11][1]) / 2 - mid) <=
              Math.abs((points[i10][1] + points[i01][1]) / 2 - mid)
            )
              indices.push(i00, i10, i11, i00, i11, i01);
            else indices.push(i00, i10, i01, i10, i11, i01);
          } else pushQuad(i00, i10, i01, i11);
          continue;
        }
        for (let iy = 0; iy < natStride; iy++) {
          const fy = y * sub + iy,
            rowOff = iy * natStride;
          for (let ix = 0; ix < natStride; ix++) {
            const fx = x * sub + ix,
              key = fy * fineSpan + fx;
            let nat = fineNatural.get(key);
            if (nat === undefined) {
              nat = terrain.heightAt([originX + ((fx - 1) / sub) * step, originY + ((fy - 1) / sub) * step]);
              fineNatural.set(key, nat);
            }
            natBuf[rowOff + ix] = nat;
          }
        }
        const snapLeft = !isRefined(x - 1, y),
          snapRight = !isRefined(x + 1, y),
          snapTop = !isRefined(x, y - 1),
          snapBottom = !isRefined(x, y + 1),
          y00 = points[i00][1],
          y10 = points[i10][1],
          y01 = points[i01][1],
          y11 = points[i11][1],
          cellIdx: number[] = [];
        for (let sy = 0; sy <= sub; sy++) {
          const ty = sy / sub,
            py = originY + (y + ty) * step;
          for (let sx = 0; sx <= sub; sx++) {
            const tx = sx / sub,
              px = originX + (x + tx) * step;
            const ci = (sy + 1) * natStride + (sx + 1);
            const corner =
              sx === 0 && sy === 0
                ? i00
                : sx === sub && sy === 0
                  ? i10
                  : sx === 0 && sy === sub
                    ? i01
                    : sx === sub && sy === sub
                      ? i11
                      : -1;
            if (corner >= 0) {
              cellIdx.push(corner);
              continue;
            }
            const snapped =
              (sx === 0 && snapLeft) ||
              (sx === sub && snapRight) ||
              (sy === 0 && snapTop) ||
              (sy === sub && snapBottom);
            const onEdge = sx === 0 || sy === 0 || sx === sub || sy === sub,
              key = subKey(x * sub + sx, y * sub + sy);
            if (onEdge && !snapped) {
              const known = shared.get(key);
              if (known !== undefined) {
                cellIdx.push(known);
                continue;
              }
              shared.set(key, points.length);
            }
            cellIdx.push(points.length);
            let h: number;
            if (sx === 0 && snapLeft) h = y00 + (y01 - y00) * ty;
            else if (sx === sub && snapRight) h = y10 + (y11 - y10) * ty;
            else if (sy === 0 && snapTop) h = y00 + (y10 - y00) * tx;
            else if (sy === sub && snapBottom) h = y01 + (y11 - y01) * tx;
            else h = groundAtFromNatural([px, py], natBuf[ci]) - 0.01;
            points.push([px, h, py]);
            // Every refined cell, a cliff or its neighbour, is coloured by its fine natural slope (§7.1).
            const finePitch = step / sub;
            colors.push(
              ...groundColor(
                [px, py],
                natBuf[ci],
                Math.hypot(natBuf[ci + 1] - natBuf[ci - 1], natBuf[ci + natStride] - natBuf[ci - natStride]) /
                  (2 * finePitch)
              )
            );
          }
        }
        for (let sy = 0; sy < sub; sy++)
          for (let sx = 0; sx < sub; sx++) {
            const s00 = sy * (sub + 1) + sx;
            pushQuad(cellIdx[s00], cellIdx[s00 + 1], cellIdx[s00 + sub + 1], cellIdx[s00 + sub + 2]);
          }
      }
    terrainMesh = { points, indices, colors };
    const elevations = finishedY;
    let low = Infinity,
      high = -Infinity;
    for (const value of elevations) {
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    const isTerrainDoc = Boolean(doc.context.terrainSummary);
    const contourInterval = isTerrainDoc ? niceTerrainContourInterval(high - low) : Math.max(5, (high - low) / 50);
    if (isTerrainDoc) contourIntervalMeters = contourInterval;
    contours = fieldContours(
      {
        origin: [center[0] - extent / 2, center[1] - extent / 2],
        sampleMeters: extent / count,
        columns: count + 1,
        rows: count + 1,
        elevationsMeters: elevations
      },
      contourInterval
    );
    if (cliffs) {
      cliffHachures = hasRockMass
        ? [...strongholdCliffHachures(doc, terrain.heightAt), ...scarpHachures(scarps, terrain.heightAt)]
        : naturalCliffHachures(
            cliffs,
            count,
            originX,
            originY,
            step,
            naturalY,
            grid,
            terrain.heightAt,
            terrain.waterAt
          );
    }
    const stripCliffs = Boolean(cliffs && (hasRockMass || (cliffHachures?.length ?? 0) > 0));
    if (stripCliffs || isTerrainDoc) {
      const onCliff = (p: Point) => {
        if (!stripCliffs || !cliffs) return false;
        const x = Math.floor((p[0] - originX) / step),
          y = Math.floor((p[1] - originY) / step);
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const cx = x + dx,
              cy = y + dy;
            if (cx >= 0 && cy >= 0 && cx < count && cy < count && cliffs[cy * count + cx]) return true;
          }
        return false;
      };
      const omitPoint = (p: Point) => onCliff(p) || (isTerrainDoc && terrain.waterAt(p) !== null);
      contours = contours.flatMap(line => {
        const runs: ContourLine[] = [];
        let run: Point[] = [];
        for (const p of line.points) {
          if (omitPoint(p)) {
            if (run.length >= 2) runs.push({ elevation: line.elevation, points: run });
            run = [];
          } else run.push(p);
        }
        if (run.length >= 2) runs.push({ elevation: line.elevation, points: run });
        return runs;
      });
    }
  }
  if (terrain.relief) {
    // A harbour's quays, yards and piers lie level at their quay's height over the water (§5.6, P8i-3); its ships
    // float on the water and its cranes and cargo stand on the quays.
    const waterNear = (p: Point) => terrain.waterAt(p) ?? (terrain.quayLevelAt(p) ?? groundAt(p)) - 1;
    for (const surface of surfaces) {
      if (surface.featureKind !== "harbor" || surface.heightAt || surface.pieceRole === "harbor-water") continue;
      const item = surface.harborShip ?? surface.harborCrane ?? surface.harborPile;
      if (surface.harborShip) surface.elevationMeters = waterNear(surface.harborShip.point);
      else if (item) surface.elevationMeters += terrain.quayLevelAt(item.point) ?? groundAt(item.point);
      else if (surface.pieceRole === "cargo-transfer") surface.heightAt = p => waterNear(p) + 1;
      else surface.heightAt = p => terrain.quayLevelAt(p) ?? groundAt(p);
    }
    // A quay's and a yard's stone face down into the water and to the lower ground beside it.
    terrain.quays.forEach((quay, i) => {
      if (!quay.ground) return;
      const ring = quay.polygon.outer;
      prisms.push({
        id: `quay-face:${i}`,
        ring,
        bottom: ring.map(() => quay.level - QUAY_FACE_DEPTH_METERS),
        top: ring.map(() => quay.level - 0.02),
        sideColor: STONE_COLOR
      });
    });
    // A ferry's crossings lie on the water, its jetty and landing stage a little above it (P8i-3).
    for (const surface of surfaces) {
      if (surface.featureKind !== "ferry" || surface.heightAt) continue;
      const lift = surface.pieceRole === "pier" ? 0.4 : surface.pieceRole === "ferry-landing" ? 0.3 : 0;
      surface.heightAt = p => {
        const level = terrain.waterAt(p);
        return level === null ? groundAt(p) : Math.max(level + lift, groundAt(p));
      };
    }
    // Stone revetments where a street runs along a river high over its water (§5.2.5, P8i-3).
    if (roads)
      prisms.push(
        ...planRiverRevetments(
          Object.values(doc.paths)
            .filter(p => p.role === "river")
            .map(p => {
              const samples = samplePath(p);
              return {
                centerline: samples.map(s => s.point),
                halfWidths: sampledWidth(p, samples).map(w => (w.left + w.right) / 2)
              };
            }),
          terrain.waterAt,
          terrain.heightAt,
          p => roads.surfaceAt(p),
          p =>
            terrain.quayLevelAt(p) !== null ||
            terrain.bridgeHeads.some(h => Math.hypot(p[0] - h.point[0], p[1] - h.point[1]) < h.widthMeters)
        )
      );
  }
  // A harbour's water on relief lies at the sea's level, which follows the shore (P8i-2); its own level is drawn
  // below the quays on level ground.
  if (terrain.relief)
    for (const surface of surfaces)
      if (surface.pieceRole === "harbor-water" && !surface.heightAt) {
        const below = surface.elevationMeters;
        surface.heightAt = p => (terrain.waterAt(p) ?? terrain.heightAt(p)) - below;
      }
  // Ground surfaces pushed past `add` (land use, forest, wells, generated precincts) lie on the relief too (P8b).
  if (terrain.relief)
    for (const surface of surfaces)
      if (
        !surface.heightAt &&
        !surface.elevations &&
        surface.kind !== "building" &&
        surface.kind !== "bridge" &&
        // A feature's structures already stand on their own levelled floor.
        !(surface.kind === "feature" && surface.pieceRole === "structure") &&
        // A harbour's water lies level on the sea's (P8i-2); its ships, cranes and cargo stand at their own level.
        surface.pieceRole !== "harbor-water" &&
        !surface.harborShip &&
        !surface.harborCrane &&
        !surface.harborPile
      )
        surface.heightAt = surface.kind === "river" ? p => terrain.waterAt(p) ?? terrain.heightAt(p) : groundAt;
  if (doc.urban && !urban) warnings.push("stale-stages");
  const drawn = new Set(
      surfaces
        .filter(
          s => s.kind === "wall" || s.kind === "bridge" || (s.kind === "building" && s.buildingKind === "landmark")
        )
        .map(s => s.id)
    ),
    // Fabric lines are drawn per record (`<record>~l`), or per line (`<record>~l3`) when the union fails.
    roadOwners = new Set(surfaces.filter(s => s.kind === "road").map(s => s.id.replace(/(~[sl])\d+$/, "$1")));
  const siteWater = new Map((doc.site?.water ?? []).map(w => [w.id, w]));
  // On level ground the water lies a metre under the land, as in the mesh editor, a harbour's too: its quays stand
  // over it and its ships float on it. A harbour's site water has no surface of its own (its plane stands for it).
  const water = terrain.hasRelief
    ? undefined
    : [...surfaces.filter(s => s.kind === "river"), ...(doc.environment?.harbor ? (doc.site?.water ?? []) : [])].map(
        s => {
          const w = siteWater.get(s.id),
            kind: TownWaterKind = !w || w.riverPathId ? "river" : w.id.startsWith("fmg-coast:") ? "ocean" : "lake";
          return { id: s.id, kind, polygons: s.polygons };
        }
      );
  // The harbour's own water plane, at the same level, stays for picking only.
  if (water?.length) for (const surface of surfaces) if (surface.pieceRole === "harbor-water") surface.hidden3d = true;
  // Burgage yards, walls, venelles and yard trees lie on the ground: in the 2D plan they come before every building,
  // or a facility placed before its street block's yards would be drawn under them.
  const ground = surfaces.filter(s => s.featureKind === "burgage");
  if (ground.length) {
    const rest = surfaces.filter(s => s.featureKind !== "burgage"),
      firstBuilding = rest.findIndex(s => s.kind === "building");
    surfaces.splice(0, surfaces.length, ...rest);
    surfaces.splice(firstBuilding < 0 ? surfaces.length : firstBuilding, 0, ...ground);
  }
  const drawnRoads = vectorRoadRibbons(doc, id => roadOwners.has(id));
  // Stone faces only where a road's edge parts from open ground: not against another road, a plinth or a yard
  // terrace, which show their own sides (§5.2.7). Raised footways stand on the streets as prisms of their own.
  const faces = roads ? roads.faces(yardGroundAt, ringCover(prisms.map(p => p.ring))) : [];
  if (roads) prisms.push(...roads.footways, ...roads.squareSteps);
  // External stone landings and wall-parallel stairs for elevated landmark plinths whose models declare doorways (§5.1).
  // Running parallel to the plinth wall keeps the stairs inside the 2 m precinct margin so adjacent lanes stay clear,
  // and emitting each riser as a prism matches the landing's stonework without `buildingSurfaces`' 0.5 m² floor.
  if (roads && pendingStairs.length) {
    const LANDING_DEPTH = 1.5,
      STEP_RISER = 0.16,
      STEP_TREAD = 0.28;
    const groundOrRoad = (p: Point) => Math.min(groundAt(p), roads.roadAt(p) ?? Infinity);
    for (const { placement, floor } of pendingStairs) {
      const modelEntrances = placementEntrances(placement.modelId, placement.appearance?.quality);
      if (!modelEntrances.length) continue;
      const { axisX, axisZ } = planAxes((placement.facingDegrees * Math.PI) / 180);
      modelEntrances.forEach((e, idx) => {
        const edge: Point = [
            placement.position[0] + e.local[0] * axisX[0] + e.local[1] * axisZ[0],
            placement.position[1] + e.local[0] * axisX[1] + e.local[1] * axisZ[1]
          ],
          u: Point = [
            e.outward[0] * axisX[0] + e.outward[1] * axisZ[0],
            e.outward[0] * axisX[1] + e.outward[1] * axisZ[1]
          ],
          t: Point = [-u[1], u[0]],
          nearOut: Point = [edge[0] + u[0] * (LANDING_DEPTH * 0.5), edge[1] + u[1] * (LANDING_DEPTH * 0.5)],
          drop = floor - groundOrRoad(nearOut);
        if (drop <= 0.3) return;
        const landingHalf = Math.max(1.4, e.widthMeters / 2 + 0.2),
          top = floor - 0.02,
          // Pick the tangent direction climbing uphill so the stair meets the ground in the shortest run.
          probeA: Point = [nearOut[0] + t[0] * 3, nearOut[1] + t[1] * 3],
          probeB: Point = [nearOut[0] - t[0] * 3, nearOut[1] - t[1] * 3],
          dir = groundOrRoad(probeA) >= groundOrRoad(probeB) ? 1 : -1,
          tx = t[0] * dir,
          ty = t[1] * dir,
          // Landing box protruding LANDING_DEPTH from the plinth edge in front of the doorway.
          landingRing: Point[] = [
            [edge[0] - tx * landingHalf, edge[1] - ty * landingHalf],
            [edge[0] + tx * landingHalf, edge[1] + ty * landingHalf],
            [edge[0] + tx * landingHalf + u[0] * LANDING_DEPTH, edge[1] + ty * landingHalf + u[1] * LANDING_DEPTH],
            [edge[0] - tx * landingHalf + u[0] * LANDING_DEPTH, edge[1] - ty * landingHalf + u[1] * LANDING_DEPTH]
          ],
          landingLow = Math.min(...landingRing.map(groundOrRoad));
        prisms.push({
          id: `${placement.id}:landing:${idx}`,
          ring: landingRing,
          bottom: landingRing.map(() => landingLow - 0.3),
          top: landingRing.map(() => top),
          sideColor: STONE_COLOR,
          capColor: "#d4cbb8"
        });
        // Walk parallel to the wall from the landing's edge, emitting one stone step prism per riser until grounded.
        const startEdge: Point = [edge[0] + tx * landingHalf, edge[1] + ty * landingHalf];
        for (let k = 0; k < 30; k++) {
          const d0 = k * STEP_TREAD,
            d1 = (k + 1) * STEP_TREAD,
            stepTop = top - (k + 1) * STEP_RISER,
            stepRing: Point[] = [
              [startEdge[0] + tx * d0, startEdge[1] + ty * d0],
              [startEdge[0] + tx * d1, startEdge[1] + ty * d1],
              [startEdge[0] + tx * d1 + u[0] * LANDING_DEPTH, startEdge[1] + ty * d1 + u[1] * LANDING_DEPTH],
              [startEdge[0] + tx * d0 + u[0] * LANDING_DEPTH, startEdge[1] + ty * d0 + u[1] * LANDING_DEPTH]
            ],
            stepGrounds = stepRing.map(groundOrRoad),
            stepLow = Math.min(...stepGrounds),
            stepHigh = Math.max(...stepGrounds);
          if (stepTop <= stepLow + 0.02) break;
          prisms.push({
            id: `${placement.id}:step:${idx}:${k}`,
            ring: stepRing,
            bottom: stepRing.map(() => stepLow - 0.3),
            top: stepRing.map(() => stepTop),
            sideColor: STONE_COLOR,
            capColor: "#d4cbb8"
          });
          if (stepTop <= stepHigh + 0.05) break;
        }
      });
    }
  }
  return {
    water,
    // The castle kit draws the castle's own curtain and gate (C6).
    structures: vectorStructures(doc).filter(s => drawn.has(s.owner) && !(castle && s.owner === castleCurtain)),
    ...(castle ? { castle } : {}),
    ...(stockade ? { stockade } : {}),
    ...(outposts.length ? { castleOutposts: outposts.map(o => o.kit) } : {}),
    wallProfile: vectorWallProfile(doc),
    wallPeriod: doc.context.historicalPeriod,
    ...(doc.urban?.settings.plotFabric === "burgage-village" ? { villageProfile: vectorVillageProfile(doc) } : {}),
    facilities: {
      aerial: {
        windmills: doc.environment?.landmarks?.windmills ?? [],
        gallows: doc.environment?.landmarks?.gallows ?? [],
        gateInns: doc.environment?.inns ?? [],
        guildHalls: doc.environment?.guilds?.halls ?? [],
        guildYards: doc.environment?.guilds?.yards ?? [],
        storageYards: (doc.environment?.commerce?.yards ?? []).map(y => ({ ...y, mainGoods: [], waterborne: false })),
        quayWarehouses: doc.environment?.commerce?.warehouses ?? []
      },
      watermills: doc.environment?.watermills ?? [],
      arid:
        vectorAppearanceContext(doc.context.historicalPeriod, doc.site?.descriptor, doc.context.requestedSettings)
          .arid === true
    },
    monasteries: Object.values(doc.environment?.monasteries ?? {}),
    openSpaces: vectorOpenSpaces(doc),
    seasonDescriptor: doc.site?.descriptor,
    ...(doc.environment?.forest
      ? {
          forest: {
            regions: doc.environment.forest.regions,
            density: doc.environment.forest.density,
            seed: doc.recipe.seed,
            climate: vectorLandscapeClimate(doc)
          }
        }
      : {}),
    piers: [
      ...(doc.environment?.harbor?.piers ?? []).flatMap(p =>
        p.polygon.outer.length === 4 ? [{ id: p.id, deck: p.polygon.outer, depth: p.depthMeters }] : []
      ),
      ...Object.values(doc.environment?.ferries ?? {}).flatMap(vectorFerryPiers)
    ],
    ferryBoats: Object.values(doc.environment?.ferries ?? {}).map(vectorFerryBoat),
    roads: drawnRoads,
    ...(roads
      ? {
          reliefRoads: {
            surfaceAt: roadSurfaceAt,
            edgeFaces: faces.flatMap(f => f.triangles),
            faces,
            stairs: roads.stairs,
            entrances,
            streets: roads
          }
        }
      : {}),
    revision: doc.revision,
    stage,
    center,
    extentMeters: extent,
    surfaces,
    paths,
    nodes: nodes.map(n => ({ id: n.id, position: n.position })),
    warnings,
    contours,
    ...(contourIntervalMeters !== undefined ? { contourIntervalMeters } : {}),
    ...(cliffHachures?.length ? { cliffHachures } : {}),
    groundCutouts: [
      ...Object.values(doc.environment?.defenses ?? {}).flatMap(p => p.ditches.flatMap(d => d.region)),
      ...(doc.environment?.harbor?.navigation.water ?? [])
    ],
    landscapeTrees: [...(doc.environment?.landscape?.trees ?? []), ...yardTrees].map(tree => ({
      ...tree,
      elevationMeters: groundAt(tree.point)
    })),
    // Wells and the plaza basin as the mesh editor's BV waterworks (P2d-1); cisterns (a curbed ring) and ponds stay
    // surfaces.
    wells: (doc.urban?.wells ?? []).flatMap(w =>
      w.kind === "well" || w.kind === "publicBasin"
        ? [{ id: `urban:water:${w.id}`, point: w.center, kind: w.kind, elevationMeters: groundAt(w.center) }]
        : []
    ),
    terrain: terrainMesh,
    ...(prisms.length ? { prisms } : {}),
    ...(terrain.hasRelief
      ? {
          ground: {
            heightAt: groundAt,
            foundationAt: (ring: readonly Point[]) => terrain.foundationAt("", [...ring]),
            waterAt: (point: Point) => terrain.waterAt(point) ?? groundAt(point) - 1
          }
        }
      : {})
  };
}

/**
 * Park trees (P2d-1, drawn with the open spaces since P2d-8): the mesh editor's park planting (`garden_parkland`) adapted to the town's
 * climate, at the canopy's saved centre and radius, the species' height and a turn from its position.
 */
function vectorParkTrees(doc: VectorCityDocument): VectorLandscapeTree[] {
  const parks = doc.urban?.parks ?? [];
  if (!parks.length) return [];
  const climate = { ...vectorLandscapeClimate(doc), seed: doc.recipe.seed };
  return parks.flatMap(park =>
    park.trees.flatMap((t, i): VectorLandscapeTree[] => {
      const species = treeSpeciesForClimate("garden_parkland", climate, t.center);
      if (!species) return [];
      return [
        {
          id: `urban:park:${park.id}:tree:${i}`,
          ownerId: `urban:park:${park.id}`,
          point: t.center,
          radiusMeters: t.radius,
          heightMeters: treeLodProfile(species)?.heightMeters ?? 10,
          angleRadians:
            (((t.center[0] * 12.9898 + t.center[1] * 78.233) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2),
          species
        }
      ];
    })
  );
}

/** The town's appearance profile as the mesh editor reads it for its towers and gates: the houses' automatic one. */
function vectorWallProfile(doc: VectorCityDocument): BuildingAppearanceProfile {
  return vectorTownProfile(doc);
}

/**
 * The cemeteries as the mesh editor's open-space plan (P2d-5): graves and ledgers on its plots, chapels, cottages,
 * ossuaries and boundary walls, and churchyard trees adapted to the town's climate. Only the models: the ground
 * and paths stay the 2D surfaces.
 */
function vectorOpenSpaces(doc: VectorCityDocument): OpenSpacePlan | undefined {
  const cemeteries = doc.environment?.landscape?.cemeteries ?? [],
    // Park trees join the open spaces (P2d-8), as in the mesh editor, for its camera tree LOD and seasons.
    parkTrees = vectorParkTrees(doc).map(t => ({
      model: t.species,
      point: t.point,
      radius: t.radiusMeters,
      angle: t.angleRadians
    }));
  if (!cemeteries.length && !parkTrees.length) return undefined;
  const plan = collectOpenSpacePlan(
      [],
      cemeteries.map(c => ({ ...c, faceId: c.id }) as unknown as CemeteryPlan)
    ),
    climate = { ...vectorLandscapeClimate(doc), seed: doc.recipe.seed },
    trees = new Set<string>(TREE_SPECIES);
  const sites = plan.sites.flatMap(site => {
    if (!trees.has(site.model)) return [site];
    const model = treeSpeciesForClimate(site.model as TreeSpecies, climate, site.point);
    return model ? [{ ...site, model }] : [];
  });
  sites.push(...parkTrees);
  return sites.length ? { sites, surfaces: [] } : undefined;
}
