import { landingPlatforms, steppedFlights } from "@/city-editor/generators/freeform/wayTerrain";
import { nearestOnPolyline, pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { gradeRoads } from "@/city-editor/generators/roadGrading";
import { fieldFromParts } from "@/city-editor/generators/terrainField/conform";
import { corridorGround, corridorStation, corridorWaterAt } from "@/city-editor/generators/terrainField/corridor";
import { sampleField } from "@/city-editor/generators/terrainField/sample";
import { evaluateTerrainFeatures, resolveTerrainFeatures } from "@/city-editor/generators/terrainModel";
import type { Point } from "@/city-editor/types/primitives";
import type { TerrainFeature, TerrainRiverCorridor } from "@/city-editor/types/terrain";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { SEA_LEVEL_METERS, SHORE_FREEBOARD_METERS, type StandingWater, vectorCoast } from "./coast";
import { evaluateAnchor, pathIsClosed } from "./geometry/curves";
import { bridgeGeometry, isRiverBridge } from "./geometry/network";
import { sampledWidth, samplePath } from "./geometry/sampling";
import { vectorWaterSurfaces } from "./geometry/water";
import { earthworkHeight, heldRoadLevel, naturalReliefHeight, reliefHeightFunction } from "./relief";
import { rockMassHeight } from "./terrain/rockMass";

/** Rise from the street into a house: one step (§5.1). */
export const ENTRANCE_STEP_METERS = 0.15;
/** How deep a building's uphill side may sink into the slope (§5.1). */
/** Ground standing before a house's front over its floor, where its street is cut into the slope (§5.2.2). */
export const FRONT_CUT_MAX_METERS = 1;
export const EMBED_MAX_METERS = 1.8;
/** A downhill plinth taller than this holds an undercroft storey (§5.1). */
export const PLINTH_MAX_METERS = 1.2;
/** Most a house may stand above its lowest ground, undercroft included (§5.1). */
export const EXPOSURE_MAX_METERS = 3.5;
/** A castle, church or religious house may stand this high on its downhill side (§5.1). */
export const LANDMARK_EXPOSURE_MAX_METERS = 7;
/** Ground steeper than this under a footprint is not built on (§5.1). */
export const UNBUILDABLE_GROUND_SLOPE = 0.35;

/** A dry bridge stands at least this high over the ground below it: its parts' least height. */
export const DRY_BRIDGE_CLEARANCE_METERS = 2;
/** A dry bridge as the ground lies under it now (docs/plan/ce-meshless-dry-bridge.md §3, §4). */
export interface VectorDryBridge {
  id: string;
  roadPathId: string;
  from: Point;
  to: Point;
  /** The walking surface at `from` and `to`. */
  deckMeters: [number, number];
  /** The lowest ground under the deck: its piers stand on it. */
  lowestMeters: number;
  /** Half the deck's width. */
  width: number;
  /** Whether the ground lies low enough for it; one that does not is not drawn (`dry-bridge-low`). */
  clear: boolean;
}

/** How far the bank's edge stands above the water on natural relief. */
export const RIVER_BANK_FREEBOARD_METERS = 0.3;
/** A town's sea and lakes on natural relief, with its harbour's quays as shore. */
function standingWater(doc: VectorCityDocument, naturalAt: (p: Point) => number) {
  const relief = doc.environment?.relief;
  const heightmapShore = relief?.shoreMode === "heightmap-level";
  const bodies: StandingWater[] = (doc.site?.water ?? [])
    .filter(w => !w.riverPathId)
    .map(w => ({
      // The sea and a lake lie where their lowest shore within the map meets them: the land is not cut down to a
      // fixed sea level, which would leave a steep shore through the town (P8i-2). In `heightmap-level` mode, the
      // heightmap already holds the water surface elevation.
      level:
        heightmapShore && relief?.waterLevels?.[w.id] !== undefined
          ? relief.waterLevels[w.id]
          : shoreLevel(doc, w.polygons, naturalAt) - SHORE_FREEBOARD_METERS,
      polygons: w.polygons
    }));
  if (!bodies.length) return undefined;
  const harbor = doc.environment?.harbor,
    on = harbor
      ? bodies.findIndex(b =>
          harbor.navigation.depths.some(d =>
            b.polygons.some(g => d.polygon.outer.some(v => pointInPolygon(v, g.outer)))
          )
        )
      : -1,
    pads = on >= 0 ? harborPads(doc) : [];
  return {
    // Quays and yards are ground; a pier is a deck on piles over the water.
    coast: vectorCoast(
      bodies,
      pads.filter(p => p.ground).map(p => p.polygon),
      { easeLand: !heightmapShore }
    ),
    // The harbour's quays stand at its shore's level.
    quays: pads.map(p => ({ ...p, level: bodies[on].level + SHORE_FREEBOARD_METERS }))
  };
}
interface HarborPad {
  polygon: VectorPolygon;
  /** A quay or yard is level ground; a pier is a deck over the water. */
  ground: boolean;
}
/** A harbour's quays, yards and piers, level at the water's edge (§5.6). */
const harborPads = (doc: VectorCityDocument): HarborPad[] => {
  const harbor = doc.environment?.harbor;
  return harbor
    ? [
        ...harbor.spaces.map(s => ({ polygon: s.polygon, ground: true })),
        ...harbor.piers.map(p => ({ polygon: p.polygon, ground: false }))
      ]
    : [];
};
/** A quay touching another (a yard behind it) is one level ground with it: pads within this of each other. */
const QUAY_TOUCH_METERS = 1;
/** The water this near a quay is its berth: no bank slopes into it. */
const QUAY_BERTH_METERS = 3;
/** Touching quays share a level while the river beside them falls no more than this. */
const QUAY_GROUP_FALL_METERS = 1;
/**
 * A river harbour's quays on natural relief (§5.6): level, a shore's height over the highest of the river's water beside
 * them. Quays that touch share one level, so a quay and the yard behind it are one floor, unless the river falls
 * steeply past them.
 */
function riverQuays(pads: readonly HarborPad[], rivers: readonly TerrainRiverCorridor[]) {
  const polygons = pads.map(p => p.polygon);
  const levelNear = (p: Point) => {
    let best: { distance: number; level: number } | undefined;
    for (const corridor of rivers) {
      const station = corridorStation(corridor, p);
      if (station && (!best || station.distance < best.distance))
        best = { distance: station.distance, level: station.bed + station.depth };
    }
    return best?.level;
  };
  // Each pad's water, lowest and highest along its outline.
  const waters = polygons.map(g => {
    const near = g.outer.map(levelNear).filter((l): l is number => l !== undefined);
    return near.length ? { low: Math.min(...near), high: Math.max(...near) } : undefined;
  });
  const group = polygons.map((_, i) => i),
    span = polygons.map((_, i) => waters[i]),
    root = (i: number): number => {
      while (group[i] !== i) i = group[i];
      return i;
    };
  const near = (a: VectorPolygon, b: VectorPolygon) =>
    a.outer.some(
      p =>
        pointInPolygon(p, b.outer) ||
        b.outer.some((q, j) => segmentDistance(p, q, b.outer[(j + 1) % b.outer.length]) <= QUAY_TOUCH_METERS)
    );
  const touch = (a: VectorPolygon, b: VectorPolygon) => near(a, b) || near(b, a);
  // Touching pads join while the water beside them all falls no more than QUAY_GROUP_FALL_METERS: on a steeper river
  // each keeps its own level.
  for (let i = 0; i < polygons.length; i++)
    for (let j = i + 1; j < polygons.length; j++) {
      const a = root(i),
        b = root(j),
        x = span[a],
        y = span[b];
      if (a === b || !x || !y || !touch(polygons[i], polygons[j])) continue;
      const low = Math.min(x.low, y.low),
        high = Math.max(x.high, y.high);
      if (high - low > QUAY_GROUP_FALL_METERS) continue;
      group[b] = a;
      span[a] = { low, high };
    }
  return pads.flatMap((pad, i) => {
    const water = span[root(i)];
    return water && waters[i] ? [{ ...pad, level: water.high + SHORE_FREEBOARD_METERS }] : [];
  });
}
const segmentDistance = (p: Point, a: Point, b: Point) => {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    lengthSq = dx * dx + dy * dy,
    t = lengthSq ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSq)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
};
/** The lowest natural ground on a water's shore within the map (the generation range of a town cut to its map), sampled every 8 m. */
function shoreLevel(doc: VectorCityDocument, polygons: VectorPolygon[], naturalAt: (p: Point) => number) {
  // A town cut to its map keeps the level its waters were laid at, on its generation range.
  const half = (doc.frame.rangeExtentMeters ?? doc.frame.extentMeters) / 2,
    c = doc.site?.center ?? [0, 0],
    inside = (p: Point) => Math.abs(p[0] - c[0]) <= half && Math.abs(p[1] - c[1]) <= half;
  let low = Infinity;
  for (const g of polygons)
    for (const ring of [g.outer, ...g.holes])
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i],
          b = ring[(i + 1) % ring.length],
          n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8));
        for (let k = 0; k < n; k++) {
          const p: Point = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
          if (inside(p)) low = Math.min(low, naturalAt(p));
        }
      }
  return Number.isFinite(low) ? low : SEA_LEVEL_METERS + SHORE_FREEBOARD_METERS;
}

