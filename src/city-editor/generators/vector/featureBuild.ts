import * as THREE from "three";
import { packedMarketPitch } from "@/buildings/medieval/marketPresentation";
import { placeableObject } from "@/buildings/placeableObjects";
import { placementDefinition, placementFootprint } from "@/buildings/placementModels";
import { nearestOnPolyline, polygonCentroid } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorFeature, VectorFeatureKind } from "@/city-editor/types/vector/environment";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { historicalPeriodIndex } from "@/types/historicalPeriod";
import { connectVectorAnchors, createVectorGate, networkId, rebuildRoadGraph } from "./editing/network";
import { curveSource } from "./editing/paths";
import { featureReservations } from "./environmentState";
import { TOWN_MOAT_ID } from "./generation/townMoat";
import { evaluateAnchor } from "./geometry/curves";
import { nearestRoadAnchor } from "./geometry/network";
import { containsRegion, regionArea, regionsExceed, regionsOverlap } from "./geometry/regions";
import { offsetRing } from "./geometry/routing";
import { samplePath } from "./geometry/sampling";
import { pathSurface } from "./geometry/surfaces";
import { allVectorWater } from "./geometry/water";
import { vectorOccupiedSites } from "./occupancy";
import { assertVectorDocument } from "./validation/document";

export interface VectorFeatureDraft {
  modelId?: string;
  kind: VectorFeatureKind;
  boundary: VectorPolygon;
  roadId: string;
  riverId?: string;
  density: number;
  heightMeters: number;
  activity: "market-day" | "closed";
  culture: "stone" | "timber";
  moatWidthMeters: number;
  /** A castle on the town wall (castle overhaul §4.2): its own curtain is this open line on the town side, the
   * town wall `sharedWallId` being its curtain on the field side. No moat is dug round it. */
  integrated?: { curtain: Point[]; sharedWallId: string; moat?: Point[] };
  /** How far a castle's curtain stands inside its boundary: 8 m unless its works need more (a bastioned citadel). */
  curtainInsetMeters?: number;
  /** The curtain's ring where it is not the precinct inset by `curtainInsetMeters` (a stepped castle's tiers' floors,
   * docs/plan/ce-meshless-fort-stepped-castle.md §6.3). */
  curtainRing?: Point[];
  /** A castle's gate opens on its curtain nearest this point (the middle of the side facing its road). */
  gateNear?: Point;
  /** The road is joined where it passes nearest this point (a castle apart: its nearest stretch outside the town). */
  accessNear?: Point;
  /** The line of a castle's approach from its gate to its road, where it is not the straight one (a winding ascent). */
  approachVia?: (start: Point, target: Point) => Point[];
}

const overlap = (a: VectorPolygon[], b: VectorPolygon[]) => regionsOverlap(a, b, 1e-5);
/** Where segment a–b crosses segment c–d, if it does. */
function segmentCrossing(a: Point, b: Point, c: Point, d: Point): Point | undefined {
  const r: Point = [b[0] - a[0], b[1] - a[1]],
    q: Point = [d[0] - c[0], d[1] - c[1]],
    den = r[0] * q[1] - r[1] * q[0];
  if (Math.abs(den) < 1e-12) return undefined;
  const t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den,
    u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + r[0] * t, a[1] + r[1] * t] : undefined;
}
function box(center: Point, w: number, h: number, angle = 0): VectorPolygon {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return {
    outer: [
      [-w / 2, -h / 2],
      [w / 2, -h / 2],
      [w / 2, h / 2],
      [-w / 2, h / 2]
    ].map(([x, y]) => [center[0] + x * c - y * s, center[1] + x * s + y * c] as Point),
    holes: []
  };
}
function circle(center: Point, r: number, n = 8): VectorPolygon {
  return {
    outer: Array.from(
      { length: n },
      (_, i) =>
        [center[0] + Math.cos((i * Math.PI * 2) / n) * r, center[1] + Math.sin((i * Math.PI * 2) / n) * r] as Point
    ),
    holes: []
  };
}
/**
 * A castle's or bastion's plain works on its curtain `ring`: a keep in the middle of its boundary and a tower (a
 * bastion's diamond) on each corner. A castle's style replaces them where it draws its own (`raiseVectorCastle`).
 */
