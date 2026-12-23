// Laying a fort's scarp and neck ditches (docs/plan/ce-meshless-fort-castle-scarp.md §7.6–§7.8): once its curtain,
// floors and way up stand, the ground outside the curtain is cut so that no level ground lies round the wall.

import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { invalidateVectorTerrain, vectorTerrain } from "@/city-editor/generators/vector/terrain";
import {
  CASTLE_SCARP_SPECS,
  SCARP_LIMITS,
  SCARP_OPENING_EASE_METERS,
  SCARP_TOE_EASE_METERS,
  scarpDrop,
  type VectorScarp
} from "@/city-editor/generators/vector/terrain/scarp";
import type { FortReliefClass } from "@/city-editor/types/generationSettings";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorEarthwork } from "@/city-editor/types/vector/relief";
import { CASTLE_FEATURE_ID } from "./castleIds";

export const CASTLE_SCARP_ID = `${CASTLE_FEATURE_ID}:scarp`;
export const CASTLE_NECK_DITCH_ID = `${CASTLE_FEATURE_ID}:neck-ditch`;

/** The curtain is read this finely (§7.3). */
const RING_STEP_METERS = 4;
/** A curtain point is on a neck when the ground this far out has fallen less than `NECK_FALL_METERS` (§18.3). */
const NECK_PROBE_METERS = 40;
const NECK_FALL_METERS = 0;
/** At most this share of the curtain is left on its natural slope past the berm, from the gate round (§18). */
const GENTLE_SHARE = 0.25;
/** The ground out from the curtain is read this finely while its toe is looked for. */
const TOE_STEP_METERS = 2;
/** A toe holds where the ground stays under the profile this far out (§7.1). */
const TOE_HOLD_METERS = 6;
/** The wall's footing is read this far inside its line. */
const FOOTING_INSET_METERS = 2;
/** The way out of the gate (§7.6): a strip this wide and long before it, and this much either side of the road. */
const GATE_APRON_WIDTH_METERS = 20;
const GATE_APRON_LENGTH_METERS = 24;
const ROAD_CLEAR_METERS = 4;
/** The road is cut into openings of this length at most, so that each stays within the document's bounds. */
const OPENING_CHUNK_METERS = 480;
/** A run of the curtain where the ground does not fall away is a ridge running on (§7.7) at this length. */
const NECK_RUN_METERS = 12;
/** A neck ditch: its floor's width, and how far its ends reach past the run. */
const NECK_FLOOR_METERS = 3;
const NECK_END_METERS = 8;
/** A neck ditch's line is checked against the castle this finely. */
const DITCH_STEP_METERS = 2;
/** The scarp cuts no lower than still water's surface plus this (§7.5). */
const WATER_MARGIN_METERS = 1;

export interface CastleScarpInput {
  /** The curtain's ring (closed, first point not repeated). */
  ring: Point[];
  reliefClass: FortReliefClass;
  /** Half the curtain's thickness: the berm is measured past it. */
  wallHalfMeters: number;
  /** The way up from the gate (gate first), where it leaves the curtain. */
  approach?: Point[];
  /** Ground the scarp leaves as it is besides the way up: the gate approach's reserve and its ditch. */
  keep?: Point[][];
}

export interface CastleScarpResult {
  scarp?: VectorScarp;
  neckDitches: Extract<VectorEarthwork, { kind: "ditch" }>[];
  /** Why no scarp was laid. */
  skipped?: string;
}

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Points along a closed ring every `step` metres, with each one's outward normal (for either orientation). */
function ringSamples(ring: Point[], step: number): { point: Point; normal: Point }[] {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const orient = area >= 0 ? 1 : -1,
    out: { point: Point; normal: Point }[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      len = dist(a, b);
    if (len < 1e-6) continue;
    const k = Math.max(1, Math.round(len / step)),
      normal: Point = [(orient * (b[1] - a[1])) / len, (-orient * (b[0] - a[0])) / len];
    for (let j = 0; j < k; j++)
      out.push({ point: [a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k], normal });
  }
  return out;
}

