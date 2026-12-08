import type { CityDocument } from "@/city-editor/types/document";
import type { Id, Point } from "@/city-editor/types/primitives";
import { measureProcessing, type ProcessingProfiler } from "@/utils/processingProfiler";
import { aerialLandmarkFootprints } from "./aerialFootprints";
import { buildAerialLandmarkPlan, prevailingWindKey } from "./aerialLandmarks";
import { polygonReserved } from "./bastionedTown/reserve";
import type { DistrictFabric } from "./blockInfill.types";
import { assignBuildingAppearances, buildingAppearanceKey } from "./buildingAppearance";
import { assignResidentialHeightDistribution, hasBuildingHeightVariation } from "./buildingHeightPolicy";
import type { BuildingLot } from "./buildingLots.types";
import { assignBuildingMassing } from "./buildingMassing";
import { CastleDefenseClearance } from "./castleDefenseClearance";
import { absorbCellars } from "./cellarAbsorption";
import { buildCirculadeTownFabric } from "./circuladeFabric";
import { laneHitsCivicLandmark } from "./civicClearance";
import {
  COASTAL_BUILDING_SETBACK_METERS,
  clipRowsToConvex,
  coastalBandOverlap,
  cultivableParts,
  oceanShoreSegments
} from "./coastalSuitability";
import { districtDocument, resolveDistricts, upgradeFabricPlan } from "./fabricDistricts";
import { packFacilityResidualLots } from "./facilityResidualLots";
import { FixedRoadReservation } from "./fixedRoadReservation";
import { enforceForestLandCover } from "./forestLandCover";
import { hasForestState } from "./forestSettings";
import { circuitRing, polygonOverlaps } from "./fortifications";
import { relieveGatePlazaBuildings } from "./gatePlazaBuildings";
import {
  convexHull,
  nearestOnPolyline,
  pointInPolygon,
  polygonArea,
  polygonCentroid,
  segmentInteriorInPolygon
} from "./geom";
import { economyOnDocument, siteEconomyKey } from "./guildFacilities";
import { type HarborPlan, harborLaneRuns, harborThroughStreets, planHarbor } from "./harborFabric";
import { rebuildLandmarkHousing } from "./landmarkIntegration";
import { landmarkReservationHits } from "./landmarks";
import { buildLocalFabric, FabricCache } from "./localInfill";
import type { CityFabric, FarmPlot } from "./localInfill.types";
import { convexInfillParts, insetConvexKernel } from "./lotGeometry";
import { buildMedievalFabric, medievalStreetDocument, planMedievalHarbor } from "./medievalFabric";
import { edgeBetween, facePoints } from "./mesh";
import { MoatReservation } from "./moats";
import { openFieldPlots } from "./openField";
import { buildParkLawns } from "./parkFabric";
import { buildPolygonalCirculadeFabric } from "./polygonalCirculadeFabric";
import {
  bramCoreRadiusForCity,
  bramPeripheryBufferMeters,
  planPolygonalCirculadeLayout
} from "./polygonalCirculadeLayout";
import { populationFabricSource, populationHousingFabric } from "./populationHousing";
import { roadTrafficKey } from "./roadTraffic";
import { ruralFieldOverlay } from "./ruralFieldOverlay";
import { applyRuralFields } from "./ruralFields";
import { approachBands, enforceDefenseClearance, shapeSuburbanFabric } from "./suburbanLanduse";
import { cityTerrain } from "./terrainElevation";
import { lotFitsField } from "./terrainField/lots";
import { dryBuildingPolygon } from "./terrainField/pads";
import { overlapsRamp } from "./terrainModel";
import { shapeUrbanGrowthFabric } from "./urbanGrowth";
import { documentWaterTest, dryRuns, lineHitsDocumentWater, waterPolygons } from "./waterGeometry";
import { buildWatermillPlan } from "./watermillFabric";

let defaultCache: FabricCache | null = null;
function getDefaultCache(): FabricCache {
  if (!defaultCache) {
    defaultCache = new FabricCache();
  }
  return defaultCache;
}

function pointsBox(points: Point[]): [number, number, number, number] {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}

/** Road half-width plus a verge between a field and a road outside the mesh. */
const FARM_ROAD_CLEARANCE_METERS = 4;

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  const projX = a[0] + t * dx;
  const projY = a[1] + t * dy;
  return Math.hypot(p[0] - projX, p[1] - projY);
}

