import {
  type TownWallStyle,
  timberWallStyle,
  townWallStyle,
  townWallTowerPart
} from "@/buildings/fortifications/townWallStyle";
import { showCastleOf } from "@/buildings/fortresses/showCastles";
import { nearestOnPolyline, pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { GATE_TOWER_SCALE } from "@/city-editor/generators/passages";
import { CASTLE_FEATURE_ID, isCastlePostern } from "@/city-editor/generators/vector/generation/castleIds";
import { vectorCastleAssembly } from "@/city-editor/generators/vector/generation/castleKitAssembly";
import { castleCurtainInset } from "@/city-editor/generators/vector/generation/castleProfile";
import { WATER_GATE_SPAN_METERS, waterGateWorks } from "@/city-editor/generators/vector/generation/riverDefence";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { isRiverBridge } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion, regionProbe } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { wallTowerSpacingMeters } from "@/city-editor/generators/wallTowerSpacing";
import type { BridgeSite } from "@/city-editor/renderers/bridgeSites";
import {
  curtainTowersAlong,
  gateMassesAt,
  landmarkAssetStructures,
  wallBodyHeight,
  wallRunsWithOpenings,
  waterGateMassesAt
} from "@/city-editor/renderers/structureMassing";
import { resolveWallGeometry } from "@/city-editor/renderers/wallSvg";
import type { StructureMassing, StructureMaterial } from "@/city-editor/types/contracts/structureMassing";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { TownWallGate } from "@/city3d/three/townWallMeshes";
import type { TownWaterGate } from "@/city3d/three/townWaterGates";
import { drawnBridge } from "./bridgeSpan";
import { footprintGround, foundationUnder, steppedWallRun } from "./wallRelief";

/** Straightening tolerance: curved walls become short straight runs the straight-module masonry can follow. */
const WALL_STRAIGHTEN_METERS = 0.4;

/** Ramer-Douglas-Peucker; keeps both ends, so a closed ring keeps its seam. */
function straighten(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) return points;
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop()!;
    const a = points[lo],
      b = points[hi],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      len = Math.hypot(dx, dy);
    let far = -1,
      worst = tolerance;
    for (let i = lo + 1; i < hi; i++) {
      const p = points[i],
        d = len < 1e-9 ? Math.hypot(p[0] - a[0], p[1] - a[1]) : Math.abs(dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / len;
      if (d > worst) {
        worst = d;
        far = i;
      }
    }
    if (far < 0) continue;
    keep[far] = true;
    stack.push([lo, far], [far, hi]);
  }
  return points.filter((_, i) => keep[i]);
}

const unit = (v: Point): Point => {
  const n = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / n, v[1] / n];
};

/**
 * Walls, gates and bridges of a meshless city as the mesh editor's structure massing, so both editors draw them
 * with the same 3D parts. Each structure carries its owner (wall path or bridge id) for picking. Gates get their
 * flanking towers and lintel only: barbicans are a later option.
 */
export interface VectorStructureOwner {
  owner: string;
  kind: "wall" | "bridge" | "landmark";
  parts: StructureMassing[];
  material?: StructureMaterial;
  /** A timber wall's style (docs/plan/timber-town-walls.md); a stone wall's follows its towers or the period. */
  timberStyle?: TownWallStyle;
  gates?: TownWallGate[];
  waterGates?: TownWaterGate[];
  bridgeSite?: BridgeSite;
  /** On relief, the level the bridge's road meets its heads at: the modular bridge's banks stand there (P9j-4). */
  bridgeLevel?: number;
  /** A dry bridge's walking surface at its two ends, and the lowest ground under it. */
  dryBridge?: { deckMeters: [number, number]; lowestMeters: number };
}

/** A passage gate's floor on relief: level, at the ground under the gate's centre (natural relief §5.4). */
const gateFloor = (ground: (p: Point) => number, point: Point) => ground(point);

/**
 * Passage gates' floors, for the street levels (natural relief §5.4): the road through a gate meets its floor.
 * Empty without relief.
 */