/** A closed outline round a polyline `half` metres either side (its ends square). */
function lineBuffer(line: Point[], half: number): Point[] {
  const left: Point[] = [],
    right: Point[] = [];
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 1)],
      b = line[Math.min(line.length - 1, i + 1)],
      len = dist(a, b) || 1,
      n: Point = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
    left.push([line[i][0] + n[0] * half, line[i][1] + n[1] * half]);
    right.push([line[i][0] - n[0] * half, line[i][1] - n[1] * half]);
  }
  return [...left, ...right.reverse()];
}

/** A polyline resampled every `step` metres. */
function resample(line: Point[], step: number): Point[] {
  const out: Point[] = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      len = dist(a, b),
      k = Math.max(1, Math.round(len / step));
    for (let j = 1; j <= k; j++) out.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
  }
  return out;
}

function nearRing(ring: Point[], p: Point): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      len2 = dx * dx + dy * dy,
      t = len2 > 1e-12 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t));
  }
  return best;
}

function inRing(ring: readonly Point[], p: Point): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** The ground a scarp leaves alone: the way up and its gate (§7.6), the gate approach's works. */
function scarpOpenings(
  ring: Point[],
  input: Pick<CastleScarpInput, "approach" | "keep">,
  reachLimit: number
): Point[][] {
  const openings: Point[][] = [
    ...(input.keep ?? []).filter(o => o.length >= 3 && o.length <= SCARP_LIMITS.maxOpeningPoints)
  ];
  if (input.approach && input.approach.length >= 2) {
    const way = resample(input.approach, RING_STEP_METERS),
      gate = way[0],
      k = Math.min(way.length - 1, 3),
      dir: Point = [way[k][0] - gate[0], way[k][1] - gate[1]],
      len = Math.hypot(...dir) || 1,
      end: Point = [
        gate[0] + (dir[0] / len) * GATE_APRON_LENGTH_METERS,
        gate[1] + (dir[1] / len) * GATE_APRON_LENGTH_METERS
      ];
    openings.push(lineBuffer([gate, end], GATE_APRON_WIDTH_METERS / 2));
    // The way up where it runs within the scarp's reach, in chunks.
    const near = way.map(p => nearRing(ring, p) <= reachLimit);
    let chunk: Point[] = [];
    const flush = () => {
      if (chunk.length >= 2) openings.push(lineBuffer(chunk, ROAD_CLEAR_METERS + 3));
      chunk = [];
    };
    for (let i = 0; i < way.length; i++) {
      if (!near[i]) {
        flush();
        continue;
      }
      chunk.push(way[i]);
      if ((chunk.length - 1) * RING_STEP_METERS >= OPENING_CHUNK_METERS) {
        const last = chunk.at(-1)!;
        flush();
        chunk.push(last);
      }
    }
    flush();
  }
  if (openings.length > SCARP_LIMITS.maxOpenings) openings.splice(SCARP_LIMITS.maxOpenings);
  return openings;
}

/**
 * The scarp and neck ditches for a curtain on the document's ground as it stands (its floors laid, the scarp and
 * the way up's grading not): §7.1's toe at each point of the curtain, the way up and the gate approach left as they
 * are (§7.6), and a ditch where the ground runs on level from the wall (§7.7).
 */