function finishFabric(document: CityDocument, fabric: DistrictFabric): DistrictFabric {
  fabric = shapeSuburbanFabric(document, fabric);
  const shore = oceanShoreSegments(document);
  if (shore.length) {
    fabric = {
      ...fabric,
      farms: fabric.farms.flatMap(farm =>
        document.mesh.faces[farm.faceId]?.properties.locked
          ? [farm]
          : convexInfillParts(farm.polygon).flatMap(part =>
              cultivableParts(part, shore).flatMap(polygon => {
                const rows = clipRowsToConvex(farm.rows, polygon);
                return rows.length >= 2 ? [{ ...farm, polygon, rows }] : [];
              })
            )
      )
    };
  }
  // Roads continued outside the block mesh (bridge approaches, frame legs) are
  // not mesh edges, so the farm layout cannot see them: a field must not cover
  // the road into a bridge (Ventiarisio).
  const outsideRoads = [
    ...(document.frameRoads ?? []).flatMap(r => r.pieces.map(piece => piece.points)),
    ...(document.riverConnections ?? []).flatMap(c => [c.townRoad, c.farRoad])
  ].filter(points => points.length >= 2);
  if (outsideRoads.length) {
    const blocks = (polygon: Point[]) =>
      outsideRoads.some(road =>
        road.slice(1).some((b, i) => {
          const a = road[i];
          return (
            pointInPolygon(a, polygon) ||
            pointInPolygon(b, polygon) ||
            segmentInteriorInPolygon(a, b, polygon) ||
            polygon.some(p => distToSegment(p, a, b) < FARM_ROAD_CLEARANCE_METERS)
          );
        })
      );
    fabric = {
      ...fabric,
      farms: fabric.farms.filter(farm => document.mesh.faces[farm.faceId]?.properties.locked || !blocks(farm.polygon))
    };
  }
  const reserved = (document.defenseCircuits ?? [])
    .filter(c => c.scope === "castle")
    .map(c => circuitRing(document, c));
  return {
    ...fabric,
    buildings: relieveGatePlazaBuildings(
      document,
      fabric.buildings.filter(
        b => !reserved.some(r => polygonOverlaps(b.polygon, r)) && !polygonReserved(document.bastionedTown, b.polygon)
      )
    ),
    lanes: fabric.lanes.filter(
      l =>
        !reserved.some(
          r =>
            l.points.some(p => pointInPolygon(p, r)) ||
            l.points.slice(1).some((p, i) => segmentInteriorInPolygon(l.points[i], p, r))
        )
    )
  };
}

interface FabricEntry {
  fingerprint: string;
  fabric: DistrictFabric;
  overlay?: ReturnType<typeof ruralFieldOverlay>;
  combined?: DistrictFabric;
}
let fabricByDocument = new WeakMap<CityDocument, FabricEntry>();

function overlayFabric(entry: FabricEntry, document: CityDocument): DistrictFabric {
  const overlay = ruralFieldOverlay(document, entry.fingerprint);
  if (!overlay) return entry.fabric;
  if (entry.overlay !== overlay) {
    entry.overlay = overlay;
    entry.combined = enforceForestLandCover(document, { ...entry.fabric, ...overlay });
  }
  return entry.combined!;
}

/** Release every derived fabric. Results are re-derived on demand; nothing stored in a document changes. */
export function clearBlockFabricCache(document?: CityDocument): void {
  if (document) {
    fabricByDocument.delete(document);
    return;
  }
  fabricByDocument = new WeakMap();
  defaultCache?.clear();
}

export function documentFabricFingerprint(doc: CityDocument): string {
  const faces = Object.values(doc.mesh.faces);
  const facePart = faces
    .map(
      f =>
        `${f.id}:${f.properties.settlement}:${f.properties.ward ?? ""}:${f.properties.water}:${f.properties.locked ?? ""}:${JSON.stringify(f.properties.buildingHeightLimit ?? null)}`
    )
    .join(",");
  const groupPart = doc.featureGroups
    .map(
      g =>
        `${g.id}:${g.kind}:${g.kind === "river" ? g.vertices.length : 0}:${g.kind === "river" ? 0 : g.segments.length}:${g.style.widthMeters}`
    )
    .join(";");
  const circuitsPart = (doc.defenseCircuits ?? [])
    .map(
      c =>
        `${c.scope}:${c.state ?? "standing"}:${c.moat?.enabled}:${c.moat?.widthMeters}:${c.areaFaceIds.join(",")}:${c.wallGroupIds.join(",")}`
    )
    .join(";");
  const landmarksPart = (doc.landmarks ?? []).map(l => `${l.id}:${l.assetId}:${l.locked}`).join(";");
  const rampsPart = JSON.stringify(doc.terrain?.ramps ?? []);
  return [
    ...(hasForestState(doc)
      ? [JSON.stringify([doc.forestSettings, faces.map(face => [face.id, face.properties.landCoverOverride])])]
      : []),
    JSON.stringify(doc.populationPlan ?? null),
    doc.generationSeed ?? "",
    doc.fabric?.seed ?? "",
    doc.fabric?.version ?? "",
    doc.buildingPattern ?? "",
    JSON.stringify(doc.buildingHeightPolicy ?? null),
    JSON.stringify(doc.buildingHeightLimit ?? null),
    JSON.stringify(doc.urbanGrowth ?? null),
    doc.historicalPeriod ?? "",
    buildingAppearanceKey(doc),
    JSON.stringify([doc.biome, doc.civilization, doc.urbanMorphology?.period]),
    doc.layout ?? "",
    doc.gridKind ?? "",
    faces.length,
    Object.keys(doc.mesh.edges).length,
    Object.keys(doc.mesh.vertices).length,
    doc.waterAccess?.port.river ?? "",
    doc.waterAccess?.port.sea ?? "",
    doc.cemeteries?.length ?? 0,
    JSON.stringify(doc.castles ?? []),
    doc.waterAreas?.length ?? 0,
    JSON.stringify(doc.regionalWaterAreas ?? []),
    doc.fixedCrossingApproaches?.length ?? 0,
    siteEconomyKey(economyOnDocument(doc)),
    doc.farmlandAreaHectares ?? "",
    doc.ruralFieldVersion ?? "",
    doc.ruralFieldVersion === 2 ? "whole-frame-coverage-v2" : "",
    doc.ruralFieldVersion !== undefined
      ? JSON.stringify([
          Object.values(doc.mesh.vertices).map(v => [v.id, v.point, v.locked]),
          Object.values(doc.mesh.edges).map(e => [e.id, e.locked]),
          doc.elements,
          doc.frame,
          doc.landmarks,
          doc.waterAreas,
          doc.regionalWaterAreas,
          doc.regionalSurface,
          doc.frameRoads,
          doc.riverConnections,
          doc.defenseCircuits,
          doc.castles,
          doc.cemeteries,
          doc.importedFixedCrossings,
          doc.fixedCrossingApproaches,
          doc.ruralFieldSettings,
          doc.biome,
          doc.civilization,
          Object.values(doc.mesh.faces).map(face => [
            face.id,
            face.boundary,
            face.properties.elevation,
            face.properties.farming
          ])
        ])
      : "",
    JSON.stringify(doc.facilityCounts ?? {}),
    roadTrafficKey(doc),
    prevailingWindKey(doc),
    facePart,
    groupPart,
    circuitsPart,
    landmarksPart,
    rampsPart
  ].join("|");
}