export function vectorGateFloors(doc: VectorCityDocument): { point: Point; level: number; widthMeters: number }[] {
  const terrain = vectorTerrain(doc);
  if (!terrain.hasRelief) return [];
  const hidden = new Set(doc.environment?.hidden ?? []);
  const castleCurtainId = `${CASTLE_FEATURE_ID}:curtain`;
  let castleBase: number | undefined;
  return Object.values(doc.connections.gates).flatMap(g => {
    const wall = doc.paths[g.wallPathId];
    if (!wall || g.kind !== "passage" || hidden.has(wall.id)) return [];
    const point = evaluateAnchor(wall, g.anchor);
    if (wall.id === castleCurtainId && castleBase === undefined) {
      castleBase = vectorCastleAssembly(doc)?.baseMeters;
    }
    const level =
      wall.id === castleCurtainId && castleBase !== undefined ? castleBase : gateFloor(terrain.heightAt, point);
    return [{ point, level, widthMeters: g.widthMeters }];
  });
}

/**
 * A town wall's parts on relief (natural relief §5.4): the curtain's footing follows the ground and its walk is
 * stepped between towers; towers stand level on their highest ground, gates on their floor, each on a foundation
 * down to its lowest ground.
 */
function standOnRelief(
  parts: StructureMassing[],
  gates: { gate: { id: string; kind: string }; point: Point }[],
  ground: (p: Point) => number
) {
  const floors = new Map(gates.map(g => [g.gate.id, gateFloor(ground, g.point)]));
  const gateOf = (part: StructureMassing) => /^gate:(.*):(flank:[01]|lintel|grate|chain|pier:\d+)$/.exec(part.id)?.[1];
  const towers = parts.filter(p => p.kind === "tower" && p.footprint).map(p => polygonCentroid(p.footprint!));
  const out: StructureMassing[] = [];
  for (const part of parts) {
    const gate = gateOf(part),
      floor = gate !== undefined ? floors.get(gate) : undefined;
    if (part.centerline && part.kind === "wall") {
      const run = steppedWallRun(part, towers, ground);
      out.push(...run.parts);
      // A step in the walk is taken by a short, thicker pier of the same masonry (natural relief §5.4).
      for (const b of run.buttresses) {
        const half = (part.widthMeters ?? 2) * 0.7,
          line: Point[] = [
            [b.point[0] - b.tangent[0] * half, b.point[1] - b.tangent[1] * half],
            [b.point[0] + b.tangent[0] * half, b.point[1] + b.tangent[1] * half]
          ],
          base = line.map(p => ground(p) + part.baseElevationMeters);
        out.push({
          ...part,
          id: b.id,
          centerline: line,
          widthMeters: (part.widthMeters ?? 2) * 1.4,
          baseElevationsMeters: base,
          topElevationsMeters: line.map(() => b.top + 0.4)
        });
      }
    } else if (part.centerline) {
      // A gate's lintel spans the passage at its floor; other ribbons follow the ground.
      part.baseElevationsMeters = part.centerline.map(p => (floor ?? ground(p)) + part.baseElevationMeters);
      part.topElevationsMeters = part.baseElevationsMeters.map(base => base + part.heightMeters);
      out.push(part);
    } else if (part.footprint) {
      const { low, high } = footprintGround(part.footprint, ground);
      part.baseElevationMeters += floor ?? high;
      out.push(part);
      const foundation = foundationUnder(part, low);
      if (foundation) out.push(foundation);
    } else out.push(part);
  }
  // A tower or gate stands above the walk it meets.
  const walls = out.filter(p => p.kind === "wall" && p.centerline && p.topElevationsMeters);
  const raise = (part: StructureMassing, over: number) => {
    const ring = part.footprint!,
      centre = polygonCentroid(ring),
      radius = Math.max(...ring.map(p => Math.hypot(p[0] - centre[0], p[1] - centre[1]))) + 2;
    let top = -Infinity;
    for (const wall of walls)
      wall.centerline!.forEach((p, i) => {
        if (Math.hypot(p[0] - centre[0], p[1] - centre[1]) <= radius) top = Math.max(top, wall.topElevationsMeters![i]);
      });
    if (Number.isFinite(top)) part.heightMeters = Math.max(part.heightMeters, top + over - part.baseElevationMeters);
  };
  for (const part of out)
    if (part.footprint && !part.id.endsWith(":foundation") && part.kind === "tower" && part.id.startsWith("tower-"))
      raise(part, 2.5);
  // Both flanks of a gate keep one height: its gatehouse is drawn as one piece.
  for (const gate of floors.keys()) {
    const flanks = out.filter(p => p.footprint && /:flank:[01]$/.test(p.id) && gateOf(p) === gate);
    for (const flank of flanks) raise(flank, 1);
    const height = Math.max(...flanks.map(f => f.heightMeters));
    for (const flank of flanks) flank.heightMeters = height;
    // Over a river lying low between its banks the arch is built up to the wall walk beside it.
    const lintel = out.find(p => p.id === `gate:${gate}:lintel`);
    if (lintel?.topElevationsMeters && flanks.length && out.some(p => p.id === `gate:${gate}:grate`)) {
      const top = Math.min(...flanks.map(f => f.baseElevationMeters + f.heightMeters)) - 2.5;
      lintel.topElevationsMeters = lintel.topElevationsMeters.map(t => Math.max(t, top));
    }
  }
  parts.splice(0, parts.length, ...out);
}