export function planCastleScarp(doc: VectorCityDocument, input: CastleScarpInput): CastleScarpResult {
  const spec = CASTLE_SCARP_SPECS[input.reliefClass],
    terrain = vectorTerrain(doc),
    h = terrain.heightAt,
    berm = input.wallHalfMeters + spec.bermMeters,
    profile = {
      bermMeters: berm,
      faceDegrees: spec.faceDegrees,
      faceMeters: spec.faceMeters,
      slopeDegrees: spec.slopeDegrees
    },
    faceRun = spec.faceMeters / Math.tan((spec.faceDegrees * Math.PI) / 180);
  let samples = ringSamples(input.ring, RING_STEP_METERS);
  if (samples.length > SCARP_LIMITS.maxPoints)
    samples = ringSamples(input.ring, (RING_STEP_METERS * samples.length) / SCARP_LIMITS.maxPoints + 0.5);
  if (samples.length < 3 || samples.length > SCARP_LIMITS.maxPoints) return { neckDitches: [], skipped: "ring" };
  const ring = samples.map(s => s.point);
  if (!simpleContour(ring, true)) return { neckDitches: [], skipped: "ring" };

  const openings = scarpOpenings(ring, input, spec.searchMeters + SCARP_OPENING_EASE_METERS);
  const opened = (p: Point) => openings.some(o => inRing(o, p) || nearRing(o, p) < SCARP_OPENING_EASE_METERS);

  const faceFoot = berm + faceRun,
    ditchAt = faceFoot + NECK_FLOOR_METERS / 2;
  // Each point's footing and toe: out from the wall until the ground lies under the profile (§7.1), the profile's fall
  // bounded by `limit` (§18: the face's height for a lower terrace, 0 on the gentle side).
  let waterFloor = -Infinity;
  const findToe = (p: Point, n: Point, level: number, limit: number): number | undefined => {
    // A toe holds where the ground stays under the profile for `TOE_HOLD_METERS` (a gentle slope dips under the
    // profile near the berm and rises over it again where the face falls faster); water ends the search there.
    const from = limit <= 0 ? berm : faceFoot;
    let under = 0;
    for (let d = TOE_STEP_METERS; d <= spec.searchMeters + TOE_HOLD_METERS; d += TOE_STEP_METERS) {
      const q: Point = [p[0] + n[0] * d, p[1] + n[1] * d],
        water = terrain.waterAt(q);
      if (water !== null) {
        waterFloor = Math.max(waterFloor, water + WATER_MARGIN_METERS);
        return Math.max(d, berm);
      }
      under = h(q) <= level - Math.min(limit, scarpDrop(profile, d)) ? under + TOE_STEP_METERS : 0;
      if (d >= from + TOE_HOLD_METERS && under >= TOE_HOLD_METERS) return d - TOE_HOLD_METERS + TOE_STEP_METERS;
    }
    return undefined;
  };
  const levels: number[] = [],
    toes: number[] = [],
    limits: (number | null)[] = [],
    runsOn: boolean[] = [],
    lowerTerrace: boolean[] = [];
  for (const { point: p, normal: n } of samples) {
    const level = h([p[0] - n[0] * FOOTING_INSET_METERS, p[1] - n[1] * FOOTING_INSET_METERS]);
    levels.push(level);
    let toe = findToe(p, n, level, Infinity),
      limit: number | null = null;
    // Where the ground falls, but too gently for the slope below the face, the cut stops at the face's height and
    // runs out as a lower terrace to where the ground falls under it (§18): a ditch there would leave the ground
    // 20 m out above the ground 10 m out, all round the castle.
    // A neck (§18.3: the ground 40 m out stands about as high as the footing, a ridge running on) keeps its ditch.
    const neck = h([p[0] + n[0] * NECK_PROBE_METERS, p[1] + n[1] * NECK_PROBE_METERS]) >= level - NECK_FALL_METERS;
    if (toe === undefined && !opened(p) && !neck) {
      const terrace = findToe(p, n, level, spec.faceMeters);
      if (terrace !== undefined) {
        toe = terrace;
        limit = spec.faceMeters;
      }
    }
    lowerTerrace.push(limit !== null);
    limits.push(limit);
    runsOn.push(toe === undefined && !opened(p));
    // Where the ground never falls under the profile, the scarp stops past its face's foot (a neck ditch's floor),
    // easing back up to the ground as the ditch's far side: cutting on to the search's end would dig a pit down the
    // whole slope.
    toes.push(toe ?? ditchAt + SCARP_TOE_EASE_METERS);
  }

  // The gentle side (§18): from the gate round both ways, the points with a lower terrace, up to `GENTLE_SHARE` of
  // the curtain, keep their natural slope past the berm (only ground above the footing is cut there). Real castles
  // fall to a cliff on part of their curtain and slope gently on the side the way comes up.
  const gate = input.approach?.[0];
  if (gate) {
    const n = samples.length,
      g = samples.reduce((best, s, i) => (dist(s.point, gate) < dist(samples[best].point, gate) ? i : best), 0),
      around = (i: number) => Math.min(Math.abs(i - g), n - Math.abs(i - g)),
      budget = Math.floor(n * GENTLE_SHARE);
    const order = samples
      .map((_, i) => i)
      .filter(i => lowerTerrace[i])
      .sort((a, b) => around(a) - around(b))
      .slice(0, budget);
    for (const i of order) {
      const { point: p, normal: m } = samples[i],
        toe = findToe(p, m, levels[i], 0);
      if (toe === undefined) continue;
      toes[i] = toe;
      limits[i] = 0;
    }
  }

  // Runs where the ground runs on level (§7.7): the scarp stops at its face's foot, and a neck ditch cuts the ridge.
  const neckDitches: CastleScarpResult["neckDitches"] = [],
    n = samples.length,
    start = runsOn.findIndex(r => !r);
  if (start < 0) return { neckDitches: [], skipped: "no-fall" };
  for (let s = 0; s < n; s++) {
    const i0 = (start + s) % n;
    if (!runsOn[i0] || runsOn[(i0 - 1 + n) % n]) continue;
    const run: number[] = [];
    for (let j = i0; runsOn[j % n] && run.length < n; j++) run.push(j % n);
    if (run.length * RING_STEP_METERS < NECK_RUN_METERS) continue;
    const line = run.map(j => {
        const { point: p, normal: m } = samples[j];
        return [p[0] + m[0] * ditchAt, p[1] + m[1] * ditchAt] as Point;
      }),
      head = line[0],
      tail = line.at(-1)!,
      along = (a: Point, b: Point): Point => {
        const l = dist(a, b) || 1;
        return [(a[0] - b[0]) / l, (a[1] - b[1]) / l];
      },
      u0 = line.length > 1 ? along(head, line[1]) : [samples[run[0]].normal[1], -samples[run[0]].normal[0]],
      u1 = line.length > 1 ? along(tail, line.at(-2)!) : [-u0[0], -u0[1]],
      floor = Math.min(...run.map(j => levels[j])) - spec.faceMeters;
    // The ditch keeps clear of the castle (its inner lip at the berm, nowhere nearer the wall: a jagged curtain's
    // offsets cross back over it) and of the way up; what is left in pieces long enough is dug.
    const half = faceRun + NECK_FLOOR_METERS / 2,
      full = resample(
        [
          [head[0] + u0[0] * NECK_END_METERS, head[1] + u0[1] * NECK_END_METERS],
          ...line,
          [tail[0] + u1[0] * NECK_END_METERS, tail[1] + u1[1] * NECK_END_METERS]
        ],
        DITCH_STEP_METERS
      ),
      clear = full.map(
        p =>
          !inRing(ring, p) &&
          nearRing(ring, p) >= ditchAt - 0.5 &&
          !openings.some(o => inRing(o, p) || nearRing(o, p) < half + SCARP_OPENING_EASE_METERS)
      );
    let piece: Point[] = [];
    const dig = () => {
      if ((piece.length - 1) * DITCH_STEP_METERS >= NECK_RUN_METERS)
        neckDitches.push({
          kind: "ditch",
          id: `${CASTLE_NECK_DITCH_ID}:${neckDitches.length}`,
          ownerId: CASTLE_FEATURE_ID,
          line: piece,
          closed: false,
          // Its inner lip at the berm, so the wall's foot stays; its far side as steep as the scarp's face.
          widthMeters: 2 * half,
          floorWidthMeters: NECK_FLOOR_METERS,
          floorMeters: Number.isFinite(waterFloor) ? Math.max(floor, waterFloor) : floor
        });
      piece = [];
    };
    full.forEach((p, k) => {
      if (clear[k]) piece.push(p);
      else dig();
    });
    dig();
  }

  const scarp: VectorScarp = {
    kind: "scarp",
    id: CASTLE_SCARP_ID,
    ownerId: CASTLE_FEATURE_ID,
    ring,
    levelsMeters: levels.map(v => Math.round(v * 100) / 100),
    toeMeters: toes.map(t => Math.min(SCARP_LIMITS.toeMeters[1], Math.round(t * 10) / 10)),
    ...(limits.some(v => v !== null) ? { dropLimitMeters: limits } : {}),
    ...profile,
    ...(openings.length ? { openings } : {}),
    ...(Number.isFinite(waterFloor) ? { floorMeters: waterFloor } : {}),
    face: spec.face
  };
  return { scarp, neckDitches };
}