/** Called on every `buildBlockFabric` call; `cached` is true when the per-document cache answered. Benchmarks only. */
let fabricBuildRecorder: ((cached: boolean) => void) | null = null;
export function setFabricBuildRecorder(recorder: ((cached: boolean) => void) | null) {
  fabricBuildRecorder = recorder;
}

const harborPlans = new WeakMap<FabricCache, { document: CityDocument; plans: Map<string, HarborPlan> }>();

/**
 * Generation passes its own cache through repeated builds of one document (the first fabric
 * and each housing count), which change district occupancy and storeys but not the harbour's
 * inputs: the streets, barriers, mesh and each district's harbour preset.
 */
function memoHarbor(
  cache: FabricCache,
  document: CityDocument,
  streets: Array<{ a: Point; b: Point; widthMeters: number }>,
  barriers: Point[][]
): HarborPlan {
  let entry = harborPlans.get(cache);
  if (!entry || entry.document !== document) {
    entry = { document, plans: new Map() };
    harborPlans.set(cache, entry);
  }
  const key = [
    documentFabricFingerprint(document),
    (document.fabric?.districts ?? []).map(d => `${d.faceIds.join(",")}=${d.parameters.harborPreset ?? ""}`).join(";"),
    streets.map(s => `${s.a[0]},${s.a[1]},${s.b[0]},${s.b[1]},${s.widthMeters}`).join(";"),
    barriers.map(b => b.map(p => `${p[0]},${p[1]}`).join(" ")).join(";")
  ].join("|");
  let plan = entry.plans.get(key);
  if (!plan) {
    plan = planHarbor(document, streets, barriers, undefined, harborThroughStreets(document));
    entry.plans.set(key, plan);
  }
  return plan;
}

