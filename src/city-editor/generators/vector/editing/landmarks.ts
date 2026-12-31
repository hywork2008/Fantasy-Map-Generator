import { convexHull, nearestOnPolyline, polygonArea } from "@/city-editor/generators/geom";
import { accessCorridor, transformLandmarkPoint, transformLandmarkPolygons } from "@/city-editor/generators/landmarks";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { landmarkAssetErrors, landmarkAssetKey } from "@/city-editor/generators/vector/placedLandmarks";
import { landmarkModelId } from "@/city-editor/generators/vector/showCastles";
import type { LandmarkAsset, LandmarkPolygon } from "@/city-editor/types/document";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPlacedLandmark } from "@/city-editor/types/vector/landmarkTool";
import { connectVectorAnchors, rebuildRoadGraph } from "./network";
import { commitVectorBeside } from "./objects";
import { curveSource } from "./paths";

/** Ids of landmarks placed with the landmark tool (P9k-3). */
export const VECTOR_LANDMARK_PREFIX = "manual:landmark:";
export const isVectorLandmark = (id: string) => id.startsWith(VECTOR_LANDMARK_PREFIX);

/** The mesh editor's reach from a required entrance to its road (`placeLandmark`). */
const ACCESS_REACH_METERS = 80;
const OVERLAP = 1e-5;

export interface VectorLandmarkTransform {
  position: Point;
  /** Degrees, counter-clockwise from east, as the mesh editor's landmark rotation. */
  rotationDegrees: number;
}

/** The mesh editor's massing height of a landmark part (`footprintHeight` in renderers/structureMassing.ts). */
const massingHeight = (ring: Point[]) => Math.min(22, Math.max(7, Math.sqrt(Math.abs(polygonArea(ring))) * 0.55));

/** One polygon holding every part of a site: their union where it is one piece, else their hull. */
function oneSite(parts: LandmarkPolygon[]): { outer: Point[]; holes: Point[][] } {
  const union = regionBoolean(
    parts.slice(0, 1).map(p => ({ outer: p.outer, holes: [] })),
    parts.slice(1).map(p => ({ outer: p.outer, holes: [] })),
    "union"
  );
  return union.length === 1
    ? { outer: union[0].outer, holes: [] }
    : { outer: convexHull(parts.flatMap(p => p.outer)), holes: [] };
}

/**
 * Loads a landmark asset into the document, as the mesh editor's landmark file does: the asset passes its checks
 * (geometry, a required entrance, static art) and is kept with the document, so it draws offline.
 */
export function addVectorLandmarkAsset(source: VectorCityDocument, asset: LandmarkAsset): VectorCityDocument {
  if (!asset || typeof asset !== "object" || landmarkAssetErrors(asset).length) throw Error("landmark-asset");
  const key = landmarkAssetKey(asset);
  if (source.environment?.placedLandmarks?.assets.some(a => landmarkAssetKey(a) === key)) return source;
  return commitVectorBeside(source, doc => {
    doc.environment ??= { features: {}, hidden: [] };
    doc.environment.placedLandmarks ??= { assets: [], instances: {} };
    doc.environment.placedLandmarks.assets.push(structuredClone(asset));
  });
}

/**
 * Places a landmark asset by the mesh editor's landmark tool (`placeLandmark`): the asset's minimum site, turned and
 * moved to `transform`, lies inside the map on free land (no road, river, wall, water, house, building or precinct
 * under it), and every required entrance reaches a road within 80 m ahead of it by a way in of the entrance's width
 * that crosses no wall, water, house or building. The landmark is a placement drawn with its footprint (the mesh
 * editor's landmark massing in 3D, its art in 2D); nothing generated around it is rebuilt.
 */