export function vectorStructures(doc: VectorCityDocument): VectorStructureOwner[] {
  const terrain = vectorTerrain(doc),
    ground = (p: Point) => (terrain.hasRelief ? terrain.heightAt(p) : 0),
    waters = vectorWaterSurfaces(doc),
    water = [...waters.values()],
    defenseWalls = new Set(Object.values(doc.environment?.defenses ?? {}).flatMap(p => p.circuit.wallPathIds)),
    hidden = new Set(doc.environment?.hidden ?? []),
    probes = water.map(regionProbe),
    // Masonry standing in the water, or at its very edge, is founded on the bed.
    wet = (p: Point) => probes.some(probe => probe.contains(p) || probe.near(p, WATER_FOUNDATION_REACH_METERS)),
    out: VectorStructureOwner[] = [];
  for (const wall of Object.values(doc.paths)) {
    // Bastioned defences draw their own works.
    if (wall.role !== "wall" || defenseWalls.has(wall.id) || hidden.has(wall.id)) continue;
    let points = samplePath(wall).map(s => s.point);
    if (pathIsClosed(wall) && Math.hypot(points[0][0] - points.at(-1)![0], points[0][1] - points.at(-1)![1]) > 1e-6)
      points.push(points[0]);
    points = straighten(points, WALL_STRAIGHTEN_METERS);
    if (points.length < 2) continue;
    const widthMeters = wall.width.leftMeters + wall.width.rightMeters,
      feature = Object.values(doc.environment?.features ?? {}).find(f => f.pathIds.includes(wall.id)),
      generated =
        doc.generation?.pathRevisions[wall.id] !== undefined ? doc.generation.settings.wallMaterial : undefined,
      material: StructureMaterial =
        feature?.settings.culture === "timber" || (!feature && generated === "wood") ? "wood" : "stone",
      timberStyle =
        material === "wood"
          ? timberWallStyle(doc.urban?.report.targetPopulation || doc.context.targetPopulation || undefined)
          : undefined,
      // A plain palisade has neither walk nor towers.
      walkway = timberStyle === "timber-palisade" ? "none" : undefined,
      profile = resolveWallGeometry(widthMeters, material, walkway),
      height = wallBodyHeight(material, profile.hasWalkway),
      ring = { outer: points, holes: [] },
      inside = containsRegion([ring], doc.site?.center ?? [0, 0])
        ? (doc.site?.center ?? [0, 0])
        : polygonCentroid(points);
    const gates = Object.values(doc.connections.gates)
      // A castle's postern is a door in the castle's own curtain (`vectorCastleAssembly`), with no gatehouse.
      .filter(g => g.wallPathId === wall.id && !isCastlePostern(doc, g))
      .map(g => {
        const point = evaluateAnchor(wall, g.anchor),
          tangent = unit(evaluateAnchor(wall, g.anchor, true)),
          normal: Point = [-tangent[1], tangent[0]],
          inward: Point =
            (inside[0] - point[0]) * normal[0] + (inside[1] - point[1]) * normal[1] >= 0
              ? normal
              : [-normal[0], -normal[1]];
        return { gate: g, point, tangent, inward };
      });
    // Openings are cut at a vertex, so each gate centre becomes one.
    for (const { point } of gates) {
      const hit = nearestOnPolyline(point, points);
      points.splice(hit.segIndex + 1, 0, point);
    }
    const spacing = wallTowerSpacingMeters(doc.generation?.settings.wallTowerSpacingMeters);
    const parts: StructureMassing[] = [],
      gaps = gates.map(({ gate, point }) => ({
        index: points.findIndex(p => Math.hypot(p[0] - point[0], p[1] - point[1]) < 1e-9),
        half: gate.widthMeters / 2
      }));
    const towerPart = townWallTowerPart(
      timberStyle ?? townWallStyle(doc.context.historicalPeriod, doc.recipe?.seed ?? ""),
      doc.recipe?.seed ?? ""
    );
    if (towerPart || !timberStyle)
      curtainTowersAlong(
        {
          wallId: wall.id,
          points,
          material,
          widthMeters,
          height,
          spacing,
          part: towerPart ? { info: towerPart, inside } : undefined,
          // A curtain tower closer to a gate's flanking tower than half the usual gap between towers is left out,
          // so no row of towers crowds a gate.
          skip: p =>
            gates.some(
              g =>
                Math.hypot(g.point[0] - p[0], g.point[1] - p[1]) <
                Math.max(
                  widthMeters * 3,
                  g.gate.kind === "passage" || g.gate.kind === "water"
                    ? g.gate.widthMeters / 2 + widthMeters * GATE_TOWER_SCALE + widthMeters * 0.8 + spacing / 2
                    : 0
                )
            ) || containsRegion(water, p)
        },
        parts
      );
    // On level ground the river lies a metre under the land (`WATER_Y`).
    const waterOver = (p: Point) => (terrain.hasRelief ? (terrain.waterAt(p) ?? ground(p)) - ground(p) : -1);
    for (const g of gates) {
      const frame = {
        gateId: g.gate.id,
        point: g.point,
        tangent: g.tangent,
        inward: g.inward,
        material,
        wallWidth: widthMeters,
        wallHeight: height,
        opening: g.gate.widthMeters
      };
      if (g.gate.kind === "passage") gateMassesAt(parts, frame);
      else if (g.gate.kind === "water")
        waterGateMassesAt(parts, {
          ...frame,
          waterMeters: waterOver(g.point),
          works: waterGateWorks(doc, g.gate),
          maxSpanMeters: WATER_GATE_SPAN_METERS
        });
    }
    wallRunsWithOpenings(
      {
        wallId: wall.id,
        points,
        gaps,
        material,
        widthMeters,
        walkway,
        height,
        anchor: inside
      },
      parts
    );
    // A castle on the town wall draws its own curtain on the field side too (castle overhaul, 2026-11-27): the town
    // wall's stretch along it, and its towers there, give way, so the castle's walls and works stand there instead.
    const shared = sharedCastleCurtain(doc, wall.id);
    if (shared) {
      const kept = parts.flatMap(part => {
        if (part.centerline)
          return clipOutside(part.centerline, shared.exclusion).map((centerline, k) => ({
            ...part,
            id: k ? `${part.id}~${k}` : part.id,
            centerline: extendEndsToCurtain(centerline, shared.exclusion, shared.curtain)
          }));
        return part.footprint && pointInPolygon(polygonCentroid(part.footprint), shared.towerExclusion) ? [] : [part];
      });
      parts.splice(0, parts.length, ...kept);
    }
    if (terrain.hasRelief) standOnRelief(parts, gates, ground);
    else {
      for (const part of parts)
        if (part.centerline) part.baseElevationsMeters = part.centerline.map(() => part.baseElevationMeters);
      foundInWater(parts, wet);
    }
    out.push({
      owner: wall.id,
      kind: "wall",
      parts,
      material,
      ...(timberStyle ? { timberStyle } : {}),
      // Passage gates' crossings, for the mesh editor's BV gatehouse (P2d-2).
      gates: gates
        .filter(g => g.gate.kind === "passage")
        .map(g => ({ id: g.gate.id, frame: { point: g.point, tangent: g.tangent, inward: g.inward } })),
      waterGates: gates
        .filter(g => g.gate.kind === "water")
        .map(g => ({
          id: g.gate.id,
          frame: { point: g.point, tangent: g.tangent, inward: g.inward },
          openingMeters: g.gate.widthMeters,
          wallWidthMeters: widthMeters,
          wallHeightMeters: height,
          waterMeters: ground(g.point) + waterOver(g.point),
          works: waterGateWorks(doc, g.gate),
          maxSpanMeters: WATER_GATE_SPAN_METERS
        }))
    });
  }
  for (const bridge of Object.values(doc.connections.bridges)) {
    if (hidden.has(bridge.roadPathId)) continue;
    const dry = isRiverBridge(bridge) ? undefined : terrain.dryBridges.find(b => b.id === bridge.id);
    if (dry && !dry.clear) continue;
    const road = doc.paths[bridge.roadPathId],
      { from, to } = drawnBridge(doc, bridge, waters),
      level = terrain.hasRelief ? terrain.bridgeElevation(bridge.id) : 0;
    const width = road.width.leftMeters + road.width.rightMeters;
    out.push({
      owner: bridge.id,
      kind: "bridge",
      ...(terrain.hasRelief ? { bridgeLevel: level } : {}),
      ...(dry ? { dryBridge: { deckMeters: dry.deckMeters, lowestMeters: dry.lowestMeters } } : {}),
      // The mesh editor's modular bridge over the same deck line (P2d-3); the massing part is its fallback.
      bridgeSite: {
        id: bridge.id,
        name: bridge.id,
        points: [from, to],
        widthMeters: width,
        material: bridge.structure,
        skewDegrees: 0,
        openingMeters: 0,
        structureId: `bridge:${bridge.id}`
      },
      parts: [
        {
          id: `bridge:${bridge.id}`,
          kind: "bridge",
          material: bridge.structure === "timber" ? "wood" : "stone",
          centerline: [from, to],
          widthMeters: road.width.leftMeters + road.width.rightMeters,
          heightMeters: 0.55,
          baseElevationMeters: level + 0.4,
          roof: "none",
          parapet: "both",
          parapetMeters: 0.9,
          parapetWidthMeters: 0.35,
          spire: false
        }
      ]
    });
  }
  // Landmarks placed with the landmark tool (P9k-3) as the mesh editor's landmark massing; a BV landmark is its model.
  const placed = doc.environment?.placedLandmarks;
  for (const instance of Object.values(placed?.instances ?? {})) {
    const p = doc.placements[instance.placementId],
      asset = placed!.assets.find(a => a.id === instance.assetId && a.revision === instance.assetRevision);
    if (!p?.display || asset?.bvModel || showCastleOf(p.modelId)) continue;
    const parts = landmarkAssetStructures(`landmark:${p.id}`, asset?.name, p.display.footprint);
    if (terrain.hasRelief)
      for (const part of [...parts]) {
        // It stands level on its highest ground, on a foundation down to its lowest.
        const { low, high } = footprintGround(part.footprint!, ground);
        part.baseElevationMeters += high;
        const foundation = foundationUnder(part, low);
        if (foundation) parts.push(foundation);
      }
    out.push({ owner: p.id, kind: "landmark", parts });
  }
  return out;
}