/** Cell IDs remain editing ownership; the building polygon may span several cells in its district. */
export function buildBlockFabric(
  document: CityDocument,
  cache = getDefaultCache(),
  profiler?: ProcessingProfiler
): DistrictFabric {
  if (document.freeform) return { buildings: [], lanes: [], entrances: new Map(), farms: [] };
  const isDefaultCache = cache === getDefaultCache();
  if (!profiler && isDefaultCache) {
    const cached = fabricByDocument.get(document);
    if (cached) {
      const fp = documentFabricFingerprint(document);
      if (cached.fingerprint === fp) {
        fabricBuildRecorder?.(true);
        return overlayFabric(cached, document);
      }
    }
  }
  fabricBuildRecorder?.(false);
  // Generate the established street/parcel network from the same stable seed,
  // then fit affected buildings to the landmark reservation in one final pass.
  const source = document.landmarks?.length ? { ...document, landmarks: [] } : document;
  let fabricResult: DistrictFabric;
  if (document.populationPlan) {
    fabricResult = populationHousingFabric(
      document,
      buildBlockFabric(populationFabricSource(document), cache, profiler)
    );
  } else if ((document.buildingPattern ?? (document.fabric?.version === 5 ? "medieval" : "legacy")) === "medieval") {
    const medieval = measureProcessing(profiler, "medieval-fabric", () =>
      buildMedievalFabric(source, buildLegacyBlockFabric(medievalStreetDocument(source), cache, profiler))
    );
    fabricResult = measureProcessing(profiler, "coastal-reservations", () =>
      finishCoastalBuildings(document, medieval)
    );
  } else {
    const base = measureProcessing(profiler, "legacy-fabric", () => buildLegacyBlockFabric(source, cache, profiler));
    // Sea ports need quays and loading yards around their piers too, not only
    // river ports (Myosiasos had bare piers).
    const port =
      document.waterAccess?.port.river ||
      Object.values(document.mesh.faces).some(f => f.properties.ward === "harbor" && f.properties.water === "land");
    if (!port) {
      fabricResult = measureProcessing(profiler, "coastal-reservations", () => finishCoastalBuildings(document, base));
    } else {
      const streets = base.lanes.flatMap(l =>
        l.points.slice(1).map((b, i) => ({ a: l.points[i], b, widthMeters: l.widthMeters }))
      );
      const barriers = (document.cemeteries ?? []).flatMap(c => convexInfillParts(c.boundary));
      const harbor = measureProcessing(profiler, "harbor-fabric", () =>
        isDefaultCache
          ? planHarbor(document, streets, barriers, undefined, harborThroughStreets(document))
          : memoHarbor(cache, document, streets, barriers)
      );
      fabricResult = measureProcessing(profiler, "coastal-reservations", () =>
        finishCoastalBuildings(document, {
          ...base,
          buildings: base.buildings.filter(b => !harbor.spaces.some(s => polygonOverlaps(b.polygon, s.polygon))),
          lanes: base.lanes.flatMap(lane => {
            const spaces = harbor.spaces.filter(s => s.faceId === lane.faceId);
            return harborLaneRuns(lane.points, spaces).map(points => ({ ...lane, points }));
          }),
          openSpaces: [...(base.openSpaces ?? []), ...harbor.spaces],
          harbor
        })
      );
    }
  }
  if (document.urbanMorphology && !document.populationPlan)
    fabricResult = shapeUrbanGrowthFabric(document, fabricResult);
  if (!document.populationPlan && !document.urbanMorphology && hasBuildingHeightVariation(document))
    fabricResult = {
      ...fabricResult,
      buildings: assignResidentialHeightDistribution(document, fabricResult.buildings)
    };
  const farmlandArea = document.farmlandAreaHectares;
  if (document.ruralFieldVersion === 2) {
    fabricResult = {
      ...fabricResult,
      farms: fabricResult.farms.filter(farm =>
        (farm.sourceFaceIds ?? [farm.faceId]).some(id => document.mesh.faces[id]?.properties.locked)
      )
    };
  } else if (document.ruralFieldVersion === 1) {
    fabricResult = measureProcessing(profiler, "rural-fields", () => applyRuralFields(document, fabricResult));
  } else if (farmlandArea !== undefined && Number.isFinite(farmlandArea)) {
    let remaining = Math.max(0, farmlandArea) * 10_000;
    // Keep complete plots nearest the town first, without changing their geometry or rows.
    const farms = [...fabricResult.farms]
      .sort((a, b) => {
        const ac = polygonCentroid(a.polygon),
          bc = polygonCentroid(b.polygon);
        return Math.hypot(...ac) - Math.hypot(...bc);
      })
      .filter(farm => {
        const area = Math.abs(polygonArea(farm.polygon));
        if (area > remaining) return false;
        remaining -= area;
        return true;
      });
    fabricResult = { ...fabricResult, farms };
  }
  const ramps = document.terrain?.ramps ?? [];
  if (ramps.length)
    // Castle ramps are built over whatever stood at the cliff foot.
    fabricResult = {
      ...fabricResult,
      buildings: fabricResult.buildings.filter(building => !overlapsRamp(building.polygon, ramps)),
      farms: fabricResult.farms.filter(farm => !overlapsRamp(farm.polygon, ramps))
    };
  const castleDefense = new CastleDefenseClearance(document, approachBands(document));
  fabricResult = {
    ...fabricResult,
    buildings: fabricResult.buildings.filter(building => castleDefense.clears(building.polygon))
  };
  fabricResult = {
    ...fabricResult,
    buildings: assignBuildingAppearances(document, assignBuildingMassing(document, fabricResult.buildings))
  };
  fabricResult = appendFacilityResidualLots(document, fabricResult, castleDefense);
  if (fabricResult.parcels) {
    const buildingsByParcel = new Map<string, BuildingLot[]>();
    for (const building of fabricResult.buildings) {
      if (!building.parcelId) continue;
      const members = buildingsByParcel.get(building.parcelId) ?? [];
      members.push(building);
      buildingsByParcel.set(building.parcelId, members);
    }
    fabricResult = {
      ...fabricResult,
      parcels: fabricResult.parcels.map(parcel => ({ ...parcel, buildings: buildingsByParcel.get(parcel.id) ?? [] }))
    };
  }
  const fingerprint = documentFabricFingerprint(document);
  fabricResult = enforceForestLandCover(document, fabricResult);
  const entry: FabricEntry = { fingerprint, fabric: fabricResult };
  if (!profiler) fabricByDocument.set(document, entry);
  return overlayFabric(entry, document);
}

/**
 * The harbor plan `buildBlockFabric` would return, without the building passes after it
 * (`finishCoastalBuildings` and growth shaping leave `harbor` untouched).
 */
export function buildHarborPlan(document: CityDocument, profiler?: ProcessingProfiler): DistrictFabric["harbor"] {
  // A population plan's fabric keeps the harbour of its coarse legacy source (`populationHousingFabric`).
  if (document.populationPlan) return buildHarborPlan(populationFabricSource(document), profiler);
  if ((document.buildingPattern ?? (document.fabric?.version === 5 ? "medieval" : "legacy")) === "medieval") {
    // The medieval harbour reads only the streets of the legacy fabric, so the houses are not built.
    fabricBuildRecorder?.(false);
    const source = document.landmarks?.length ? { ...document, landmarks: [] } : document;
    const base = measureProcessing(profiler, "legacy-fabric", () =>
      buildLegacyBlockFabric(medievalStreetDocument(source), getDefaultCache(), profiler)
    );
    return measureProcessing(profiler, "harbor-fabric", () => planMedievalHarbor(source, base));
  }
  const port =
    document.waterAccess?.port.river ||
    Object.values(document.mesh.faces).some(f => f.properties.ward === "harbor" && f.properties.water === "land");
  if (!port) return undefined;
  fabricBuildRecorder?.(false);
  const source = document.landmarks?.length ? { ...document, landmarks: [] } : document;
  const base = measureProcessing(profiler, "legacy-fabric", () =>
    buildLegacyBlockFabric(source, getDefaultCache(), profiler)
  );
  const streets = base.lanes.flatMap(l =>
    l.points.slice(1).map((b, i) => ({ a: l.points[i], b, widthMeters: l.widthMeters }))
  );
  const barriers = (document.cemeteries ?? []).flatMap(c => convexInfillParts(c.boundary));
  return measureProcessing(profiler, "harbor-fabric", () =>
    planHarbor(document, streets, barriers, undefined, harborThroughStreets(document))
  );
}

