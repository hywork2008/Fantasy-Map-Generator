import type { ForestKeepOut, ForestPlan } from "@/city-editor/types/contracts/forest";
import type { CityDocument, Point } from "@/city-editor/types/document";
import { aerialLandmarkFootprints } from "./aerialFootprints";
import { polygonReserved } from "./bastionedTown/reserve";
import type { DistrictFabric } from "./blockInfill.types";
import { curtainSegments, glacisOutworks, standardGlacisMeters } from "./defenseClearance";
import { FixedRoadReservation } from "./fixedRoadReservation";
import { type ForestPart, forestRegions } from "./forestGeometry";
import { forestLandCover } from "./forestLandCover";
import { polygonArea } from "./geom";
import { landmarkReservationHits } from "./landmarks";
import { landscapeTreeBiome } from "./landscapeVegetation";
import { convexInfillParts } from "./lotGeometry";
import { facePoints } from "./mesh";
import { MoatReservation } from "./moats";
import { bounds, corridor, intersectConvex, PlotIndex, subtractConvex } from "./parcelGeometry";
import { approachBands } from "./suburbanLanduse";
import { classifyTownWater } from "./townWater";

/** Uses already-built housing/reservations; never calls buildBlockFabric or creates trees. */
export function buildForestPlan(
  document: CityDocument,
  fabric: DistrictFabric,
  keepOut?: ForestKeepOut,
  options: { ignoreTreeClimate?: boolean } = {}
): ForestPlan {
  keepOut ??= forestKeepOut(document, fabric);
  const selected = forestLandCover(document, options);
  const fixedFarms = fabric.farms.filter(farm =>
    (farm.sourceFaceIds ?? [farm.faceId]).some(id => document.mesh.faces[id]?.properties.locked)
  );
  const plan: ForestPlan = {
    regions: [],
    forestFaceIds: [...selected],
    areaM2: 0,
    protectedFarmCount: fixedFarms.length,
    protectedFarmAreaM2: fixedFarms.reduce((sum, farm) => sum + Math.abs(polygonArea(farm.polygon)), 0)
  };
  if (!selected.size) return plan;
  const index = new PlotIndex<Point[]>();
  const reserve = (polygon: Point[]) => {
    for (const part of convexInfillParts(polygon)) index.add(part, bounds(part));
  };
  const line = (points: Point[], width: number) => {
    for (let i = 1; i < points.length; i++) reserve(corridor(points[i - 1], points[i], width, width / 2));
  };
  for (const polygon of keepOut?.polygons ?? []) reserve(polygon);
  for (const { center, radius } of keepOut?.discs ?? []) {
    if (!Number.isFinite(radius) || radius <= 0) continue;
    const r = radius / Math.cos(Math.PI / 16);
    reserve(
      Array.from(
        { length: 16 },
        (_, i): Point => [center[0] + Math.cos((i * Math.PI) / 8) * r, center[1] + Math.sin((i * Math.PI) / 8) * r]
      )
    );
  }
  for (const part of classifyTownWater(document).parts) reserve(part.polygon);
  for (const polygon of document.regionalSurface?.unknown ?? []) reserve(polygon);
  for (const area of document.waterAreas ?? []) reserve(area.polygon);
  for (const farm of fixedFarms) reserve(farm.polygon);
  for (const building of fabric.buildings) reserve(building.polygon);
  for (const space of fabric.openSpaces ?? []) reserve(space.polygon);
  for (const park of fabric.parks ?? []) for (const polygon of park.lawnPolygons) reserve(polygon);
  for (const cemetery of document.cemeteries ?? []) reserve(cemetery.boundary);
  for (const mill of fabric.watermills?.mills ?? []) reserve(mill.millhousePolygon);
  for (const polygon of fabric.aerialLandmarks ? aerialLandmarkFootprints(fabric.aerialLandmarks) : [])
    reserve(polygon);
  for (const space of fabric.harbor?.spaces ?? []) reserve(space.polygon);
  for (const pier of fabric.harbor?.piers ?? []) reserve(pier.polygon);
  for (const part of new MoatReservation(document).parts) reserve(part.polygon);
  const fixedRoads = new FixedRoadReservation(document);
  for (const polygon of fixedRoads.polygons) reserve(polygon);
  for (const group of document.featureGroups)
    if (group.kind === "road")
      for (const ref of group.segments) {
        const edge = document.mesh.edges[ref.edgeId];
        if (edge)
          line(
            [document.mesh.vertices[edge.a].point, document.mesh.vertices[edge.b].point],
            group.style.widthMeters + 4
          );
      }
  for (const road of document.frameRoads ?? []) for (const piece of road.pieces) line(piece.points, 10);
  for (const crossing of document.riverConnections ?? []) {
    line(crossing.townRoad, 10);
    line(crossing.farRoad, 10);
  }
  for (const lane of fabric.lanes)
    if (!lane.kind || document.mesh.faces[lane.faceId]?.properties.locked) line(lane.points, lane.widthMeters + 4);
  const bands = approachBands(document);
  const baseClearance = standardGlacisMeters(
    document.historicalPeriod,
    document.generationSeed ?? document.fabric?.seed
  );
  const normalClearances = bands.filter(band => band.profile !== "frontier").map(band => band.clearance);
  const clearance = normalClearances.length
    ? Math.min(...normalClearances)
    : bands.length
      ? Math.min(...bands.map(band => band.clearance))
      : baseClearance;
  for (const wall of curtainSegments(document)) line(wall, clearance * 2);
  // Keep extra clearance in front of gates whose approach demands a wider field of fire (e.g. frontier roads)
  // without widening the strip around the rest of the curtain.
  for (const band of bands) {
    if (band.clearance <= clearance + 0.5 || band.points.length < 2) continue;
    const front: Point[] = [band.points[0]];
    let remaining = band.clearance;
    for (let i = 1; i < band.points.length && remaining > 0; i++) {
      const a = band.points[i - 1];
      const b = band.points[i];
      const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (seg <= 1e-6) continue;
      if (seg >= remaining) {
        const t = remaining / seg;
        front.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        break;
      }
      front.push(b);
      remaining -= seg;
    }
    if (front.length >= 2) line(front, band.clearance * 2);
  }
  for (const outwork of glacisOutworks(document, fabric.aerialLandmarks?.barbicans ?? [], bands))
    for (const points of outwork.lines) line(points, outwork.clearance * 2);
  const parts: ForestPart[] = [];
  const half = document.frame.extentMeters / 2;
  const frame: Point[] = [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half]
  ];
  for (const faceId of selected)
    for (const source of convexInfillParts(facePoints(document.mesh, document.mesh.faces[faceId]))) {
      let pieces = [intersectConvex(source, frame)].filter(p => p.length >= 3);
      for (const cut of index.query(bounds(source))) {
        pieces = pieces.flatMap(piece => subtractConvex(piece, cut, 0.001));
        if (!pieces.length) break;
      }
      for (const polygon of pieces) {
        // Keep complex landmark and bastion reservations conservative until their exact clips are available.
        if (landmarkReservationHits(document, polygon) || polygonReserved(document.bastionedTown, polygon)) continue;
        parts.push({ faceId, polygon });
      }
    }
  plan.regions = forestRegions(parts);
  plan.areaM2 = plan.regions.reduce((sum, region) => sum + region.areaM2, 0);
  return plan;
}