/** How far beyond a castle's curtain line the town wall's stretch along it is taken away before extending the
 * remaining ends back onto the castle's curtain centreline so no gap opens at the junction. */
const SHARED_CURTAIN_MARGIN_METERS = 2.5;
/** How far beyond a castle's curtain line town-wall towers are omitted so they do not crowd the castle's walls or
 * junction towers. */
const SHARED_TOWER_MARGIN_METERS = 6;

/** Depth a wall standing in the water is founded to below the ground, under the flat site's water surface (1 m below
 * the ground) to its bed: a wall run out into a river (`riverBankWall`) does not float on it. */
const WATER_FOUNDATION_METERS = 3;
/** Masonry this near the water is founded as in it: the bank's skirt falls away there. */
const WATER_FOUNDATION_REACH_METERS = 1;
/** Step at which a wall run is resampled where it goes into the water. */
const WATER_FOUNDATION_STEP_METERS = 1;

/**
 * On a flat site, a town wall's parts that stand in the water are carried down to its bed: a curtain's footing drops
 * where it leaves the bank (its walk stays level), and a tower in the water stands on a footing as deep.
 */
function foundInWater(parts: StructureMassing[], wet: (p: Point) => boolean): void {
  for (const part of parts) {
    // A water gate's arch, grate, piers and chain are laid at their own heights over the water.
    if (part.kind === "gate" && part.centerline) continue;
    if (part.centerline && part.baseElevationsMeters) {
      const line = part.centerline,
        base = part.baseElevationMeters;
      if (!line.some(wet)) continue;
      // Where the run goes into the water it is sampled finely, so the footing drops at the bank and not along the run.
      const points: Point[] = [line[0]];
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1],
          b = line[i];
        if (wet(a) !== wet(b)) {
          const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / WATER_FOUNDATION_STEP_METERS);
          for (let k = 1; k < n; k++) points.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
        }
        points.push(b);
      }
      part.centerline = points;
      part.ribbonOffsets = undefined;
      part.baseElevationsMeters = points.map(p => (wet(p) ? base - WATER_FOUNDATION_METERS : base));
      part.topElevationsMeters = points.map(() => base + part.heightMeters);
    } else if (part.footprint && !part.centerline && part.footprint.some(wet)) {
      part.baseElevationMeters -= WATER_FOUNDATION_METERS;
      part.heightMeters += WATER_FOUNDATION_METERS;
    }
  }
}