/** Fill facility gaps after growth and housing assignment, so those passes cannot drop the new lots. */
function appendFacilityResidualLots(
  document: CityDocument,
  fabric: DistrictFabric,
  defense: CastleDefenseClearance
): DistrictFabric {
  // The population housing source is a legacy rebuild of the same landmarks. Pack once, afterwards.
  if (!document.populationPlan && document.buildingPattern === "legacy") return fabric;
  const packed = packFacilityResidualLots(document, fabric.buildings, fabric.lanes, fabric.openSpaces ?? []);
  if (!packed.buildings.length && !packed.openSpaces.length) return fabric;
  const moat = new MoatReservation(document);
  const hitsWater = documentWaterTest(document);
  const shore = oceanShoreSegments(document);
  const fixedRoads = new FixedRoadReservation(document);
  const mills = fabric.watermills?.mills.map(mill => mill.millhousePolygon) ?? [];
  const aerials = fabric.aerialLandmarks ? aerialLandmarkFootprints(fabric.aerialLandmarks) : [];
  const buildings = packed.buildings
    .filter(lot => {
      const polygon = lot.polygon;
      if (!defense.clears(polygon) || moat.hitsPolygon(polygon) || fixedRoads.hitsPolygon(polygon)) return false;
      if (hitsWater(polygon) || landmarkReservationHits(document, polygon)) return false;
      if (mills.some(mill => polygonOverlaps(polygon, mill)) || aerials.some(foot => polygonOverlaps(polygon, foot)))
        return false;
      const face = document.mesh.faces[lot.faceId];
      if (face?.properties.water !== "land" || face?.properties.locked || face?.properties.ward === "harbor")
        return false;
      return !coastalBandOverlap(polygon, shore, COASTAL_BUILDING_SETBACK_METERS);
    })
    .map(lot => {
      const area = Math.abs(polygonArea(lot.polygon));
      const shed = area < 40;
      return {
        ...lot,
        storeys: 1,
        role: shed ? ("shed" as const) : lot.role,
        uses: shed ? ["storage" as const] : lot.uses
      };
    });
  const massed = buildings.length
    ? assignBuildingAppearances(document, assignBuildingMassing(document, buildings))
    : [];
  const spaces = packed.openSpaces.filter(
    space =>
      defense.clears(space.polygon) &&
      !moat.hitsPolygon(space.polygon) &&
      !hitsWater(space.polygon) &&
      !landmarkReservationHits(document, space.polygon)
  );
  if (!massed.length && !spaces.length) return fabric;
  return {
    ...fabric,
    buildings: massed.length ? [...fabric.buildings, ...massed] : fabric.buildings,
    openSpaces: spaces.length ? [...(fabric.openSpaces ?? []), ...spaces] : fabric.openSpaces
  };
}