/** A straight reach of a river is laid on relief in steps no longer than this. */
const RIVER_BED_STEP_METERS = 20;
/** Another river's valley this far under a river's own ground draws it down; less is a bank they share. */
const UNDERCUT_METERS = 1;
function densifyRiver(samples: ReturnType<typeof samplePath>, widths: ReturnType<typeof sampledWidth>) {
  const points: { point: Point }[] = [],
    wide: { left: number; right: number }[] = [];
  samples.forEach((b, i) => {
    const a = samples[i - 1],
      n = a ? Math.ceil(Math.hypot(b.point[0] - a.point[0], b.point[1] - a.point[1]) / RIVER_BED_STEP_METERS) : 1;
    for (let k = 1; k < n; k++) {
      const t = k / n;
      points.push({
        point: [a.point[0] + (b.point[0] - a.point[0]) * t, a.point[1] + (b.point[1] - a.point[1]) * t]
      });
      wide.push({
        left: widths[i - 1].left + (widths[i].left - widths[i - 1].left) * t,
        right: widths[i - 1].right + (widths[i].right - widths[i - 1].right) * t
      });
    }
    points.push({ point: b.point });
    wide.push(widths[i]);
  });
  return { samples: points, widths: wide };
}
/** How far past a river's water its gorge through a stronghold's rock reaches: the rock falls to the water in it. */
const ROCK_GORGE_RUN_METERS = 6;