/**
 * The curtain a castle on the town wall shares with `wallId` (castle overhaul §4.2): the castle's curtain centreline,
 * widened to remove the shared town-wall stretch and further widened to keep town towers clear of the castle's walls.
 */
function sharedCastleCurtain(
  doc: VectorCityDocument,
  wallId: string
): { curtain: Point[]; exclusion: Point[]; towerExclusion: Point[] } | undefined {
  const feature = doc.environment?.features[CASTLE_FEATURE_ID],
    curtainPath = doc.paths[`${CASTLE_FEATURE_ID}:curtain`],
    settings = doc.generation?.settings;
  if (!feature || !curtainPath || !settings || pathIsClosed(curtainPath) || feature.pathIds.includes(wallId))
    return undefined;
  try {
    const site = feature.boundary.outer,
      curtain = offsetRing(site, -castleCurtainInset(doc, settings, true, site));
    return {
      curtain,
      exclusion: offsetRing(curtain, SHARED_CURTAIN_MARGIN_METERS),
      towerExclusion: offsetRing(curtain, SHARED_TOWER_MARGIN_METERS)
    };
  } catch {
    return undefined;
  }
}

/** Distance from `p` to the boundary of `polygon`. */
function distanceToRing(p: Point, polygon: Point[]): number {
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i],
      b = polygon[(i + 1) % polygon.length],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      d2 = dx * dx + dy * dy,
      t = d2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / d2)) : 0;
    best = Math.min(best, Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]));
  }
  return best;
}