function finishCoastalBuildings(document: CityDocument, fabric: DistrictFabric): DistrictFabric {
  const fixedRoads = new FixedRoadReservation(document);
  const moat = new MoatReservation(document, 2);
  const shore = oceanShoreSegments(document);
  const lotHitsWater = documentWaterTest(document);
  const prepared = rebuildLandmarkHousing(document, fabric.buildings, [
    ...fabric.lanes,
    ...(fabric.parcels ?? []).flatMap(parcel =>
      parcel.access.map(access => ({
        points: access.points,
        widthMeters: access.widthMeters
      }))
    )
  ]);
  const buildings = absorbCellars(
    document,
    prepared.filter(lot => {
      if (moat.hitsPolygon(lot.polygon) || fixedRoads.hitsPolygon(lot.polygon) || lotHitsWater(lot.polygon))
        return false;
      if (
        document.mesh.faces[lot.faceId]?.properties.locked ||
        document.mesh.faces[lot.faceId]?.properties.ward === "harbor"
      )
        return true;
      return !coastalBandOverlap(lot.polygon, shore, COASTAL_BUILDING_SETBACK_METERS);
    }),
    fabric.lanes
  );
  const harborFootprints = [
    ...(fabric.harbor?.spaces.map(space => space.polygon) ?? []),
    ...(fabric.harbor?.piers.map(pier => pier.polygon) ?? [])
  ];
  const candidateWatermills =
    (document.urbanMorphology?.waterfrontResolved === false
      ? { mills: [], buildingCount: 0, derivedPopulation: 0 }
      : fabric.watermills) ??
    buildWatermillPlan(
      document,
      buildings.length,
      "watermill-fabric",
      fabric.lanes,
      fabric.farms.map(farm => farm.polygon)
    );
  const watermills = {
    ...candidateWatermills,
    mills: candidateWatermills.mills.filter(
      m =>
        !moat.hitsPolygon(m.millhousePolygon) &&
        !fixedRoads.hitsPolygon(m.millhousePolygon) &&
        // Quays, loading yards and piers belong to the harbour.
        !harborFootprints.some(h => polygonOverlaps(m.millhousePolygon, h))
    )
  };
  const millPolygons = watermills.mills.map(m => m.millhousePolygon);
  const millFree = millPolygons.length
    ? buildings.filter(b => !millPolygons.some(mPoly => polygonOverlaps(b.polygon, mPoly)))
    : buildings;
  const aerialLandmarks =
    fabric.aerialLandmarks ??
    buildAerialLandmarkPlan(document, {
      buildings: millFree,
      lanes: fabric.lanes,
      farms: fabric.farms.map(farm => farm.polygon),
      waterUsers: [
        ...watermills.mills.map(m => ({
          riverId: m.riverId,
          polygon: convexHull([
            ...m.millhousePolygon,
            ...(m.weir?.points ?? []),
            ...[-1, 1].flatMap(x =>
              [-1, 1].map(
                (y): Point => [m.wheel.center[0] + x * m.wheel.radius, m.wheel.center[1] + y * m.wheel.radius]
              )
            )
          ])
        })),
        ...(fabric.harbor?.spaces.map(space => ({ polygon: space.polygon })) ?? []),
        ...(fabric.harbor?.piers.map(pier => ({ polygon: pier.polygon })) ?? [])
      ],
      reserved: [
        ...millPolygons,
        ...(fabric.harbor?.spaces.map(space => space.polygon) ?? []),
        ...(fabric.parks?.flatMap(park => park.lawnPolygons) ?? [])
      ]
    });
  // Precincts, tanners' yards and gate outworks replace the houses, alleys and fields under them.
  const footprints = aerialLandmarkFootprints(aerialLandmarks);
  const footprintBoxes = footprints.map(pointsBox);
  const nearFootprint = (points: Point[]) => {
    const box = pointsBox(points);
    return footprintBoxes.some(f => f[0] <= box[2] && f[2] >= box[0] && f[1] <= box[3] && f[3] >= box[1]);
  };
  const displaced = (polygon: Point[]) => nearFootprint(polygon) && footprints.some(f => polygonOverlaps(polygon, f));
  const nonMillBuildings = enforceDefenseClearance(
    document,
    footprints.length ? millFree.filter(b => !displaced(b.polygon)) : millFree,
    aerialLandmarks.barbicans,
    "building"
  );
  const fieldTerrain = document.terrain?.field ? cityTerrain(document) : undefined;
  const keptBuildings = fieldTerrain
    ? nonMillBuildings.flatMap(building => {
        const polygon = dryBuildingPolygon(document, building.polygon);
        if (!polygon) return [];
        const next = polygon === building.polygon ? building : { ...building, polygon };
        return lotFitsField(document, fieldTerrain, next) ? [next] : [];
      })
    : nonMillBuildings;
  const openSpaces = fabric.openSpaces?.filter(
    space =>
      !landmarkReservationHits(document, space.polygon) && !moat.hitsPolygon(space.polygon) && !displaced(space.polygon)
  );
  const parcelBuildings = new Map<string, typeof keptBuildings>();
  for (const building of keptBuildings) {
    if (!building.parcelId) continue;
    const members = parcelBuildings.get(building.parcelId) ?? [];
    members.push(building);
    parcelBuildings.set(building.parcelId, members);
  }
  // Nothing below edits the document, so one validated water test serves every filter.
  const hitsWater = documentWaterTest(document);
  // Towns without a surveyed channel clip alleys against the same sea for every lane.
  const openWater = document.importedFixedCrossings ? undefined : waterPolygons(document);
  return {
    ...fabric,
    buildings: keptBuildings,
    lanes: fabric.lanes
      .filter(
        lane =>
          !document.importedFixedCrossings ||
          !lineHitsDocumentWater(document, lane.points, Math.max(lane.widthMeters, 0.35), false, hitsWater)
      )
      .flatMap(lane =>
        moat
          .dryRuns(lane.points)
          .flatMap(run => (openWater ? dryRuns(run, openWater) : [run]))
          // Alleys end at a precinct or yard wall.
          .flatMap(run => (nearFootprint(run) ? dryRuns(run, footprints) : [run]))
          .map(points => ({ ...lane, points }))
      ),
    entrances: new Map(
      [...fabric.entrances].map(([id, points]) => [id, points.filter(point => !moat.hitsPoint(point))])
    ),
    farms: enforceDefenseClearance(
      document,
      fabric.farms.filter(
        farm =>
          !landmarkReservationHits(document, farm.polygon) &&
          !moat.hitsPolygon(farm.polygon) &&
          !hitsWater(farm.polygon) &&
          !displaced(farm.polygon)
      ),
      aerialLandmarks.barbicans,
      "farm"
    ),
    openSpaces,
    watermills,
    aerialLandmarks,
    parcels:
      document.landmarks?.length ||
      moat.parts.length ||
      document.waterAreas?.length ||
      document.importedFixedCrossings ||
      footprints.length
        ? fabric.parcels?.map(parcel => ({
            ...parcel,
            buildings: parcelBuildings.get(parcel.id) ?? [],
            access: parcel.access
              .filter(
                access =>
                  !document.importedFixedCrossings ||
                  !lineHitsDocumentWater(document, access.points, access.widthMeters, false, hitsWater)
              )
              .flatMap(access =>
                moat
                  .dryRuns(access.points)
                  .flatMap(run => (openWater ? dryRuns(run, openWater) : [run]))
                  .map(points => ({ ...access, points }))
              ),
            openSpaces: parcel.openSpaces.filter(
              space =>
                !landmarkReservationHits(document, space.polygon) &&
                !moat.hitsPolygon(space.polygon) &&
                !displaced(space.polygon)
            )
          }))
        : fabric.parcels
  };
}