/**
 * Lay a fort's scarp and neck ditches on the document (§7.8), replacing any laid before. Only a fort on a stronghold
 * rock with a relief class takes them; anything else is left as it is.
 */
export function layCastleScarp(
  doc: VectorCityDocument,
  input: Omit<CastleScarpInput, "reliefClass">,
  diagnostics?: { code: string; entityId: string; severity: "warning" | "error"; reason?: string }[]
): CastleScarpResult | undefined {
  const relief = doc.environment?.relief,
    reliefClass = doc.context.fortStronghold?.reliefClass;
  if (!relief || !reliefClass) return undefined;
  relief.earthworks = relief.earthworks.filter(
    w => w.id !== CASTLE_SCARP_ID && !w.id.startsWith(`${CASTLE_NECK_DITCH_ID}:`)
  );
  invalidateVectorTerrain(doc);
  const result = planCastleScarp(doc, { ...input, reliefClass });
  if (!result.scarp) {
    diagnostics?.push({
      code: "castle-scarp-skipped",
      entityId: CASTLE_FEATURE_ID,
      severity: "warning",
      ...(result.skipped ? { reason: result.skipped } : {})
    });
    return result;
  }
  relief.earthworks.push(result.scarp, ...result.neckDitches);
  invalidateVectorTerrain(doc);
  return result;
}