export function plainDefensePieces(
  boundary: VectorPolygon,
  ring: Point[],
  kind: "castle" | "bastion",
  heightMeters: number,
  culture: "stone" | "timber"
): { polygon: VectorPolygon; heightMeters: number; color: string }[] {
  const side = Math.sqrt(regionArea(boundary)) * 0.22;
  return [
    {
      polygon: box(polygonCentroid(boundary.outer), side, side),
      heightMeters,
      color: culture === "stone" ? "#8e887e" : "#8c684b"
    },
    ...ring.map(corner => ({
      polygon: kind === "bastion" ? box(corner, 7, 7, Math.PI / 4) : circle(corner, 3.2),
      heightMeters: heightMeters * 0.65,
      color: "#8e887e"
    }))
  ];
}
/** The feature geometry on a document with no urban result to strip (generation, P4e). Builds a reviewable candidate. Geometry and activity are persisted rather than drawn procedurally later. */
export function buildVectorFeature(
  input: VectorCityDocument,
  draft: VectorFeatureDraft,
  requestedId?: string
): VectorCityDocument {
  assertVectorDocument(input);
  if (
    draft.kind === "bastion" &&
    historicalPeriodIndex(input.context.historicalPeriod) < historicalPeriodIndex("ageOfExploration")
  )
    throw Error("feature-period");
  let doc = structuredClone(input);
  const road = doc.paths[draft.roadId];
  if (road?.role !== "road") throw Error("feature-road-required");
  if (road.origin === "automatic") road.origin = "manual";
  if (requestedId && doc.environment?.features[requestedId]) throw Error("feature-id");
  const center = polygonCentroid(draft.boundary.outer),
    access = nearestRoadAnchor(road, draft.accessNear ?? center),
    target = evaluateAnchor(road, access);
  if (containsRegion([draft.boundary], target)) throw Error("feature-road-inside");
  const entrance = nearestOnPolyline(target, [...draft.boundary.outer, draft.boundary.outer[0]]).point;
  const id = requestedId ?? networkId(doc.environment?.features ?? {}, "feature"),
    connector: Point[] = [entrance, target];
  const f: VectorFeature = {
    id,
    kind: draft.kind,
    boundary: structuredClone(draft.boundary),
    access,
    entrance,
    connector,
    pathIds: [],
    placementIds: [],
    pieces: [],
    settings: {
      density: draft.density,
      heightMeters: draft.heightMeters,
      activity: draft.activity,
      culture: draft.culture,
      moatWidthMeters: draft.moatWidthMeters
    },
    editPolicy: "editable"
  };
  const obstacles = [
    ...featureReservations(doc),
    ...vectorOccupiedSites(doc, "site"),
    ...Object.values(doc.paths)
      .filter(
        p =>
          (p.role === "wall" && p.id !== draft.integrated?.sharedWallId) ||
          (p.role === "road" && (p.origin !== "automatic" || p.editPolicy === "fixed"))
      )
      .map(pathSurface)
  ];
  if (overlap([f.boundary], obstacles)) throw Error("feature-occupied");
  const waters = allVectorWater(doc),
    dryWaters =
      draft.integrated && doc.paths[TOWN_MOAT_ID]
        ? allVectorWater({
            ...doc,
            paths: Object.fromEntries(Object.entries(doc.paths).filter(([pathId]) => pathId !== TOWN_MOAT_ID))
          })
        : waters;
  if (overlap([f.boundary], dryWaters)) throw Error("feature-dry-site-required");
  const addPath = (name: string, role: VectorPath["role"], points: Point[], half: number, closed = false) => {
    const pathId = `${id}:${name}`;
    doc.paths[pathId] = {
      id: pathId,
      revision: 0,
      role,
      origin: "manual",
      editPolicy: "editable",
      source: curveSource(points, "polyline", closed),
      width: { leftMeters: half, rightMeters: half, stations: [] }
    };
    f.pathIds.push(pathId);
    return doc.paths[pathId];
  };
  const addPiece = (
    role: VectorFeature["pieces"][number]["role"],
    polygon: VectorPolygon,
    height: number,
    color: string
  ) => {
    if (role !== "ship" && regionsExceed([polygon], [f.boundary], 1e-5)) return;
    f.pieces.push({ id: `${id}:piece:${f.pieces.length + 1}`, role, polygon, heightMeters: height, color });
  };
  let approachStart = entrance;
  if (draft.kind === "castle" || draft.kind === "bastion") {
    const inset = Math.max(draft.curtainInsetMeters ?? 8, draft.moatWidthMeters + 6),
      ring = draft.curtainRing ?? offsetRing(f.boundary.outer, -inset);
    if (
      ring.length < 3 ||
      Math.abs(regionArea({ outer: ring, holes: [] })) < 60 ||
      !ring.every(p => containsRegion([f.boundary], p))
    )
      throw Error("feature-defense-space");
    // Integrated castles may share an outer moat margin with the town moat, but the curtain enclosure itself must stay dry.
    if (
      draft.integrated &&
      doc.paths[TOWN_MOAT_ID] &&
      overlap([{ outer: ring, holes: [] }], [pathSurface(doc.paths[TOWN_MOAT_ID])])
    )
      throw Error("feature-dry-site-required");
    if (draft.integrated && draft.moatWidthMeters > 0 && !draft.integrated.moat) throw Error("feature-moat-integrated");
    const wall = draft.integrated
        ? addPath("curtain", "wall", draft.integrated.curtain, 1.2, false)
        : addPath("curtain", "wall", ring, 1.2, true),
      wallAnchor = castleGateAnchor(wall, draft.gateNear ?? target);
    approachStart = evaluateAnchor(wall, wallAnchor);
    for (const piece of plainDefensePieces(f.boundary, ring, draft.kind, draft.heightMeters, draft.culture))
      addPiece("structure", piece.polygon, piece.heightMeters, piece.color);
    const outward = wallOutwardNormal(wall, wallAnchor, polygonCentroid(ring)),
      approachPoints =
        draft.approachVia?.(approachStart, target) ??
        squaredCastleApproach(approachStart, target, outward, Math.max(inset + 1, 9)),
      approach = addPath("approach", "road", approachPoints, 2);
    rebuildRoadGraph(doc);
    doc = createVectorGate(doc, wallAnchor, { pathId: approach.id, segmentId: "segment:0", t: 0 }, 4.5, "passage");
    if (draft.moatWidthMeters > 0) {
      // A castle on the town wall digs its moat along its town side only, ends short of the town wall.
      const moat = draft.integrated?.moat
        ? addPath("moat", "river", draft.integrated.moat, draft.moatWidthMeters / 2, false)
        : addPath(
            "moat",
            "river",
            offsetRing(f.boundary.outer, -(2 + draft.moatWidthMeters / 2)),
            draft.moatWidthMeters / 2,
            true
          );
      // Where the approach crosses the moat: find the crossing along the approach segments so a squared approach
      // crosses the moat on its first straight leg.
      const course = samplePath(moat).map(q => q.point),
        segments =
          approach.source.kind === "curve"
            ? approach.source.segments
            : [{ id: "segment:0", from: approachStart, to: target }];
      let crossingSeg = segments[0],
        hit: Point | undefined;
      for (const seg of segments) {
        const found = course
          .slice(1)
          .map((b, i) => segmentCrossing(seg.from, seg.to, course[i], b))
          .find((p): p is Point => !!p);
        if (found) {
          crossingSeg = seg;
          hit = found;
          break;
        }
      }
      const anchor = nearestRoadAnchor(moat, hit ?? target),
        crossing = evaluateAnchor(moat, anchor),
        dx = crossingSeg.to[0] - crossingSeg.from[0],
        dy = crossingSeg.to[1] - crossingSeg.from[1],
        length = Math.hypot(dx, dy),
        t = ((crossing[0] - crossingSeg.from[0]) * dx + (crossing[1] - crossingSeg.from[1]) * dy) / (length * length),
        dt = (draft.moatWidthMeters / 2 + 2) / length;
      if (t - dt <= 0 || t + dt >= 1) throw Error("feature-moat-landing");
      const bridgeId = networkId(doc.connections.bridges, "bridge");
      doc.connections.bridges[bridgeId] = {
        id: bridgeId,
        roadPathId: approach.id,
        riverAnchor: anchor,
        from: { pathId: approach.id, segmentId: crossingSeg.id, t: t - dt },
        to: { pathId: approach.id, segmentId: crossingSeg.id, t: t + dt },
        structure: draft.culture === "stone" ? "stone" : "timber",
        dryLandingMeters: 1,
        editPolicy: "editable"
      };
    }
  } else addPath("approach", "road", connector, 1.2);
  const approach = doc.paths[f.pathIds.find(id => id.endsWith(":approach"))!];
  const end = approach.source.kind === "curve" ? approach.source.segments.length - 1 : 0;
  doc = connectVectorAnchors(doc, { pathId: approach.id, segmentId: `segment:${end}`, t: 1 }, access);
  // connectVectorAnchors clones the document; insert subsequent paths only before this call.
  const approachSurface = pathSurface(doc.paths[approach.id]);
  if (overlap([approachSurface], waters)) throw Error("feature-access-water");
  if (
    overlap(
      [approachSurface],
      Object.values(input.paths)
        .filter(p => p.role === "wall")
        .map(pathSurface)
    )
  )
    throw Error("feature-access-wall");
  const xs = f.boundary.outer.map(p => p[0]),
    ys = f.boundary.outer.map(p => p[1]),
    minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys);
  if (draft.kind === "harbor") {
    const river = doc.paths[draft.riverId ?? ""];
    if (river?.role !== "river") throw Error("feature-river-required");
    f.waterAnchor = nearestRoadAnchor(river, center);
    const water = evaluateAnchor(river, f.waterAnchor),
      bank = nearestOnPolyline(center, [...pathSurface(river).outer, pathSurface(river).outer[0]]).point;
    if (Math.hypot(bank[0] - center[0], bank[1] - center[1]) > Math.sqrt(regionArea(f.boundary)) * 2)
      throw Error("feature-harbor-bank");
    const shore = nearestOnPolyline(bank, [...f.boundary.outer, f.boundary.outer[0]]).point;
    if (Math.hypot(shore[0] - bank[0], shore[1] - bank[1]) > 3) throw Error("feature-quay-gap");
    const inward: Point = [center[0] - shore[0], center[1] - shore[1]],
      length = Math.hypot(...inward),
      normal: Point = [inward[0] / length, inward[1] / length];
    const quay = box(
        [shore[0] + normal[0] * 2.1, shore[1] + normal[1] * 2.1],
        12,
        4,
        Math.atan2(normal[1], normal[0]) + Math.PI / 2
      ),
      ship = circle(water, Math.min(3, river.width.leftMeters * 0.6), 6);
    if (!containsRegion(waters, water) || !ship.outer.every(p => containsRegion(waters, p)))
      throw Error("feature-ship-water");
    addPiece("quay", quay, 1, "#a49b88");
    if (!f.pieces.some(p => p.role === "quay")) throw Error("feature-quay-space");
    const service = addPath(
      "quay-access",
      "road",
      [entrance, [shore[0] + normal[0] * 4.3, shore[1] + normal[1] * 4.3]],
      1.5
    );
    doc = connectVectorAnchors(
      doc,
      { pathId: service.id, segmentId: "segment:0", t: 0 },
      { pathId: approach.id, segmentId: "segment:0", t: 0 }
    );
    addPiece("ship", ship, 2.5, "#795b3e");
    addPiece("cargo", box(center, 4, 4), 2, "#9c784a");
  } else if (draft.kind === "temple") {
    addPiece(
      "structure",
      box(center, Math.min(18, (maxX - minX) * 0.5), Math.min(30, (maxY - minY) * 0.6)),
      draft.heightMeters,
      "#b5aa98"
    );
    addPiece("structure", box([center[0], center[1] + (maxY - minY) * 0.2], 5, 5), draft.heightMeters * 1.4, "#8b847c");
  }
  if (draft.density > 0) {
    const pitch = draft.kind === "forest" ? 7 : draft.kind === "market" ? 7 : draft.kind === "cemetery" ? 4 : 10;
    let index = 0;
    for (let y = minY + pitch / 2; y < maxY; y += pitch)
      for (let x = minX + pitch / 2; x < maxX; x += pitch) {
        if (++index > 4096) throw Error("feature-density-budget");
        const p: Point = [x, y];
        if (!containsRegion([f.boundary], p) || containsRegion([approachSurface], p)) continue;
        const random = ((Math.imul(index, 2654435761) >>> 0) % 1000) / 1000;
        if (random > draft.density) continue;
        if (draft.kind === "forest" || draft.kind === "park")
          addPiece(
            "vegetation",
            circle(p, draft.kind === "forest" ? 2.5 : 1.8, 6),
            draft.kind === "forest" ? 8 : 4,
            "#4f754c"
          );
        if (draft.kind === "farm")
          addPiece("ground", box(p, pitch - 1, pitch - 1), 0.08, index % 2 ? "#b0a45d" : "#b7ae71");
        if (draft.kind === "cemetery") addPiece("structure", box(p, 1, 2), 0.8, "#9c9b90");
        if (draft.kind === "market")
          addPiece("stall", box(p, 3, 3), draft.activity === "market-day" ? 3 : 1.2, index % 2 ? "#b07a54" : "#c8a060");
      }
  }
  if (draft.modelId) {
    const definition =
        placementDefinition(draft.modelId, "low", undefined, { activity: draft.activity }) ??
        (packedMarketPitch(draft.modelId, draft.activity) ? placementDefinition(draft.modelId, "low") : null) ??
        placeableObject(draft.modelId),
      footprint = placementFootprint(draft.modelId, "low");
    if (!definition || !footprint) throw Error("feature-model");
    const angle = Math.atan2(target[1] - center[1], target[0] - center[0]) + Math.PI / 2,
      c = Math.cos(angle),
      s = Math.sin(angle);
    const outer: Point[] = [
      [-footprint.halfX, -footprint.halfZ],
      [footprint.halfX, -footprint.halfZ],
      [footprint.halfX, footprint.halfZ],
      [-footprint.halfX, footprint.halfZ]
    ].map(([x, z]) => [center[0] + x * c + z * s, center[1] + x * s - z * c]);
    if (regionsExceed([{ outer, holes: [] }], [f.boundary], 1e-5)) throw Error("feature-model-space");
    const model = definition.create();
    let height = 0;
    try {
      const bounds = new THREE.Box3().setFromObject(model.group, true);
      height = bounds.max.y - bounds.min.y;
    } finally {
      model.dispose();
    }
    if (height > draft.heightMeters) throw Error("feature-model-height");
    const placementId = `${id}:asset`;
    doc.placements[placementId] = {
      id: placementId,
      modelId: draft.modelId,
      position: center,
      facingDegrees: ((((angle * 180) / Math.PI) % 360) + 360) % 360,
      origin: "manual",
      editPolicy: "editable",
      site: { outer, holes: [] },
      accesses: [access],
      display: {
        kind: "facility",
        heightMeters: height,
        footprint: [{ outer, holes: [] }],
        provenance: "copied",
        note: "Authored BV asset at metre scale, reserved within an accessible vector feature."
      },
      appearance: { quality: "low", activity: draft.activity }
    };
    f.placementIds.push(placementId);
    f.pieces = f.pieces.filter(
      p => !["structure", "stall"].includes(p.role) || !overlap([p.polygon], [{ outer, holes: [] }])
    );
  }
  doc.environment ??= { features: {}, hidden: [] };
  doc.environment.features[id] = f;
  doc.revision++;
  assertVectorDocument(doc);
  return doc;
}
/** Rebuild an explicitly edited feature while preserving unrelated manual geometry. */

