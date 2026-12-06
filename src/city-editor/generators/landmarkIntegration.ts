import { type StreetHouseExterior, streetHouseKind } from "@/buildings/medieval/streetHouses";
import type { CityDocument, LandmarkPolygon } from "@/city-editor/types/document";
import type { Point } from "@/city-editor/types/primitives";
import type { BuildingLot } from "./buildingLots.types";
import { nearestOnPolyline, polygonArea } from "./geom";
import { accessCorridor, polygonIntersectsLandmark } from "./landmarks";
import { convexInfillParts, insetConvexKernel, longestFrame } from "./lotGeometry";
import { bounds, PlotIndex, plotArea, subtractConvex } from "./parcelGeometry";
import { vectorTownCulture } from "./vector/generation/housingCulture";

export interface LandmarkStreet {
  points: Point[];
  widthMeters: number;
}
/** Derive BV render instances from their single saved landmark owner. */
export function bvLandmarkElements(document: CityDocument): import("@/city-editor/types/document").CityElement[] {
  // A chosen housing culture draws street houses (trade workhomes, guild houses, rear works) in that culture, as the
  // model viewer does; without one they keep their Codex study.
  const profile = document.buildingAppearanceProfile,
    culture = profile && profile !== "legacy" ? vectorTownCulture(profile) : undefined;
  return (document.landmarks ?? []).flatMap(instance => {
    const asset = document.landmarkAssets?.find(
      a => a.id === instance.assetId && a.revision === instance.assetRevision
    );
    return asset?.bvModel
      ? [
          {
            id: `landmark:${instance.id}`,
            kind: "object" as const,
            faceIds: [],
            point: instance.position,
            rotation: instance.rotation,
            locked: instance.locked,
            objectType: asset.bvModel.id,
            objectQuality: asset.bvModel.quality,
            ...(culture && streetHouseKind(asset.bvModel.id)
              ? { objectWorkhome: { culture } as StreetHouseExterior }
              : {}),
            objectScale: 1
          }
        ]
      : [];
  });
}

/** Convex filled pieces retain holes instead of treating courtyards as reserved ground. */
export function landmarkReservationParts(document: CityDocument): Point[][] {
  const shapes: LandmarkPolygon[] = (document.landmarks ?? []).flatMap(instance => [
    ...instance.site,
    ...instance.accesses.flatMap(access => accessCorridor(access.points, access.widthMeters))
  ]);
  return shapes.flatMap(shape => {
    let pieces = convexInfillParts(shape.outer);
    for (const hole of shape.holes)
      for (const cut of convexInfillParts(hole)) pieces = pieces.flatMap(piece => subtractConvex(piece, cut, 0.001));
    return pieces;
  });
}

export function landmarkStreets(document: CityDocument, lanes: ReadonlyArray<LandmarkStreet> = []): LandmarkStreet[] {
  const roads = document.featureGroups.flatMap(group =>
    group.kind === "road"
      ? group.segments.flatMap(ref => {
          const edge = document.mesh.edges[ref.edgeId];
          const a = document.mesh.vertices[edge?.a]?.point;
          const b = document.mesh.vertices[edge?.b]?.point;
          return a && b ? [{ points: [a, b], widthMeters: group.style.widthMeters }] : [];
        })
      : []
  );
  return [...roads, ...lanes];
}

/** Replaces a hit building with one new, smaller whole building only when its residual plot has frontage. */
export function rebuildLandmarkHousing(
  document: CityDocument,
  buildings: BuildingLot[],
  lanes: ReadonlyArray<LandmarkStreet> = []
): BuildingLot[] {
  if (!document.landmarks?.length) return buildings;
  const reserved = landmarkReservationParts(document);
  const index = new PlotIndex<Point[]>();
  for (const part of reserved) index.add(part, bounds(part));
  const streets = landmarkStreets(document, lanes);
  return buildings.flatMap((building, buildingIndex) => {
    const nearby = index.query(bounds(building.polygon));
    const polygons = nearby.map(outer => ({ outer, holes: [] }));
    if (!polygonIntersectsLandmark(building.polygon, polygons)) return [building];
    if (building.landmark || (building.uses && !building.uses.includes("residential"))) return [];
    let residual = convexInfillParts(building.polygon);
    for (const cut of nearby) residual = residual.flatMap(part => subtractConvex(part, cut, 0.001));
    const originalArea = plotArea(building.polygon);
    const candidates = residual
      .filter(part => plotArea(part) >= Math.max(20, originalArea * 0.35) && longestFrame(part).across >= 3.5)
      .map(part =>
        insetConvexKernel(
          part,
          part.map(() => 0.65)
        )
      )
      .filter(part => part.length >= 3 && plotArea(part) >= Math.max(18, originalArea * 0.3))
      .filter(part => {
        const contact = part.some(point =>
          streets.some(street => nearestOnPolyline(point, street.points).dist <= street.widthMeters / 2 + 6)
        );
        return contact && !polygonIntersectsLandmark(part, polygons);
      })
      .sort((a, b) => Math.abs(polygonArea(b)) - Math.abs(polygonArea(a)));
    if (!candidates.length) return [];
    return [
      {
        ...building,
        id: `${building.id ?? `${building.faceId}-${buildingIndex}`}:landmark-rebuilt`,
        polygon: candidates[0]
      }
    ];
  });
}