export function placeVectorLandmark(
  source: VectorCityDocument,
  asset: LandmarkAsset,
  transform: VectorLandmarkTransform,
  requestedId?: string
): { document: VectorCityDocument; placementId: string } {
  if (landmarkAssetErrors(asset).length) throw Error("landmark-asset");
  const rotation = (transform.rotationDegrees * Math.PI) / 180;
  if (!transform.position.every(Number.isFinite) || !Number.isFinite(rotation)) throw Error("landmark-transform");
  const instance = { position: transform.position, rotation, scale: 1 },
    site = transformLandmarkPolygons(asset.minimumSite, instance),
    footprint = transformLandmarkPolygons(asset.footprint, instance),
    half = source.frame.extentMeters / 2;
  if (site.some(part => part.outer.some(p => Math.abs(p[0]) > half || Math.abs(p[1]) > half)))
    throw Error("landmark-outside-frame");
  const siteRegions = site.map(p => ({ outer: p.outer, holes: p.holes })),
    features = Object.values(source.environment?.features ?? {}).map(f => f.boundary),
    water = allVectorWater(source),
    walls = Object.values(source.paths)
      .filter(p => p.role === "wall")
      .map(pathSurface),
    occupied = vectorOccupiedSites(source, "site");
  if (regionsOverlap(siteRegions, water, OVERLAP)) throw Error("landmark-water");
  if (regionsOverlap(siteRegions, Object.values(source.paths).map(pathSurface), OVERLAP)) throw Error("landmark-path");
  if (regionsOverlap(siteRegions, [...occupied, ...features], OVERLAP)) throw Error("landmark-occupied");
  // The way in from each required entrance: the nearest road ahead of it whose way in is clear.
  const roads = Object.values(source.paths)
    .filter(p => p.role === "road")
    .map(road => ({ road, line: samplePath(road).map(s => s.point) }));
  const accesses = asset.entrances
    .filter(e => e.required)
    .map(entrance => {
      const start = transformLandmarkPoint(entrance.point, instance),
        c = Math.cos(rotation),
        s = Math.sin(rotation),
        outward: Point = [
          entrance.outward[0] * c - entrance.outward[1] * s,
          entrance.outward[0] * s + entrance.outward[1] * c
        ];
      const chosen = roads
        .map(({ road, line }) => {
          const hit = nearestOnPolyline(start, line);
          return { road, point: hit.point, distance: hit.dist };
        })
        .filter(
          c =>
            c.distance <= ACCESS_REACH_METERS &&
            (c.point[0] - start[0]) * outward[0] + (c.point[1] - start[1]) * outward[1] >= -0.1
        )
        .sort((a, b) => a.distance - b.distance)
        .find(({ point }) => {
          const corridor = accessCorridor([start, point], entrance.widthMeters).map(p => ({
            outer: p.outer,
            holes: []
          }));
          return (
            !regionsOverlap(corridor, water, OVERLAP) &&
            !regionsOverlap(corridor, walls, OVERLAP) &&
            !regionsOverlap(corridor, [...occupied, ...features], OVERLAP)
          );
        });
      if (!chosen) throw Error("landmark-access");
      return { entrance, start, road: chosen.road };
    });
  let placementId = requestedId ?? "";
  const document = commitVectorBeside(source, copy => {
    let doc = copy;
    if (!placementId) {
      let n = 1;
      while (Object.hasOwn(doc.placements, `${VECTOR_LANDMARK_PREFIX}${n}`)) n++;
      placementId = `${VECTOR_LANDMARK_PREFIX}${n}`;
    } else if (doc.placements[placementId]) throw Error("landmark-id");
    doc.environment ??= { features: {}, hidden: [] };
    doc.environment.placedLandmarks ??= { assets: [], instances: {} };
    const placed = doc.environment.placedLandmarks;
    if (!placed.assets.some(a => landmarkAssetKey(a) === landmarkAssetKey(asset)))
      placed.assets.push(structuredClone(asset));
    const anchors: CurveAnchor[] = [],
      accessPathIds: string[] = [];
    for (const access of accesses) {
      const anchor = nearestRoadAnchor(access.road, access.start),
        target = evaluateAnchor(access.road, anchor),
        id = `${placementId}:access:${access.entrance.id}`;
      doc.paths[id] = {
        id,
        revision: 0,
        role: "road",
        origin: "manual",
        editPolicy: "editable",
        source: curveSource([access.start, target], "polyline", false),
        width: {
          leftMeters: access.entrance.widthMeters / 2,
          rightMeters: access.entrance.widthMeters / 2,
          stations: []
        }
      };
      anchors.push(anchor);
      accessPathIds.push(id);
    }
    doc.placements[placementId] = {
      id: placementId,
      modelId: landmarkModelId(asset),
      position: [...transform.position],
      facingDegrees: ((transform.rotationDegrees % 360) + 360) % 360,
      origin: "manual",
      editPolicy: "editable",
      site: oneSite(site),
      accesses: anchors,
      display: {
        kind: "landmark",
        ...(asset.bvModel ? {} : { heightMeters: Math.max(...footprint.map(p => massingHeight(p.outer))) }),
        footprint: footprint.map(p => ({ outer: p.outer, holes: p.holes })),
        provenance: asset.bvModel ? "copied" : "massing",
        note: `${asset.name}`.slice(0, 200)
      },
      ...(asset.bvModel ? { appearance: { quality: asset.bvModel.quality } } : {})
    };
    const record: VectorPlacedLandmark = {
      placementId,
      assetId: asset.id,
      assetRevision: asset.revision,
      rotation,
      scale: 1,
      accessPathIds
    };
    placed.instances[placementId] = record;
    rebuildRoadGraph(doc);
    // The joins below check the document as it stands: it is no longer the generated city its ledger vouches for.
    doc.revision++;
    // Each way in joins its road.
    for (const [i, id] of accessPathIds.entries())
      doc = connectVectorAnchors(doc, { pathId: id, segmentId: "segment:0", t: 1 }, anchors[i]);
    return doc;
  });
  return { document, placementId };
}