const cache = new WeakMap<VectorCityDocument, ReturnType<typeof buildTerrain>>();
export function vectorTerrain(doc: VectorCityDocument) {
  let terrain = cache.get(doc);
  if (!terrain) {
    terrain = buildTerrain(doc);
    cache.set(doc, terrain);
  }
  return terrain;
}
/** Drop any cached terrain evaluator for `doc` after mutating its relief or earthworks. */
export function invalidateVectorTerrain(doc: VectorCityDocument): void {
  cache.delete(doc);
}
/**
 * The finished ground (natural relief and rivers' valleys) of a document still being built, not cached: its rivers and
 * relief may change before `vectorTerrain` is asked.
 */
export function vectorGroundNow(doc: VectorCityDocument): (p: Point) => number {
  return buildTerrain(doc).heightAt;
}
/** The whole terrain of a document still being built, as `vectorGroundNow`. */
export function vectorTerrainNow(doc: VectorCityDocument): ReturnType<typeof buildTerrain> {
  return buildTerrain(doc);
}
function buildTerrain(doc: VectorCityDocument) {
  const relief = doc.environment?.relief;
  // The natural relief is the ground of a generated city; Freeform's ledger the ground of a hand-graded one.
  const source = relief ? undefined : doc.environment?.terrain;
  const field = source
    ? fieldFromParts(
        source.frame.extentMeters,
        Math.max(source.ground.sampleMeters, source.frame.extentMeters / 256),
        source.ground.parts
      )
    : undefined;
  if (field && source)
    for (const stroke of source.sculpt) {
      const before = stroke.kind === "smooth" ? field.elevationsMeters.slice() : undefined;
      for (let row = 0; row < field.rows; row++)
        for (let col = 0; col < field.columns; col++) {
          const point: Point = [field.origin[0] + col * field.sampleMeters, field.origin[1] + row * field.sampleMeters];
          const d = Math.hypot(point[0] - stroke.center[0], point[1] - stroke.center[1]) / stroke.radiusMeters;
          if (d >= 1) continue;
          const index = row * field.columns + col,
            weight = (1 - d * d) ** 2;
          if (before) {
            let sum = 0,
              n = 0;
            for (let y = Math.max(0, row - 1); y <= Math.min(field.rows - 1, row + 1); y++)
              for (let x = Math.max(0, col - 1); x <= Math.min(field.columns - 1, col + 1); x++) {
                sum += before[y * field.columns + x];
                n++;
              }
            field.elevationsMeters[index] += (sum / n - before[index]) * Math.min(1, Math.abs(stroke.meters)) * weight;
          } else field.elevationsMeters[index] += (stroke.kind === "lower" ? -1 : 1) * stroke.meters * weight;
        }
    }
  const reliefAt = relief ? reliefHeightFunction(relief) : undefined;
  const reliefBase = (p: Point) => (reliefAt ? reliefAt(p) : field ? sampleField(field, p) : 0);
  // The sea and lakes lie level on natural relief, the land coming down to them (P8i-2).
  const standing = reliefAt && !source ? standingWater(doc, reliefAt) : undefined,
    coast = standing?.coast;
  const baseAt = coast ? (p: Point) => coast.shape(p, reliefBase(p)) : reliefBase;
  // A stronghold's rock mass stands over the river's valley, not under it (ce-meshless-fort-generation-process.md §2
  // [6]): the valley is cut into the soft ground alone, its bed following that ground, and the rock and the earthworks
  // laid on the valley after. Cut first, the rock's faces reaching over the water would lift the bed there, and the
  // valley's banks graded back up to it at 1:6 would bring the whole rock, its castle's tiers with it, down toward the
  // river while the castle stood at the levels it was planned at. The river cuts only a gorge through the rock's foot.
  const rockParts = relief && !source ? relief.parts.filter(part => part.kind === "rock-mass") : [],
    softParts = rockParts.length ? relief!.parts.filter(part => part.kind !== "rock-mass") : [],
    softAt = (p: Point) => naturalReliefHeight(softParts, p),
    softGround = coast ? (p: Point) => coast.shape(p, softAt(p)) : softAt,
    softRelief = rockParts.length ? reliefHeightFunction({ ...relief!, parts: softParts }) : undefined,
    bedGroundAt = softRelief ? (coast ? (p: Point) => coast.shape(p, softRelief(p)) : softRelief) : baseAt;
  const rockFirstGround = rockParts.length
    ? (resolvedFeatures: ReturnType<typeof resolveTerrainFeatures>, corridors: TerrainRiverCorridor[]) => {
        const valleys = resolvedFeatures.filter(f => f.kind === "riverCorridor"),
          others = resolvedFeatures.filter(f => f.kind !== "riverCorridor"),
          gorges = corridors.map(c => ({
            ...c,
            bank: { kind: "slope" as const, runMeters: ROCK_GORGE_RUN_METERS, lipMeters: c.depthMeters }
          })),
          earthworks = relief!.earthworks;
        return (p: Point) => {
          const valley = evaluateTerrainFeatures(valleys, softGround, p);
          let h = valley;
          for (const part of rockParts) if (part.kind === "rock-mass") h = rockMassHeight(part, h, p);
          if (h > valley)
            for (const gorge of gorges) {
              const cut = corridorGround(gorge, h, p);
              if (cut !== null) h = Math.max(valley, Math.min(h, cut));
            }
          if (earthworks.length) h = earthworkHeight(earthworks, h, p);
          if (coast) h = coast.shape(p, h);
          const ground = h;
          return evaluateTerrainFeatures(others, () => ground, p);
        };
      }
    : undefined;
  const followHeightmap = relief?.channelMode === "follow-heightmap";
  /** A river's corridor; its bed follows `groundAt`. */
  const riverCorridor = (path: VectorPath, groundAt: (p: Point) => number): TerrainRiverCorridor => {
    const saved = source?.rivers.find(r => `freeform:river:${r.id}` === path.id || r.sourceId === path.id),
      sampled = samplePath(path),
      // A straight reach is sampled at its ends alone: on relief its bed would run straight between them, high
      // over a hollow or deep under a rise.
      { samples, widths } =
        relief && !saved
          ? densifyRiver(sampled, sampledWidth(path, sampled))
          : { samples: sampled, widths: sampledWidth(path, sampled) };
    const natural = samples.map(sample => {
      if (saved) {
        const hit = nearestOnPolyline(sample.point, saved.centerline);
        return (
          saved.bedMeters[hit.segIndex] + (saved.bedMeters[hit.segIndex + 1] - saved.bedMeters[hit.segIndex]) * hit.t
        );
      }
      return groundAt(sample.point) - 2;
    });
    const descend = (levels: number[]) => {
      let prior = Infinity;
      return levels.map(level => (prior = Math.min(prior, level)));
    };
    // A generated relief's river runs whichever way cuts the less ground: down the land, not up it.
    // In `follow-heightmap` mode, upstream-to-downstream order is already given by the heightmap hydrology.
    let bed = descend(natural);
    if (relief && !saved && !followHeightmap) {
      const reverse = descend(natural.slice().reverse()).reverse(),
        cut = (levels: number[]) => levels.reduce((n, level, i) => n + natural[i] - level, 0);
      if (cut(reverse) < cut(bed)) bed = reverse;
    }
    // Where the bed is cut deep, the valley sides lie back at 1:6, a broad valley rather than a gorge, however
    // deep: a river through a high dome opens a wide valley across the town, not a canyon (P8f).
    // In `follow-heightmap` mode, keep bank grading narrow (2..6 m) so cliffs and canyon walls stay intact.
    const deepest = Math.max(0, ...bed.map((level, i) => natural[i] - level));
    if (pathIsClosed(path)) {
      const level = Math.min(...bed);
      bed.fill(level);
    }
    return {
      kind: "riverCorridor" as const,
      id: `terrain:${path.id}`,
      sourceId: path.id,
      centerline: samples.map(s => s.point),
      widthsMeters: widths.map(w => w.left + w.right),
      bedMeters: bed,
      depthMeters: saved?.depthMeters ?? 1,
      bank: saved?.bank ?? {
        kind: "slope" as const,
        runMeters: followHeightmap
          ? Math.min(6, Math.max(2, Math.min(deepest, 4) * 1.5))
          : relief
            ? Math.min((doc.frame.rangeExtentMeters ?? doc.frame.extentMeters) / 2, Math.max(3, deepest * 6))
            : 3,
        // On natural relief the bank starts a little above the water at its edge (P8i-1).
        ...(relief ? { lipMeters: (saved?.depthMeters ?? 1) + RIVER_BANK_FREEBOARD_METERS } : {})
      }
    };
  };
  const riverPaths = source || relief ? Object.values(doc.paths).filter(p => p.role === "river") : [];
  let rivers = riverPaths.map(path => riverCorridor(path, bedGroundAt));
  // Where one river's valley runs under another's course, the higher river falls into it instead of standing over it on
  // the ground it was laid on (docs/plan/ce-meshless-walled-city-medieval-fixes.md D1).
  if (relief && !source && !followHeightmap && rivers.length > 1) {
    const alone = rivers;
    rivers = riverPaths.map((path, i) => {
      const others = alone.filter((_, j) => j !== i && !pathIsClosed(riverPaths[j]));
      if (pathIsClosed(path) || !others.length) return alone[i];
      const undercut = (p: Point) =>
        others.reduce((level, other) => Math.min(level, corridorGround(other, level, p) ?? level), bedGroundAt(p));
      return alone[i].centerline.some(p => undercut(p) < bedGroundAt(p) - UNDERCUT_METERS)
        ? riverCorridor(path, undercut)
        : alone[i];
    });
  }
  // A river harbour's quays are level ground beside the water, as the sea's are on its shore (§5.6, P8i-3).
  const quays = standing?.quays ?? (relief && !source && rivers.length ? riverQuays(harborPads(doc), rivers) : []);
  const features: TerrainFeature[] = [
    ...rivers,
    ...(standing
      ? []
      : quays
          .filter(q => q.ground)
          .map((q, i) => ({
            kind: "platform" as const,
            id: `terrain:quay:${i}`,
            role: "pad" as const,
            summit: { kind: "polygon" as const, points: q.polygon.outer },
            levelMeters: q.level,
            edge: { kind: "wall" as const }
          }))),
    ...landingPlatforms(source?.ways ?? [], baseAt),
    ...(source?.plots ?? []).map(p => ({
      kind: "platform" as const,
      id: p.id,
      ownerId: p.ownerId,
      role: "pad" as const,
      summit: { kind: "polygon" as const, points: p.outline },
      levelMeters: p.levelMeters,
      edge: p.edge
    }))
  ];
  const resolved = resolveTerrainFeatures(features);
  const naturalAt = rockFirstGround
    ? rockFirstGround(resolved, rivers)
    : (p: Point) => evaluateTerrainFeatures(resolved, baseAt, p);
  const ribbons = source
    ? Object.values(doc.paths)
        .filter(
          p => p.role === "road" && !source.ways.some(w => `freeform:way:${w.id}` === p.id && w.profile === "stepped")
        )
        .map(p => ({
          centerline: samplePath(p).map(s => s.point),
          widthMeters: p.width.leftMeters + p.width.rightMeters,
          surface: "earth" as const,
          gradeClass: "cart" as const,
          maxGrade: 0.1
        }))
    : [];
  const waterAt = (p: Point) => corridorWaterAt(rivers, p) ?? coast?.waterAt(p) ?? null;
  /** Dry bridges: a deck at its own height, over ground left as it lies (docs/plan/ce-meshless-dry-bridge.md §4). */
  const dryBridges = Object.values(doc.connections.bridges).flatMap((b): VectorDryBridge[] => {
    if (isRiverBridge(b) || !b.deckMeters) return [];
    const { from, to, deck } = bridgeGeometry(doc, b, vectorWaterSurfaces(doc)),
      steps = Math.max(4, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 2));
    let lowestMeters = Infinity;
    // `deck`'s first edge runs along the bridge, and its second across it.
    const along: Point = [deck[1][0] - deck[0][0], deck[1][1] - deck[0][1]],
      across: Point = [deck[3][0] - deck[0][0], deck[3][1] - deck[0][1]];
    for (let i = 0; i <= steps; i++)
      for (const side of [0, 0.5, 1])
        lowestMeters = Math.min(
          lowestMeters,
          naturalAt([
            deck[0][0] + (along[0] * i) / steps + across[0] * side,
            deck[0][1] + (along[1] * i) / steps + across[1] * side
          ])
        );
    const [a, c] = b.deckMeters;
    return [
      {
        id: b.id,
        roadPathId: b.roadPathId,
        from,
        to,
        deckMeters: [a, c],
        lowestMeters,
        width: Math.max(doc.paths[b.roadPathId].width.leftMeters, doc.paths[b.roadPathId].width.rightMeters),
        clear: Math.min(a, c) - lowestMeters >= DRY_BRIDGE_CLEARANCE_METERS
      }
    ];
  });
  const dryDeckAt = (p: Point) => {
    for (const b of dryBridges) {
      if (!b.clear) continue;
      const hit = nearestOnPolyline(p, [b.from, b.to]);
      if (hit.t > 0 && hit.t < 1 && hit.dist <= b.width)
        return b.deckMeters[0] + (b.deckMeters[1] - b.deckMeters[0]) * hit.t;
    }
    return null;
  };
  const bridgeProfiles = Object.values(doc.connections.bridges)
    .filter(isRiverBridge)
    .map(b => {
      const geometry = bridgeGeometry(doc, b, vectorWaterSurfaces(doc)),
        center = evaluateAnchor(doc.paths[b.riverAnchor.pathId], b.riverAnchor),
        top = Math.max(
          naturalAt(geometry.from) + 0.06,
          naturalAt(geometry.to) + 0.06,
          (waterAt(center) ?? -Infinity) + 0.3
        ),
        path = doc.paths[b.roadPathId];
      return {
        id: b.id,
        from: geometry.from,
        to: geometry.to,
        top,
        width: Math.max(path.width.leftMeters, path.width.rightMeters),
        run: Math.max(10, Math.abs(naturalAt(geometry.from) - naturalAt(geometry.to)) / 0.08)
      };
    });
  const holdsRoads = !!relief?.earthworks.some(w => w.kind === "road-grade" && w.pathId !== undefined);
  const deckAt = (p: Point) => {
    for (const b of bridgeProfiles) {
      const hit = nearestOnPolyline(p, [b.from, b.to]);
      if (hit.t > 0 && hit.t < 1 && hit.dist <= b.width) return b.top - 0.06;
    }
    return dryDeckAt(p);
  };
  const grading = gradeRoads(
    ribbons,
    naturalAt,
    () => null,
    () => false,
    deckAt
  );
  const flights = steppedFlights(source?.ways ?? []);
  const approachAt = (p: Point, base: number) => {
    for (const b of bridgeProfiles) {
      const dx = b.to[0] - b.from[0],
        dy = b.to[1] - b.from[1],
        length = Math.hypot(dx, dy),
        along = ((p[0] - b.from[0]) * dx + (p[1] - b.from[1]) * dy) / length,
        lateral = Math.abs((p[0] - b.from[0]) * dy - (p[1] - b.from[1]) * dx) / length;
      if (lateral > b.width || along < -b.run || along > length + b.run) continue;
      const weight = along < 0 ? 1 + along / b.run : along > length ? 1 - (along - length) / b.run : 1;
      return base + (b.top - 0.06 - base) * weight;
    }
    return base;
  };
  // The natural relief is not graded for roads: roads keep their own profile and sink into it (§5.2).
  const heightAt =
    relief && !bridgeProfiles.length
      ? naturalAt
      : relief
        ? (p: Point) => {
            const base = naturalAt(p);
            const bridged = approachAt(p, base);
            return bridged === base || waterAt(p) !== null ? base : bridged;
          }
        : (p: Point) => (waterAt(p) !== null ? naturalAt(p) : approachAt(p, grading.apply(p, naturalAt(p))));
  const surfaceAt = (p: Point) => {
    for (const f of flights) {
      const hit = nearestOnPolyline(p, f.centerline);
      if (hit && hit.dist <= f.widthMeters / 2) {
        let best = 0,
          dist = Infinity;
        f.centerline.forEach((q, i) => {
          const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
          if (d < dist) {
            best = i;
            dist = d;
          }
        });
        return f.elevations[best];
      }
    }
    return deckAt(p) ?? heightAt(p);
  };
  const foundationAt = (id: string, ring: Point[]) => {
    if (relief) return floorAt(ring).floor;
    const plot = source?.plots.find(p => p.ownerId === id.replace(/^freeform:placement:/, ""));
    if (plot) return plot.levelMeters;
    let height = heightAt(polygonCentroid(ring));
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length];
      for (let j = 0; j <= 4; j++)
        height = Math.max(height, heightAt([a[0] + ((b[0] - a[0]) * j) / 4, a[1] + ((b[1] - a[1]) * j) / 4]));
    }
    return Number.isFinite(height) ? height : 0;
  };
  /** Lowest and highest ground under a footprint: its outline and a coarse lattice inside it. */
  const groundRange = (ring: readonly Point[]) => {
    let low = Infinity,
      high = -Infinity;
    const take = (p: Point) => {
      const h = heightAt(p);
      if (!Number.isFinite(h)) return;
      low = Math.min(low, h);
      high = Math.max(high, h);
    };
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length];
      for (let j = 0; j < 4; j++) take([a[0] + ((b[0] - a[0]) * j) / 4, a[1] + ((b[1] - a[1]) * j) / 4]);
    }
    const xs = ring.map(p => p[0]),
      ys = ring.map(p => p[1]),
      step = Math.max(2, Math.sqrt(((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))) / 36));
    for (let y = Math.min(...ys) + step / 2; y < Math.max(...ys); y += step)
      for (let x = Math.min(...xs) + step / 2; x < Math.max(...xs); x += step)
        if (pointInPolygon([x, y], ring as Point[])) take([x, y]);
    return Number.isFinite(low) ? { low, high } : { low: 0, high: 0 };
  };
  /**
   * A building's level floor and the lowest ground beneath it (docs/plan/ce-meshless-natural-relief.md §5.1): the
   * floor is a step above the street at its entrance; the downhill side stands on a plinth to the ground, the uphill
   * side is sunk into it, never deeper than {@link EMBED_MAX_METERS}. Without a street the floor clears the ground.
   */
  const floorAt = (ring: readonly Point[], street?: Point, streetLevel?: number) => {
    const { low, high } = groundRange(ring);
    // The street's own surface where its profile is known (a road sunk into or built out from the slope).
    const level = streetLevel ?? (street ? surfaceAt(street) : undefined);
    let floor = level !== undefined ? level + ENTRANCE_STEP_METERS : high + ENTRANCE_STEP_METERS;
    // A street cut into the slope leaves up to a metre of ground before the house's front wall, which holds it
    // (§5.2.2). A street further below is out of reach: the house stands on its own ground.
    floor =
      floor >= low - FRONT_CUT_MAX_METERS
        ? Math.max(floor, high - EMBED_MAX_METERS)
        : Math.max(low + ENTRANCE_STEP_METERS, high - EMBED_MAX_METERS);
    return { floor, low, high };
  };
  /**
   * Whether a building may stand here (§5.1): its downhill side no more than `exposureMax` above its lowest ground,
   * undercroft included, and the ground under it no steeper than 35%. Level ground always fits.
   */
  const buildable = (ring: readonly Point[], street?: Point, exposureMax = EXPOSURE_MAX_METERS) => {
    if (!relief) return true;
    const { floor, low, high } = floorAt(ring, street);
    if (floor - low > exposureMax) return false;
    const xs = ring.map(p => p[0]),
      ys = ring.map(p => p[1]),
      span = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    return span <= 0 || (high - low) / span <= UNBUILDABLE_GROUND_SLOPE;
  };
  return {
    buildable,
    floorAt,
    groundRange,
    heightAt,
    surfaceAt,
    waterAt,
    /** The level of a road that holds its own height (natural fort terrain §6.3); null off every such road and the bridges on them. */
    roadLevelAt: holdsRoads
      ? (p: Point): number | null => dryDeckAt(p) ?? heldRoadLevel(relief!.earthworks, p) ?? deckAt(p)
      : dryDeckAt,
    /** Whether any road or deck holds a height of its own (`roadLevelAt`). */
    holdsLevels: holdsRoads || dryBridges.some(b => b.clear),
    dryBridges,
    foundationAt,
    bridgeElevation: (id: string) => {
      const dry = dryBridges.find(b => b.id === id);
      if (dry) return (dry.deckMeters[0] + dry.deckMeters[1]) / 2 - 0.3;
      const river = bridgeProfiles.find(b => b.id === id);
      return river ? river.top - 0.3 : 0;
    },
    /** Each bridge's two heads at its deck's level: the street junctions there keep it (natural relief §5.2.5). */
    bridgeHeads: [
      ...bridgeProfiles.flatMap(b => [
        { point: b.from, level: b.top - 0.06, widthMeters: b.width * 2 },
        { point: b.to, level: b.top - 0.06, widthMeters: b.width * 2 }
      ]),
      // A road that holds its height is settled with its dry bridge.
      ...dryBridges
        .filter(b => b.clear && !relief?.earthworks.some(w => w.kind === "road-grade" && w.pathId === b.roadPathId))
        .flatMap(b => [
          { point: b.from, level: b.deckMeters[0], widthMeters: b.width * 2 },
          { point: b.to, level: b.deckMeters[1], widthMeters: b.width * 2 }
        ])
    ],
    /** The level of the harbour quay, yard or pier at a point on natural relief, else null (§5.6). */
    quayLevelAt: (p: Point) =>
      quays.find(
        q =>
          pointInPolygon(p, q.polygon.outer) ||
          q.polygon.outer.some((a, i) => segmentDistance(p, a, q.polygon.outer[(i + 1) % q.polygon.outer.length]) < 0.3)
      )?.level ?? null,
    /** The harbour's quays and yards (ground) and piers (decks), each at its level, on natural relief. */
    quays,
    /** The rivers' water, bed and banks as they are cut into the ground. */
    rivers,
    /** The nearest station of a river to a point in its water or on its edge, else null. */
    riverStation: (river: TerrainRiverCorridor, p: Point) =>
      corridorStation(river, p, Math.max(...river.widthsMeters) / 2 + 0.05),
    /** Whether a point lies in the sea or a lake on natural relief. */
    inStandingWater: (p: Point) => (coast?.waterAt(p) ?? null) !== null,
    /** Whether a point lies on a quay, yard or pier, or within `QUAY_BERTH_METERS` of one. */
    nearQuay: (p: Point) =>
      quays.some(
        q =>
          pointInPolygon(p, q.polygon.outer) ||
          q.polygon.outer.some(
            (a, i) => segmentDistance(p, a, q.polygon.outer[(i + 1) % q.polygon.outer.length]) < QUAY_BERTH_METERS
          )
      ),
    hasRelief: !!source || !!relief,
    relief,
    field,
    containsPad: (p: Point) => source?.plots.some(plot => pointInPolygon(p, plot.outline)) ?? false
  };
}