/** First forward intersection of the ray `origin + t * dir` (`t > 0`) with `polygon`, up to `maxReach`. */
function rayRingHit(origin: Point, dir: Point, polygon: Point[], maxReach: number): Point | undefined {
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const c = polygon[i],
      d = polygon[(i + 1) % polygon.length],
      q: Point = [d[0] - c[0], d[1] - c[1]],
      den = dir[0] * q[1] - dir[1] * q[0];
    if (Math.abs(den) < 1e-12) continue;
    const t = ((c[0] - origin[0]) * q[1] - (c[1] - origin[1]) * q[0]) / den,
      u = ((c[0] - origin[0]) * dir[1] - (c[1] - origin[1]) * dir[0]) / den;
    if (t > 0 && t <= maxReach && u >= -1e-6 && u <= 1 + 1e-6 && t < best) best = t;
  }
  return Number.isFinite(best) ? [origin[0] + dir[0] * best, origin[1] + dir[1] * best] : undefined;
}

/**
 * Extends any end of a clipped town-wall run that sits on the exclusion boundary straight onto the castle's curtain
 * centreline so the town wall embeds cleanly into the castle curtain or junction tower even at oblique angles.
 */
function extendEndsToCurtain(line: Point[], exclusion: Point[], curtain: Point[]): Point[] {
  if (line.length < 2) return line;
  const out = [...line],
    maxReach = SHARED_CURTAIN_MARGIN_METERS * 3;
  const extendEnd = (endIndex: number, neighborIndex: number) => {
    const end = line[endIndex],
      neighbor = line[neighborIndex];
    if (distanceToRing(end, exclusion) > 0.1) return;
    // Skip grazing runs whose neighbour also sits on the exclusion boundary.
    if (distanceToRing(neighbor, exclusion) <= 0.1) return;
    const len = Math.hypot(end[0] - neighbor[0], end[1] - neighbor[1]);
    if (len < 1e-6) return;
    const dir: Point = [(end[0] - neighbor[0]) / len, (end[1] - neighbor[1]) / len],
      hit = rayRingHit(end, dir, curtain, maxReach);
    if (!hit) return;
    const mid: Point = [(hit[0] + neighbor[0]) / 2, (hit[1] + neighbor[1]) / 2];
    if (distanceToRing(mid, curtain) < 1) return;
    out[endIndex] = hit;
  };
  extendEnd(0, 1);
  extendEnd(line.length - 1, line.length - 2);
  return out;
}

