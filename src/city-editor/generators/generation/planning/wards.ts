import { terrainHeight } from "@/city-editor/generators/castlePlacement";
import type { CoastResult } from "@/city-editor/generators/classifySea";
import { commerceSeat } from "@/city-editor/generators/commerceCulture";
import { exteriorDirection } from "@/city-editor/generators/generation/routing/frameRoadConnection";
import type { RoutedRiver } from "@/city-editor/generators/riverPath";
import { synthSite } from "@/city-editor/generators/site/synthSite";
import { assignWards } from "@/city-editor/generators/wards";
import type { CityDocument, Point } from "@/city-editor/types/document";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type {
  Cell,
  CityGeography,
  CityParams,
  CityProgram,
  Gate,
  Precinct,
  WallSegmentKind
} from "@/city-editor/types/geometry";
import { outerFrameRoads } from "./roadGeometry";
import { fmgCellElevations } from "./waterTerrain";

const NOMINAL_PRESET = "largeTown" as const;

export interface PlanWardsInput {
  settings: Pick<
    GenerationSettings,
    "historicalPeriod" | "descriptor" | "config" | "burialProfile" | "approachCommerce"
  >;
  sourceDocument: CityDocument | undefined;
  seed: string;
  half: number;
  params: CityParams;
  currentCells: Cell[];
  currentUrban: Set<number>;
  currentOutskirts: Set<number>;
  residentialOutskirts: Set<number>;
  sea: Set<number>;
  coastalWater: Set<number>;
  genBorders: { points: Point[]; segments: WallSegmentKind[]; urbanCellIds: number[] }[];
  routedGates: Gate[];
  precincts: Precinct[];
  streetGeo: CityGeography;
  program: CityProgram;
  coast: CoastResult | null;
  classified: {
    kind: "ocean" | "lake" | "river";
    coast: CoastResult | null;
    regionalShore: import("@/city-editor/types/geometry").Point[] | undefined;
    extraShores:
      | { line: import("@/city-editor/types/geometry").Point[]; wet: import("@/city-editor/types/geometry").Point }[]
      | undefined;
  }[];
  waterPolygon: Point[] | null;
  streetResult: import("@/city-editor/generators/streets").StreetResult;
  roads: import("@/city-editor/types/geometry").Point[][];
  rivers: RoutedRiver[];
  geo: CityGeography;
  currentFaceIdOf: string[];
}

/** Requires roads and remapped cells from defense planning. Returns assignments in decision order and elevations without mutating the source document. */
export function planWards(input: PlanWardsInput) {
  const {
    settings,
    sourceDocument,
    seed,
    half,
    params,
    currentCells,
    currentUrban,
    currentOutskirts,
    residentialOutskirts,
    sea,
    coastalWater,
    genBorders,
    routedGates,
    precincts,
    streetGeo,
    program,
    coast,
    classified,
    waterPolygon,
    streetResult,
    roads,
    rivers,
    geo,
    currentFaceIdOf
  } = input;
  // S6 — wards.
  const historicalPeriod =
    settings.historicalPeriod ?? settings.descriptor?.historicalPeriod ?? sourceDocument?.historicalPeriod;

  const cemeteryTerrain = (
    settings.descriptor ??
    synthSite(NOMINAL_PRESET, settings.config, seed, {
      extentMeters: half * 2,
      cityRadiusMeters: params.cityRadiusMeters
    })
  ).terrain;
  const fmgElevations = fmgCellElevations(currentCells, settings.descriptor);
  const warded = assignWards({
    cells: currentCells,
    urban: currentUrban,
    outskirts: currentOutskirts,
    residentialOutskirts,
    sea,
    coastalWater,
    borders: genBorders,
    gates: routedGates,
    precincts,
    geo: streetGeo,
    params,
    program,
    shoreline: coast?.shoreline ?? null,
    oceanShorelines: classified.flatMap(item => (item.kind === "ocean" && item.coast ? [item.coast.shoreline] : [])),
    waterPolygon,
    streets: [...streetResult.streets, ...roads],
    exteriorRoads: (outerFrameRoads(settings.descriptor) ?? []).flatMap(leg => {
      const drawn = leg.pieces.flatMap(piece => (piece.points.length >= 2 ? [piece.points] : []));
      // The town side of a bridge is entered straight along its axis (see
      // straightenFrameRoadJunctions): keep that corridor clear as well.
      const start = leg.pieces[0]?.points[0];
      const out = exteriorDirection(leg, settings.descriptor);
      if (!start || !out) return drawn;
      const reach = Math.hypot(start[0], start[1]) * 0.75;
      const abutment = params.cellSizeMeters * 1.5;
      return [
        ...drawn,
        [
          [start[0] + out[0] * abutment, start[1] + out[1] * abutment] as Point,
          [start[0] - out[0] * reach, start[1] - out[1] * reach] as Point
        ]
      ];
    }),
    rivers: rivers.map(band => band.edgePoints),
    riverBanks:
      settings.descriptor?.fixedCrossings?.rivers.flatMap(river =>
        river.rings.map(ring => [...ring.map(p => [p[0], p[1]] as Point), [ring[0][0], ring[0][1]] as Point])
      ) ?? geo.channels?.map(channel => [...channel.polygon, channel.polygon[0]]),
    historicalPeriod,
    burialProfile: settings.burialProfile ?? settings.descriptor?.burialProfile ?? sourceDocument?.burialProfile,
    elevations: new Map(
      currentCells.map(cell => [
        cell.id,
        terrainHeight(cemeteryTerrain, cell.centroid) ??
          sourceDocument?.mesh.faces[currentFaceIdOf[cell.id]]?.properties.elevation ??
          0
      ])
    ),
    economy: settings.descriptor?.economy,
    ...(settings.approachCommerce === "on"
      ? {
          commerce: {
            roads: settings.descriptor?.roads ?? [],
            importedRoads: streetGeo.importedRoads,
            port: program.port,
            extentMeters: params.extentMeters,
            bothEnds:
              commerceSeat({
                civilization: settings.descriptor?.civilization ?? sourceDocument?.civilization,
                facilities: settings.descriptor?.economy?.facilities ?? sourceDocument?.siteEconomy?.facilities
              }) === "japanese"
          }
        }
      : {})
  });
  return { fmgElevations, warded };
}

/** Output references belong to one pipeline invocation; no cache retains them. */
export type PlanWardsResult = ReturnType<typeof planWards>;