/** The cut at the foot of a wall on natural ground (natural fort terrain §5.3): this wide and deep at most. */
const WALL_FOOT_CUT = {
  bermMeters: 1,
  faceDegrees: 60,
  faceMeters: 9,
  slopeDegrees: 20,
  widthMeters: 6,
  depthMeters: 3
} as const;

/**
 * The wall's foot cleared on natural ground (docs/plan/ce-meshless-natural-fort-terrain.md §5.3): the ground within
 * six metres outside the curtain is cut to a face no more than three deep, and nothing beyond is touched.
 */
export function layWallFootScarp(
  doc: VectorCityDocument,
  input: Pick<CastleScarpInput, "ring" | "wallHalfMeters" | "approach" | "keep">
): VectorScarp | undefined {
  const relief = doc.environment?.relief;
  if (!relief) return undefined;
  const samples = ringSamples(input.ring, RING_STEP_METERS),
    ring = samples.map(s => s.point);
  if (samples.length < 3 || samples.length > SCARP_LIMITS.maxPoints || !simpleContour(ring, true)) return undefined;
  const { widthMeters, depthMeters, ...face } = WALL_FOOT_CUT,
    terrain = vectorTerrain(doc),
    h = terrain.heightAt,
    toe = input.wallHalfMeters + widthMeters,
    levels = samples.map(({ point: p, normal: n }) =>
      h([p[0] - n[0] * FOOTING_INSET_METERS, p[1] - n[1] * FOOTING_INSET_METERS])
    ),
    // The cut's floor: its depth below the footing, or below the slope's own foot where that falls away.
    floors = samples.map(({ point: p, normal: n }, i) =>
      Math.min(
        SCARP_LIMITS.dropLimitMeters[1],
        Math.max(0, levels[i] - h([p[0] + n[0] * (toe - 3), p[1] + n[1] * (toe - 3)])) + depthMeters
      )
    ),
    profile = { ...face, bermMeters: input.wallHalfMeters + face.bermMeters };
  const openings = scarpOpenings(ring, input, toe + SCARP_OPENING_EASE_METERS).slice(0, SCARP_LIMITS.maxOpenings),
    scarp: VectorScarp = {
      kind: "scarp",
      id: CASTLE_SCARP_ID,
      ownerId: CASTLE_FEATURE_ID,
      ring,
      levelsMeters: levels.map(v => Math.round(v * 100) / 100),
      toeMeters: samples.map(() => toe),
      dropLimitMeters: floors.map(v => Math.round(v * 100) / 100),
      ...profile,
      ...(openings.length ? { openings } : {}),
      face: "rock"
    };
  relief.earthworks.push(scarp);
  invalidateVectorTerrain(doc);
  return scarp;
}

/** The way up from the gate, as a line from the gate out (the approach path may run either way). */
export function approachFromGate(doc: VectorCityDocument, gate: Point): Point[] | undefined {
  const approach = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
  if (!approach) return undefined;
  const line = samplePath(approach).map(s => s.point);
  if (line.length < 2) return undefined;
  return dist(line[0], gate) <= dist(line.at(-1)!, gate) ? line : [...line].reverse();
}
