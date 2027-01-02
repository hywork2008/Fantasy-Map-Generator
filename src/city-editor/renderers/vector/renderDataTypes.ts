import type { BuildingAppearance, BuildingAppearanceProfile } from "@/buildings/appearance/types";
import type { CastleKitInput } from "@/buildings/fortresses/castleKit";
import type { VillageHouseProfile, VillageHouseSpec } from "@/buildings/medieval/opusVillageHouses";
import type { RoadStairs } from "@/city-editor/generators/roadGrading";
import type { ContourLine } from "@/city-editor/generators/terrainField/contours";
import type { TownWaterKind } from "@/city-editor/generators/townWater";
import type { vectorLandscapeClimate } from "@/city-editor/generators/vector/generation/forest";
import type { OpenSpacePlan } from "@/city-editor/renderers/openSpaceSites";
import type { BuildingMassing } from "@/city-editor/types/contracts/buildingMassing";
import type { HarborCargoPile, HarborCrane } from "@/city-editor/types/contracts/harborFabric";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPath, VectorPlacement } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorHarborShip } from "@/city-editor/types/vector/harbor";
import type { VectorLandscapeTree } from "@/city-editor/types/vector/landscape";
import type { Monastery } from "@/city-editor/types/vector/monastery";
import type { VectorStage } from "@/city-editor/types/vector/urban";
import type { CropFurlong } from "@/city3d/three/cropStrips";
import type { FacilityPlans } from "@/city3d/three/facilityMeshes";
import type { RiverShores } from "@/city3d/three/shoreMap";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import type { BaseGround } from "./baseGround";
import type { vectorFerryBoat } from "./ferry";
import type { OpenFields } from "./groundUseSurfaces";
import type { JapaneseWorkshop } from "./japaneseHouses";
import type { JapaneseModel } from "./japaneseModels";
import type { VectorStreetSurface } from "./reliefStreets";
import type { ReliefPrism } from "./reliefYards";
import type { vectorRoadRibbons } from "./roadRibbons";
import type { RoadsideCross } from "./roadsideCrosses";
import type { ShrinePrecinct } from "./shrinePrecincts";
import type { vectorStructures } from "./structureMassing";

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
    /** A Japanese town's Blender-built models, parallel to `massing`, which stands for the houses none of them fits and
     * for them all until the models have loaded (docs/plan/ce-japanese-town-models.md). */
    japanese?: (JapaneseModel | undefined)[];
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
  /** Those among them that are the town's own: in its gardens and on ground nobody has built on. */
  townTrees?: VectorLandscapeTree[];
  /** Wells and public basins drawn as the mesh editor's BV waterworks in 3D. */
  wells?: { id: string; point: Point; kind: "well" | "publicBasin"; elevationMeters: number }[];
  /** Whether the town's buildings take the Japanese models: its wells do too. */
  japaneseModels?: true;
  /** The Blender-built pieces of the walls of a capital's blocks, or of the hedges round plots, drawn in 3D for their
   * surfaces; `slope`: metres up per metre along the piece. */
  streetWalls?: { model: JapaneseModel; elevationMeters: number; slope?: number }[];
  /** The banks along a Japanese town's moat, drawn in 3D for their surfaces: cross-sections of x, y and elevation. */
  earthBanks?: { id: string; sections: [number, number, number][][] }[];
  /** The ground under all else, for 3D; the 2D map draws its own (`baseGroundLayer`). */
  baseGround?: BaseGround;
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
  /** The town's historical period, which picks the stone curtain towers' model and the height of the crops. */
  wallPeriod?: HistoricalPeriod;
  /** A roadside village's region for its Opus village models: its houses, and the 3D shape of its workshops' street
   * houses (docs/plan/ce-meshless-roadside-burgage-village.md V7). */
  villageProfile?: VillageHouseProfile;
  /** Workshops drawn as plain single-storey houses in place of the European street houses, by placement. */
  japaneseWorkshops?: ReadonlyMap<string, JapaneseWorkshop>;
  /** The shrines among them, with their groves. */
  shrines?: readonly ShrinePrecinct[];
  /** The crosses and shrines by the roads of a Christian town (`roadsideCrosses.ts`). */
  roadsideCrosses?: (Omit<RoadsideCross, "ring"> & { elevationMeters: number })[];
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
  /** Show castles (`showCastles.ts`), each one Blender-built part; until it has loaded its outline stands for it. */
  showCastles?: { id: string; part: string; position: Point; facingDegrees: number; baseMeters: number }[];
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
  /** The open field in winter corn, drawn as standing wheat in 3D (docs/plan/ce-meshless-crop-fields.md). Its strips'
   * surfaces stay as the 2D plan, the pick targets and what is shown until the wheat is loaded. */
  wheat?: CropFurlong[];
  /** The spring crops, the fallow and the headlands, drawn in 3D over their flat surfaces in the same way. */
  openFields?: OpenFields;
  /** The paddies of a Japanese town, drawn in 3D in the month's state (docs/plan/ce-japanese-seasonal-fields.md). */
  paddies?: CropFurlong[];
  /** The meadow and the open ground before the walls, drawn as grass and worn earth in 3D over their flat surfaces in the same way. */
  grassland?: { meadow: VectorPolygon[]; trodden: VectorPolygon[] };
  /** Harbour piers as the mesh editor's timber piers in 3D (P2d-3). */
  piers?: { id: string; deck: Point[]; depth: number }[];
  /** Ferry boats moored at their town jetties (P9g-3), for 3D on a flat site. */
  ferryBoats?: ReturnType<typeof vectorFerryBoat>[];
  /** Roads of this stage as the mesh editor's wearing-course ribbons, for 3D. */
  roads?: ReturnType<typeof vectorRoadRibbons>;
  /** Flat sites only: the drawn water by the mesh editor's water kind, for its water and bank meshes in 3D.
   * The `river` surfaces stay as pick targets. Relief and harbours keep their own surfaces. */
  water?: { id: string; kind: TownWaterKind; polygons: VectorPolygon[] }[];
  /** The rivers' shores and held banks in 3D (docs/plan/ce-meshless-river-shores.md). */
  shores?: RiverShores;
}