/** Takes a placed landmark away with its ways in; the asset stays loaded. */
export function removeVectorLandmark(source: VectorCityDocument, id: string): VectorCityDocument {
  const instance = source.environment?.placedLandmarks?.instances[id];
  if (!instance) throw Error("landmark-missing");
  if (source.placements[id]?.editPolicy === "fixed") throw Error("landmark-fixed");
  return commitVectorBeside(source, doc => {
    deleteLandmark(doc, id);
    rebuildRoadGraph(doc);
  });
}

/** Moves or turns a placed landmark as the mesh editor's landmark update does (`transformPlacedLandmark`): it is
 * placed again, with its site checked and its ways in found afresh, under the same id. */
export function moveVectorLandmark(
  source: VectorCityDocument,
  id: string,
  transform: VectorLandmarkTransform
): VectorCityDocument {
  const instance = source.environment?.placedLandmarks?.instances[id];
  if (!instance) throw Error("landmark-missing");
  if (source.placements[id]?.editPolicy === "fixed") throw Error("landmark-fixed");
  const asset = source.environment!.placedLandmarks!.assets.find(
    a => a.id === instance.assetId && a.revision === instance.assetRevision
  );
  if (!asset) throw Error("landmark-asset");
  const without = structuredClone(source);
  deleteLandmark(without, id);
  rebuildRoadGraph(without);
  return placeVectorLandmark(without, asset, transform, id).document;
}

function deleteLandmark(doc: VectorCityDocument, id: string) {
  const placed = doc.environment!.placedLandmarks!,
    ids = new Set(placed.instances[id].accessPathIds);
  if (
    Object.values(doc.placements).some(p => p.id !== id && p.accesses.some(a => ids.has(a.pathId))) ||
    Object.values(doc.environment!.features).some(f => ids.has(f.access.pathId))
  )
    throw Error("landmark-referenced");
  for (const path of ids) delete doc.paths[path];
  for (const [key, b] of Object.entries(doc.connections.bridges))
    if (ids.has(b.roadPathId)) delete doc.connections.bridges[key];
  for (const n of Object.values(doc.connections.nodes)) {
    n.anchors = n.anchors.filter(a => !ids.has(a.pathId));
    if (!n.anchors.length) delete doc.connections.nodes[n.id];
  }
  for (const [key, e] of Object.entries(doc.connections.edges))
    if (ids.has(e.pathId)) delete doc.connections.edges[key];
  delete doc.placements[id];
  delete placed.instances[id];
}
