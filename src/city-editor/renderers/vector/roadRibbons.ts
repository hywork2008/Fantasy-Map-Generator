import { clipPolylineToExterior, clipPolylineToInterior } from "@/city-editor/generators/concealStreets";
import { unpackLine } from "@/city-editor/generators/vector/fabric/pack";
import { castleApproachBridgeCutout } from "@/city-editor/generators/vector/generation/castleApproach";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { bridgeGeometry, isRiverBridge } from "@/city-editor/generators/vector/geometry/network";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { allVectorWater, vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import { townCircuits } from "@/city-editor/generators/vector/townWalls";
import { dryRuns } from "@/city-editor/generators/waterGeometry";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { classifyRoadSurface, type RoadPlace, type RoadRibbon, roadMeans, roadSphere } from "@/utils/roadSurface";

/** District streets narrower than this are lanes, not cart streets. */
const LANE_MAX_WIDTH_METERS = 3;
const WETLAND = new Set(["wetland", "mangrove", "borealPeatland", "floodedForest"]),
  UPLAND = new Set(["montaneForest", "alpineTundra", "cloudForest"]),
  DRY = new Set(["hotDesert", "coldDesert"]);

/**
 * Wearing-course ribbons of a meshless city for the mesh editor's road meshes, with surfaces chosen by the same
 * rules (`classifyRoadSurface`): main roads are highways outside the town wall and arterials inside, district
 * streets and lanes are streets. Parts over water are left to the bridges.
 */
export function vectorRoadRibbons(
  doc: VectorCityDocument,
  /** Owners drawn in the current stage: road path ids, or `<record>~s` / `<record>~l` for fabric lines. */
  include: (id: string) => boolean = () => true
): {
  ribbons: RoadRibbon[];
  water: { polygons: Point[][]; ribbons: [] };
} {
  const descriptor = doc.site?.descriptor,
    period = doc.context.historicalPeriod,
    civilization = descriptor?.civilization,
    tags = new Set(descriptor?.biome?.tags ?? []),
    key = descriptor?.biome?.key,
    economy = descriptor?.economy,
    query = {
      period,
      sphere: roadSphere(
        civilization?.tradition ?? null,
        civilization?.fortification ?? null,
        civilization?.faith ?? null,
        period
      ),
      means: roadMeans({
        population: doc.context.targetPopulation,
        commerceRank: economy && Number.isFinite(economy.commerce.rank) ? economy.commerce.rank : null,
        capital: descriptor?.burg.capital === true,
        marketCenter: economy?.commerce.marketCenter === true
      }),
      wetland: tags.has("wetland") || (key !== undefined && WETLAND.has(key)),
      upland: tags.has("mountain") || tags.has("snow") || (key !== undefined && UPLAND.has(key)),
      dry: tags.has("desert") || (key !== undefined && DRY.has(key)),
      stoneRoads: "unknown" as const
    };
  const water = allVectorWater(doc).map(p => p.outer),
    approachCutout = castleApproachBridgeCutout(doc),
    waters = vectorWaterSurfaces(doc),
    // A dry bridge has its own paving; a river's bridge stands where the ribbon leaves off at the water.
    dryDecks = Object.values(doc.connections.bridges)
      .filter(b => !isRiverBridge(b))
      .map(b => ({ roadPathId: b.roadPathId, deck: bridgeGeometry(doc, b, waters).deck })),
    hidden = new Set(doc.environment?.hidden ?? []),
    owned = new Set(doc.urban?.ownedPaths ?? []),
    wall = townCircuits(doc)
      .filter(c => !c.parentCircuitId)
      .map(c => doc.paths[c.pathId])
      .find(p => p && pathIsClosed(p)),
    wallRing = wall ? samplePath(wall).map(s => s.point) : null,
    // A street block across the map's edge keeps its lanes whole: they are drawn to the edge, as the 2D sheet cuts them.
    half = doc.frame.extentMeters / 2,
    [x, y] = doc.site?.center ?? [0, 0],
    beyondMap = (p: Point) => !!doc.site && Math.max(Math.abs(p[0] - x), Math.abs(p[1] - y)) > half + 1e-3,
    sheet: Point[] = [
      [x - half, y - half],
      [x + half, y - half],
      [x + half, y + half],
      [x - half, y + half]
    ],
    ribbons: RoadRibbon[] = [];
  const emit = (
    line: Point[],
    widthMeters: number,
    place: RoadPlace,
    lane: boolean,
    extraCutouts: readonly Point[][] = []
  ) => {
    if (!(widthMeters > 0) || line.length < 2) return;
    const cuts = extraCutouts.length ? [...water, ...extraCutouts] : water;
    for (const run of (line.some(beyondMap) ? clipPolylineToInterior(line, sheet) : [line]).flatMap(part =>
      dryRuns(part, cuts)
    ))
      if (run.length >= 2)
        ribbons.push({
          centerline: run.map(p => [p[0], p[1]] as const),
          widthMeters,
          gradeClass: lane ? "lane" : "cart",
          surface: classifyRoadSurface({ ...query, place, group: "local" }).id
        });
  };
  for (const path of Object.values(doc.paths)) {
    if (path.role !== "road" || hidden.has(path.id) || !include(path.id)) continue;
    const line = samplePath(path).map(s => s.point),
      width = path.width.leftMeters + path.width.rightMeters,
      extraCutouts = [
        ...(approachCutout && path.id === `${CASTLE_FEATURE_ID}:approach` ? [approachCutout.outer] : []),
        ...dryDecks.filter(d => d.roadPathId === path.id).map(d => d.deck)
      ];
    if (owned.has(path.id)) emit(line, width, "street", true, extraCutouts);
    else if (wallRing) {
      for (const part of clipPolylineToExterior(line, wallRing)) emit(part, width, "highway", false, extraCutouts);
      for (const part of clipPolylineToInterior(line, wallRing)) emit(part, width, "arterial", false, extraCutouts);
    } else emit(line, width, "arterial", false, extraCutouts);
  }
  for (const district of Object.values(doc.fabric?.districts ?? {}).filter(d => include(`${d.id}~s`)))
    for (let i = 0; i < district.streets.widths.length; i++)
      if (!district.detachedLines?.some(l => l.index === i))
        // A district street no wider than a lane is a lane: on a slope it may climb as steps (natural relief §5.2.4).
        emit(
          unpackLine(district.streets, i, district.origin),
          district.streets.widths[i],
          "street",
          district.streets.widths[i] < LANE_MAX_WIDTH_METERS
        );
  for (const cell of Object.values(doc.fabric?.cells ?? {}).filter(c => include(`${c.id}~l`)))
    for (let i = 0; i < cell.lanes.widths.length; i++)
      if (!cell.detachedLines?.some(l => l.index === i))
        emit(unpackLine(cell.lanes, i, cell.origin), cell.lanes.widths[i], "street", true);
  return { ribbons, water: { polygons: water, ribbons: [] } };
}
