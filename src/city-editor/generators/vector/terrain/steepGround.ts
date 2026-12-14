import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { naturalHeightFunction } from "@/city-editor/generators/vector/relief";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorReliefRockMassPart } from "@/city-editor/types/vector/relief";

/** Steeper than this (rise over run) the ground holds no wood: a cliff or a face over 45° (§9). */
export const STEEP_GROUND_GRADE = 1;
/** Step the faces are read at, outward from a brow. */
const MARCH_STEP_METERS = 3;
/** Farthest out from a brow a face is followed. */
const MARCH_MAX_METERS = 320;
/** Steps the ground must ease for in a row before the face is taken to have reached its foot (a ledge is crossed). */
const MARCH_EASED_STEPS = 3;
/** Where the march starts, inside the brow: its roughness lets the cliff's top recede that far. */
const MARCH_START_METERS = -4;
/** The band keeps this much beyond where the face eases, and its top this far inside the brow. */
const BAND_MARGIN_METERS = 2;
const TOP_INSET_METERS = 3;

/**
 * Where a rock's faces fall: from its brow out to where the ground eases under `STEEP_GROUND_GRADE`, read along the ray
 * from the brow's centre through each of its points (a brow is drawn about its castle, so the rays never cross and the
 * band's edge stays simple). The level top inside the brow (less a margin) is a hole in it.
 */
function faceBand(brow: Point[], height: (p: Point) => number): VectorPolygon | undefined {
  if (brow.length < 3) return undefined;
  const centre = polygonCentroid(brow),
    outer = brow.map(p => {
      const r = Math.hypot(p[0] - centre[0], p[1] - centre[1]) || 1,
        n: Point = [(p[0] - centre[0]) / r, (p[1] - centre[1]) / r],
        at = (d: number): Point => [p[0] + n[0] * d, p[1] + n[1] * d];
      const reach = steepReach(p, n, height, MARCH_START_METERS);
      return at(Math.max(0, reach) + BAND_MARGIN_METERS);
    });
  if (!simpleContour(outer, true)) return undefined;
  let top: Point[] | undefined;
  try {
    top = offsetRing(brow, -TOP_INSET_METERS);
  } catch {
    top = undefined;
  }
  const hole = top && top.length >= 3 && simpleContour(top, true) && top.every(q => pointInPolygon(q, outer));
  return { outer, holes: hole ? [top!] : [] };
}

/** How far apart the flanks of a way up are read along it. */
const FLANK_STEP_METERS = 8;

/** How far out from `p` along `n` the ground keeps falling steeper than `STEEP_GROUND_GRADE` (0 where it does not). */
function steepReach(p: Point, n: Point, height: (p: Point) => number, start: number): number {
  const at = (d: number): Point => [p[0] + n[0] * d, p[1] + n[1] * d];
  let reach = 0,
    last = height(at(start));
  for (let d = start + MARCH_STEP_METERS; d <= MARCH_MAX_METERS; d += MARCH_STEP_METERS) {
    const h = height(at(d));
    if (last - h > MARCH_STEP_METERS * STEEP_GROUND_GRADE) reach = d;
    else if (d > reach + MARCH_STEP_METERS * MARCH_EASED_STEPS && d > 0) break;
    last = h;
  }
  return reach;
}

/**
 * The flanks of each leg of a way up, where a ramp stands on a causeway above the slope: read square to the leg on
 * either side every `FLANK_STEP_METERS`. One polygon a leg, so a switchback's turns never fold it.
 */
function flankBands(line: Point[], halfWidth: number, height: (p: Point) => number): VectorPolygon[] {
  const out: VectorPolygon[] = [];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 1) continue;
    const u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length],
      left: Point[] = [],
      right: Point[] = [];
    let steep = false;
    for (let t = 0; t <= length + 1e-6; t += Math.min(FLANK_STEP_METERS, length)) {
      const p: Point = [a[0] + u[0] * t, a[1] + u[1] * t];
      for (const [side, list] of [
        [1, left],
        [-1, right]
      ] as const) {
        const n: Point = [-u[1] * side, u[0] * side],
          reach = steepReach(p, n, height, halfWidth);
        if (reach > 0) steep = true;
        list.push([
          p[0] + n[0] * (halfWidth + reach + BAND_MARGIN_METERS),
          p[1] + n[1] * (halfWidth + reach + BAND_MARGIN_METERS)
        ]);
      }
    }
    const ring = [...left, ...right.reverse()];
    if (steep && ring.length >= 4 && simpleContour(ring, true)) out.push({ outer: ring, holes: [] });
  }
  return out;
}

/**
 * The steep ground of a stronghold's rock masses (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §9): the
 * faces below each summit's and terrace's brow, where no wood grows. Empty without a rock mass.
 */
export function vectorSteepGround(doc: VectorCityDocument): VectorPolygon[] {
  const relief = doc.environment?.relief;
  const rocks = (relief?.parts ?? []).filter((p): p is VectorReliefRockMassPart => p.kind === "rock-mass");
  if (!relief || !rocks.length) return [];
  const height = naturalHeightFunction(relief);
  return rocks.flatMap(rock => [
    ...[rock.brow, ...(rock.terraces ?? []).map(t => t.brow)]
      .map(brow => faceBand(brow, height))
      .filter((band): band is VectorPolygon => !!band),
    ...(rock.access ?? []).flatMap(a => flankBands(a.line, a.widthMeters / 2, height))
  ]);
}