const plans = new WeakMap<CityDocument, { key: string; plan: ForestPlan }>();

/** The latest derived geometry per document; density, view quality and camera never invalidate it. */
export function cachedForestPlan(document: CityDocument, fabric: DistrictFabric, keepOut?: ForestKeepOut): ForestPlan {
  keepOut ??= forestKeepOut(document, fabric);
  const key = JSON.stringify([
    document.forestSettings?.mode,
    landscapeTreeBiome(document),
    document.mesh,
    document.frame,
    document.featureGroups,
    document.elements,
    document.waterAreas,
    document.regionalSurface,
    document.regionalWaterAreas,
    document.coastalOceanFaceIds,
    document.importedFixedCrossings,
    document.fixedCrossingApproaches,
    document.riverConnections,
    document.frameRoads,
    document.defenseCircuits,
    document.castles,
    document.bastionedTown,
    document.cemeteries,
    document.landmarks,
    document.historicalPeriod,
    fabric.buildings.map(lot => lot.polygon),
    fabric.farms,
    fabric.lanes,
    fabric.parks,
    fabric.watermills,
    fabric.openSpaces,
    fabric.harbor,
    fabric.aerialLandmarks,
    keepOut
  ]);
  const entry = plans.get(document);
  if (entry?.key === key) return entry.plan;
  const plan = buildForestPlan(document, fabric, keepOut);
  plans.set(document, { key, plan });
  return plan;
}

/** Drawn clearances shared by both views; no SVG or WebGL construction is needed. */
export function forestKeepOut(document: CityDocument, fabric: DistrictFabric): ForestKeepOut {
  const polygons: Point[][] = [],
    discs: ForestKeepOut["discs"] = [];
  const ocean = new Set(document.coastalOceanFaceIds ?? []);
  for (const edge of Object.values(document.mesh.edges)) {
    const left = document.mesh.faces[edge.leftFace ?? ""],
      right = document.mesh.faces[edge.rightFace ?? ""];
    const land =
      left?.properties.water === "land" && right?.properties.water === "sea" && ocean.has(right.id)
        ? left
        : right?.properties.water === "land" && left?.properties.water === "sea" && ocean.has(left.id)
          ? right
          : undefined;
    if (!land || land.properties.ward === "harbor" || land.properties.ward === "castle") continue;
    if (
      land.properties.settlement === "core" &&
      !["park", "farm", "cemetery", "empty"].includes(land.properties.ward ?? "")
    )
      continue;
    polygons.push(corridor(document.mesh.vertices[edge.a].point, document.mesh.vertices[edge.b].point, 34, 8));
  }
  for (const cemetery of document.cemeteries ?? []) polygons.push(cemetery.boundary);
  for (const mill of fabric.watermills?.mills ?? []) polygons.push(mill.millhousePolygon);
  const aerial = fabric.aerialLandmarks;
  if (aerial) {
    for (const mill of aerial.windmills)
      discs.push({ center: mill.center, radius: Math.max(mill.baseRadius, mill.sailLength) });
    for (const point of aerial.domesticWater) polygons.push(point.footprint);
    for (const monastery of aerial.monasteries) polygons.push(monastery.precinct);
    for (const tannery of aerial.tanneries) polygons.push(tannery.yard, tannery.washStrip);
    for (const gallows of aerial.gallows) discs.push({ center: gallows.center, radius: gallows.moundRadius });
    for (const hall of aerial.guildHalls) polygons.push(hall.footprint);
    for (const yard of [...aerial.guildYards, ...aerial.storageYards]) polygons.push(yard.polygon);
    for (const warehouse of aerial.quayWarehouses ?? []) {
      polygons.push(warehouse.footprint);
      if (warehouse.cut) polygons.push(warehouse.cut);
    }
    for (const inn of aerial.gateInns) polygons.push(inn.footprint, inn.court);
  }
  return { polygons, discs };
}