/** Minimum clearance between a castle gate centre and a curtain corner or open end, so the gatehouse and flanking
 * towers sit cleanly on one straight side instead of straddling a corner. */
const GATE_CORNER_CLEARANCE_METERS = 9;

/**
 * Nearest point on a castle curtain to `towards`, clamped away from every segment's corners (and open curtain ends)
 * so the gate never lands on a corner vertex where the perpendicular wall would block its passage.
 */
function castleGateAnchor(wall: VectorPath, towards: Point): CurveAnchor {
  if (wall.source.kind !== "curve" || !wall.source.segments.length) return nearestRoadAnchor(wall, towards);
  let best: { anchor: CurveAnchor; dist: number } | undefined;
  for (const seg of wall.source.segments) {
    const a = seg.from,
      b = seg.to,
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const margin = Math.min(GATE_CORNER_CLEARANCE_METERS, len * 0.35),
      lo = margin / len,
      hi = 1 - lo,
      raw = ((towards[0] - a[0]) * dx + (towards[1] - a[1]) * dy) / (len * len),
      t = Math.max(lo, Math.min(hi, raw)),
      p: Point = [a[0] + dx * t, a[1] + dy * t],
      dist = Math.hypot(p[0] - towards[0], p[1] - towards[1]);
    if (!best || dist < best.dist) best = { anchor: { pathId: wall.id, segmentId: seg.id, t }, dist };
  }
  return best?.anchor ?? nearestRoadAnchor(wall, towards);
}

