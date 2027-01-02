import { packedMarketPitch } from "@/buildings/medieval/marketPresentation";
import { japaneseFacilityKind } from "@/city-editor/generators/japaneseFacilities";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { castleCurtainInset } from "@/city-editor/generators/vector/generation/castleProfile";
import { tanneryWaterWorks } from "@/city-editor/generators/vector/generation/tanneryWaterWorks";
import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { leperHospitalYard } from "@/city-editor/generators/vector/landmark";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { DrawnTerrain } from "./finishedGround";
import { placedWallHeight } from "./placedHeight";
import type { VectorRenderSurface } from "./renderDataTypes";
import type { SurfacePlacer } from "./surfacePlacer";

/** The buildings of the document with their entrances' paths and a tannery's water works. */
export function addPlacementSurfaces({
  doc,
  add,
  hiddenPlacements,
  checkpointIds
}: {
  doc: VectorCityDocument;
  add: SurfacePlacer["add"];
  hiddenPlacements: ReadonlySet<string>;
  /** The placements of the drawn stage, or undefined for all. */
  checkpointIds: readonly string[] | undefined;
}): void {
  for (const p of Object.values(doc.placements)) {
    if (hiddenPlacements.has(p.id) || packedMarketPitch(p.modelId, p.appearance?.activity)) continue;
    if (checkpointIds && !checkpointIds.includes(p.id)) continue;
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
      heightMeters: placedWallHeight(p),
      elevationMeters: 0.1,
      placement: p,
      // A Japanese facility has no detailed model to come: its plain shape is its own.
      provisional:
        (b?.provenance === "provisional" && !japaneseFacilityKind(p.modelId)) || display?.provenance === "massing",
      buildingKind: b?.kind ?? display?.kind ?? "manual"
    });
  }
}

/** The features (castle, market, temple, park...) with their pieces. */
export function addFeatureSurfaces({
  doc,
  terrain,
  placer: { surfaces, plinth, squareFootprintLevel, add },
  frame,
  hiddenFeatures
}: {
  doc: VectorCityDocument;
  terrain: DrawnTerrain;
  placer: SurfacePlacer;
  frame: VectorPolygon;
  hiddenFeatures: ReadonlySet<string>;
}): void {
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
    const offMoat = (ground: VectorPolygon[]) =>
        feature.kind === "castle" ? outsideMoat(doc, feature.id, ground) : ground,
      groundPolygons = offMoat(
        feature.kind === "castle" ? integratedCastleGround(doc, feature.id, feature.boundary) : [feature.boundary]
      );
    add({
      id: feature.id,
      kind: "feature",
      polygons: groundPolygons,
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
        polygons: piece.role === "ground" ? offMoat([piece.polygon]) : [piece.polygon],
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
}

/** Plinths under the facilities drawn as models of their own, outside `doc.placements`. */
export function addFacilityPlinths(
  doc: VectorCityDocument,
  terrain: DrawnTerrain,
  plinth: SurfacePlacer["plinth"]
): void {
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
    for (const hospital of doc.environment?.landmarks?.leperHospitals ?? [])
      addFacilityFootprint(hospital.id, leperHospitalYard(hospital));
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
}

/** A castle's ground without its moat, whose water lies below it. */
function outsideMoat(doc: VectorCityDocument, featureId: string, ground: VectorPolygon[]): VectorPolygon[] {
  const moat = doc.paths[`${featureId}:moat`];
  if (!moat) return ground;
  try {
    return regionBoolean(ground, [pathSurface(moat)], "difference");
  } catch {
    return ground;
  }
}

/**
 * Clip an integrated castle's ground rectangle to the town wall and castle curtain (plus any town-side castle moat),
 * so its moat margin does not protrude onto the field side of the town wall in 2D plan view.
 */
function integratedCastleGround(doc: VectorCityDocument, featureId: string, boundary: VectorPolygon): VectorPolygon[] {
  const townWall = doc.paths["auto-wall"],
    curtainPath = doc.paths[`${featureId}:curtain`],
    settings = doc.generation?.settings;
  if (!townWall || !curtainPath || !settings || pathIsClosed(curtainPath)) return [boundary];
  try {
    const fullCurtain: VectorPolygon = {
        outer: offsetRing(boundary.outer, -castleCurtainInset(doc, settings, true, boundary.outer)),
        holes: []
      },
      keep: VectorPolygon[] = [fullCurtain];
    const sampled = samplePath(townWall).map(s => s.point),
      wallRing = sampled.length > 1 && distance(sampled[0], sampled.at(-1)!) < 1e-6 ? sampled.slice(0, -1) : sampled;
    if (wallRing.length >= 3 && simpleContour(wallRing, true)) keep.push({ outer: wallRing, holes: [] });
    else if (!pathIsClosed(townWall) && doc.site?.domain.length) keep.push(...doc.site.domain);
    const moatPath = doc.paths[`${featureId}:moat`];
    if (moatPath) keep.push(pathSurface(moatPath));
    const clipped = regionBoolean([boundary], regionBoolean(keep, [], "union"), "intersection");
    return clipped.length ? clipped : [boundary];
  } catch {
    return [boundary];
  }
}