/** The runs of a polyline outside a polygon, cut exactly where it crosses the polygon's edges. */
function clipOutside(line: Point[], polygon: Point[]): Point[][] {
  const runs: Point[][] = [];
  let run: Point[] = [];
  const flush = () => {
    if (run.length >= 2 && run.some((p, i) => i && Math.hypot(p[0] - run[i - 1][0], p[1] - run[i - 1][1]) > 0.05))
      runs.push(run);
    run = [];
  };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      ts = [0, 1];
    for (let k = 0; k < polygon.length; k++) {
      const c = polygon[k],
        d = polygon[(k + 1) % polygon.length],
        r: Point = [b[0] - a[0], b[1] - a[1]],
        q: Point = [d[0] - c[0], d[1] - c[1]],
        den = r[0] * q[1] - r[1] * q[0];
      if (Math.abs(den) < 1e-12) continue;
      const t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den,
        u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
    }
    ts.sort((x, y) => x - y);
    const at = (t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (let k = 1; k < ts.length; k++) {
      const from = at(ts[k - 1]),
        to = at(ts[k]),
        mid = at((ts[k - 1] + ts[k]) / 2);
      if (pointInPolygon(mid, polygon)) {
        flush();
        continue;
      }
      if (!run.length) run.push(from);
      run.push(to);
    }
  }
  flush();
  return runs;
}