function buildLegacyBlockFabric(
  document: CityDocument,
  cache: FabricCache,
  profiler?: ProcessingProfiler
): DistrictFabric {
  const layout =
    document.layout ??
    document.fabric?.generation?.settings?.layout ??
    document.fabric?.generation?.settings?.config?.layout;
  const isBram = layout === "bram";
  const isCirculade = layout === "circulade";

  if (isBram) {
    const plazaElem = document.elements.find(e => e.kind === "plaza");
    const hub: Point = plazaElem?.point ?? [0, 0];
    const plan = document.fabric ? upgradeFabricPlan(document) : null;
    const seed = plan?.seed ?? "circulade-voronoi-seed";
    const templeElem = document.elements.find(e => e.kind === "temple");

    const walled = document.featureGroups.some(group => group.kind === "wall");
    const coreRadius = bramCoreRadiusForCity(document.frame.cityRadiusMeters, walled);
    const corePlan = planPolygonalCirculadeLayout(hub, seed, coreRadius, !!templeElem, 16);
    const coreFabric = buildPolygonalCirculadeFabric(document, { seed, plan: corePlan });

    // Stay clear of the outer ring road (4.2 m at the nominal 120 m core).
    const coreBufferRadius = bramPeripheryBufferMeters(coreRadius);
    const isInsideCore = (p: Point): boolean => {
      if (Math.hypot(p[0] - hub[0], p[1] - hub[1]) < coreBufferRadius) return true;
      if (pointInPolygon(p, corePlan.outerBoundary)) return true;
      return false;
    };

    // Peripheral faces: buildable land faces outside the core
    const peripheralFaces = Object.values(document.mesh.faces).filter(f => {
      if (f.properties.water !== "land" || !f.properties.buildable) return false;
      const pts = facePoints(document.mesh, f);
      if (pts.every(isInsideCore)) return false;
      const c = polygonCentroid(pts);
      return !isInsideCore(c);
    });

    let peripheralFabric: CityFabric = { buildings: [], lanes: [], entrances: new Map() };
    if (peripheralFaces.length > 0) {
      const local = buildLocalFabric(document, {
        seed,
        parameters: new Map(),
        cache,
        layout: "organic",
        hub
      });
      const peripheralSet = new Set(peripheralFaces.map(f => f.id));

      // Strictly exclude any peripheral Voronoi building that enters or touches the core
      const safeBuildings = local.buildings.filter(b => {
        if (!peripheralSet.has(b.faceId)) return false;
        for (const pt of b.polygon) {
          if (isInsideCore(pt)) return false;
        }
        for (let i = 0; i < b.polygon.length; i++) {
          const p1 = b.polygon[i];
          const p2 = b.polygon[(i + 1) % b.polygon.length];
          if (distToSegment(hub, p1, p2) < coreBufferRadius) return false;
        }
        const c = polygonCentroid(b.polygon);
        if (isInsideCore(c)) return false;
        return true;
      });

      // Strictly exclude any peripheral Voronoi lane that enters or crosses the core
      const safeLanes = local.lanes.filter(l => {
        if (!peripheralSet.has(l.faceId)) return false;
        for (const pt of l.points) {
          if (isInsideCore(pt)) return false;
        }
        for (let i = 0; i < l.points.length - 1; i++) {
          if (distToSegment(hub, l.points[i], l.points[i + 1]) < coreBufferRadius) return false;
        }
        return true;
      });

      peripheralFabric = {
        buildings: safeBuildings,
        lanes: safeLanes,
        entrances: new Map([...local.entrances.entries()].filter(([id]) => peripheralSet.has(id)))
      };
    }

    const lanes = [...coreFabric.lanes, ...peripheralFabric.lanes].filter(
      l => !laneHitsCivicLandmark(document, l.points)
    );
    const entrances = new Map<Id, Point[]>();
    for (const [id, pts] of [...coreFabric.entrances, ...peripheralFabric.entrances]) {
      entrances.set(id, [...(entrances.get(id) ?? []), ...pts]);
    }

    return finishFabric(document, {
      buildings: [...coreFabric.buildings, ...peripheralFabric.buildings],
      lanes,
      entrances,
      farms: []
    });
  }

  if (isCirculade) {
    const plazaElem = document.elements.find(e => e.kind === "plaza");
    const hub: Point = plazaElem?.point ?? [0, 0];
    const plan = document.fabric ? upgradeFabricPlan(document) : null;
    const seed = plan?.seed ?? "circulade-seed";

    const coreFabric = buildCirculadeTownFabric(document, { seed, hub });

    const outskirtsFaces = Object.values(document.mesh.faces).filter(
      f => f.properties.settlement === "outskirts" && f.properties.water === "land"
    );
    let outskirtsFabric: CityFabric = { buildings: [], lanes: [], entrances: new Map() };

    if (outskirtsFaces.length > 0) {
      const local = buildLocalFabric(document, {
        seed,
        parameters: new Map(),
        cache,
        layout: "organic",
        hub
      });
      const outskirtsSet = new Set(outskirtsFaces.map(f => f.id));
      outskirtsFabric = {
        buildings: local.buildings.filter(b => outskirtsSet.has(b.faceId)),
        lanes: local.lanes.filter(l => outskirtsSet.has(l.faceId)),
        entrances: new Map([...local.entrances.entries()].filter(([id]) => outskirtsSet.has(id)))
      };
    }

    const lanes = [...coreFabric.lanes, ...outskirtsFabric.lanes].filter(
      l => !laneHitsCivicLandmark(document, l.points)
    );
    const entrances = new Map<Id, Point[]>();
    for (const [id, pts] of [...coreFabric.entrances, ...outskirtsFabric.entrances]) {
      entrances.set(id, [...(entrances.get(id) ?? []), ...pts]);
    }

    return finishFabric(document, {
      buildings: [...coreFabric.buildings, ...outskirtsFabric.buildings],
      lanes,
      entrances,
      farms: []
    });
  }

  const effectiveSubLayout = layout === "classic" ? "classic" : "organic";

  if (!document.fabric) {
    const plazaElem = document.elements.find(e => e.kind === "plaza");
    const hub: Point = plazaElem?.point ?? [0, 0];
    const local = buildLocalFabric(document, {
      seed: "fabric-seed",
      parameters: new Map(),
      cache,
      layout: effectiveSubLayout,
      hub
    });
    const lanes = local.lanes.filter(l => !laneHitsCivicLandmark(document, l.points));
    return finishFabric(document, { ...local, lanes, farms: [] });
  }

  const plan = measureProcessing(profiler, "upgrade-fabric", () => upgradeFabricPlan(document))!;
  const districts = measureProcessing(profiler, "districts", () => resolveDistricts(document, plan));
  const merged = measureProcessing(profiler, "district-mesh", () => districtDocument(document, districts));
  const plazaElem = document.elements.find(e => e.kind === "plaza");
  const hub: Point = plazaElem?.point ?? [0, 0];
  const local = measureProcessing(profiler, "local-fabric", () =>
    buildLocalFabric(merged, {
      seed: plan.seed,
      parameters: new Map(districts.map(d => [d.id, d.parameters])),
      cache,
      layout: effectiveSubLayout,
      hub
    })
  );
  const members = new Map(districts.map(d => [d.id, d.faceIds]));
  const polygons = new Map(Object.values(document.mesh.faces).map(f => [f.id, facePoints(document.mesh, f)]));
  const owner = (id: Id, p: Point) => {
    const ids = members.get(id)!;
    return ids.find(id => pointInPolygon(p, polygons.get(id)!)) ?? ids[0];
  };
  const buildings = local.buildings.map(b => ({ ...b, faceId: owner(b.faceId, polygonCentroid(b.polygon)) }));
  const lanes = local.lanes
    .filter(l => !laneHitsCivicLandmark(document, l.points))
    .map(l => ({ ...l, faceId: owner(l.faceId, l.points[0]) }));
  const entrances = new Map<Id, Point[]>();
  for (const [id, points] of local.entrances)
    for (const p of points) {
      const faceId = owner(id, p);
      entrances.set(faceId, [...(entrances.get(faceId) ?? []), p]);
    }
  // Farm detail is also derived; rows never become mesh edges or route features.
  const farms: FarmPlot[] = [];
  const rivers = document.featureGroups
    .filter(g => g.kind === "river")
    .flatMap(g =>
      g.vertices.slice(1).map((v, i) => ({
        points: [document.mesh.vertices[g.vertices[i]].point, document.mesh.vertices[v].point],
        width: g.style.widthMeters
      }))
    );
  const setbacks = new Map<Id, number>();
  for (const group of merged.featureGroups) {
    const ids =
      group.kind === "river"
        ? group.vertices.slice(1).flatMap((v, i) => {
            const e = edgeBetween(merged.mesh, group.vertices[i], v);
            return e ? [e.id] : [];
          })
        : group.segments.map(s => s.edgeId);
    // Farm frontage follows the same narrow road-edge gap as roadside houses.
    const setback = group.style.widthMeters / 2 + (group.kind === "road" ? 0.35 : 4);
    for (const id of ids) {
      setbacks.set(id, Math.max(setbacks.get(id) ?? 0, group.kind === "road" ? setback : Math.max(8, setback)));
    }
  }
  for (const district of districts) {
    const face = merged.mesh.faces[district.id];
    if (document.ruralFieldVersion === 2 && !face.properties.locked) continue;
    if (face.properties.water !== "land" || face.properties.ward !== "farm") continue;
    const outline = facePoints(merged.mesh, face);
    const nearby = rivers.filter(r => {
      const xs = outline.map(p => p[0]),
        ys = outline.map(p => p[1]);
      const rx = r.points.map(p => p[0]),
        ry = r.points.map(p => p[1]),
        margin = r.width / 2 + 4;
      return (
        Math.min(...rx) <= Math.max(...xs) + margin &&
        Math.max(...rx) >= Math.min(...xs) - margin &&
        Math.min(...ry) <= Math.max(...ys) + margin &&
        Math.max(...ry) >= Math.min(...ys) - margin
      );
    });
    const key = JSON.stringify([
      "farm-v5",
      district.id,
      outline,
      district.parameters,
      face.boundary.map(ref => setbacks.get(ref.edgeId)),
      nearby
    ]);
    const cached = cache.get(key);
    if (cached?.farms) {
      farms.push(...cached.farms);
      continue;
    }
    const plots: FarmPlot[] = [];
    for (const part of convexInfillParts(outline)) {
      const polygon = insetConvexKernel(
        part,
        part.map((a, i) => {
          const b = part[(i + 1) % part.length];
          const ref = face.boundary.find(
            (_, k) =>
              nearestOnPolyline(a, [outline[k], outline[(k + 1) % outline.length]]).dist < 1e-5 &&
              nearestOnPolyline(b, [outline[k], outline[(k + 1) % outline.length]]).dist < 1e-5
          );
          return ref ? (setbacks.get(ref.edgeId) ?? 8) : 3;
        })
      );
      if (polygon.length < 3 || Math.abs(polygonArea(polygon)) < 150) continue;
      for (const field of openFieldPlots(polygon, district.parameters.orientation, `${district.id}:open-field`)) {
        const rows = field.rows.filter(
          row => !nearby.some(river => row.some(p => nearestOnPolyline(p, river.points).dist < river.width / 2 + 4))
        );
        if (rows.length >= 2)
          plots.push({ faceId: owner(district.id, polygonCentroid(field.polygon)), polygon: field.polygon, rows });
      }
    }
    cache.set(key, { buildings: [], lanes: [], entrances: new Map(), farms: plots });
    farms.push(...plots);
  }
  const parks = measureProcessing(profiler, "parks", () => buildParkLawns(merged));
  return measureProcessing(profiler, "finish-fabric", () =>
    finishFabric(document, { buildings, lanes, entrances, farms, parks })
  );
}

export type { DistrictFabric } from "./blockInfill.types";