/** Outward unit normal of `wall` at `anchor`, pointing away from `inside`. */
function wallOutwardNormal(wall: VectorPath, anchor: CurveAnchor, inside: Point): Point | undefined {
  const tangent = evaluateAnchor(wall, anchor, true),
    len = Math.hypot(tangent[0], tangent[1]);
  if (len < 1e-6) return undefined;
  const p = evaluateAnchor(wall, anchor),
    n: Point = [-tangent[1] / len, tangent[0] / len];
  return (p[0] - inside[0]) * n[0] + (p[1] - inside[1]) * n[1] >= 0 ? n : [-n[0], -n[1]];
}

/**
 * Straightens the castle approach as it leaves the gate: it steps square out of the curtain across the gatehouse and
 * any moat before turning towards the road target, so the lane passes cleanly between the flanking towers.
 */
function squaredCastleApproach(start: Point, target: Point, outward: Point | undefined, clearMeters: number): Point[] {
  if (!outward) return [start, target];
  const dx = target[0] - start[0],
    dy = target[1] - start[1],
    dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return [start, target];
  const forward = dx * outward[0] + dy * outward[1],
    lateral = Math.abs(-dx * outward[1] + dy * outward[0]);
  if (lateral < 1 || forward <= 2) return [start, target];
  const step = Math.min(clearMeters, dist * 0.65);
  if (step < 3) return [start, target];
  const front: Point = [start[0] + outward[0] * step, start[1] + outward[1] * step];
  if (Math.hypot(target[0] - front[0], target[1] - front[1]) < 2) return [start, target];
  return [start, front, target];
}
