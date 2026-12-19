/**
 * The ground outside a castle's curtain (docs/plan/ce-meshless-fort-castle-scarp.md §2.1, §4, §9): how far it stays
 * level before it falls, and how far the first cliff lies. Shared by the scarp audit of generated forts
 * (`fortCastleScarpAudit.cli.test.ts`) and the audit of the real castles' references
 * (docs/plan/ce-meshless-real-castle-references.md §7, R4), so both measure alike.
 */
import { pointInPolygon } from "@/city-editor/generators/geom";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/** The curtain is read this finely, and the ground outside it at these distances (§2.1). */
export const CURTAIN_STEP_METERS = 4;
export const OFFSETS_METERS = [10, 20, 40];
/** The ground counts as fallen when it is this far below the wall's footing 10 m out (§4). */
export const FALLEN_METERS = 3;
/** The ground outside stands above the wall's footing when it is this much higher 10 m out. */
export const HIGHER_METERS = 0.5;
/** A cliff: the first 2 m outward steeper than this (35°). */
export const CLIFF_GRADE = 0.7;
export const CLIFF_SEARCH_METERS = 200;
/** The way out of the gate is left as it is (§7.6): curtain points this near the gate are not counted. */
export const GATE_CLEAR_METERS = 12;

/** Points along a polyline every `step` metres (its vertices' straight runs). */
export function densify(line: readonly Point[], step: number, closed: boolean): { point: Point; normal: Point }[] {
  const out: { point: Point; normal: Point }[] = [],
    n = closed ? line.length : line.length - 1;
  for (let i = 0; i < n; i++) {
    const a = line[i],
      b = line[(i + 1) % line.length],
      len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const k = Math.max(1, Math.round(len / step)),
      normal: Point = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
    for (let j = 0; j < k; j++) {
      const t = (closed ? j + 0.5 : j) / k;
      out.push({ point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], normal });
    }
  }
  if (!closed && line.length) out.push({ point: line.at(-1)!, normal: [0, 0] });
  return out;
}

export const quantile = (values: number[], q: number, digits = 1) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return +sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))].toFixed(digits);
};
export const share = (values: boolean[]) =>
  values.length ? +(values.filter(Boolean).length / values.length).toFixed(3) : null;

/** The ground outside the curtain (§9: `flatBermShare`, `dropAt*`, `scarpDistance`). */
export function curtainMetrics(doc: VectorCityDocument, ring: Point[], gates: readonly Point[]) {
  const terrain = vectorTerrain(doc),
    h = terrain.heightAt,
    drops: number[][] = OFFSETS_METERS.map(() => []),
    cliffs: number[] = [],
    fallen: boolean[] = [],
    higher: boolean[] = [];
  // The ground the scarp leaves as it is (the way up and the gate approach, §7.6) is not counted where it lies.
  const scarp = doc.environment?.relief?.earthworks.find(w => w.kind === "scarp"),
    openings = scarp?.kind === "scarp" ? (scarp.openings ?? []) : [],
    nearOpening = (q: Point) =>
      openings.some(
        o => pointInPolygon(q, o) || densify(o, 2, true).some(s => Math.hypot(s.point[0] - q[0], s.point[1] - q[1]) < 8)
      );
  let water = 0,
    opened = 0,
    foldedBack = 0;
  for (const { point: p, normal } of densify(ring, CURTAIN_STEP_METERS, true)) {
    if (gates.some(gate => Math.hypot(p[0] - gate[0], p[1] - gate[1]) < GATE_CLEAR_METERS)) continue;
    let [nx, ny] = normal;
    if (pointInPolygon([p[0] + nx, p[1] + ny], ring)) [nx, ny] = [-nx, -ny];
    const out = (d: number): Point => [p[0] + nx * d, p[1] + ny * d],
      footing = h([p[0] - nx * 2, p[1] - ny * 2]);
    if (terrain.waterAt(out(10)) !== null) {
      water++;
      continue;
    }
    // A re-entrant curtain: 10 m out lies inside the castle again, its ground a floor, not what lies outside.
    if (pointInPolygon(out(10), ring)) {
      foldedBack++;
      continue;
    }
    if (openings.length && nearOpening(out(10))) {
      opened++;
      continue;
    }
    OFFSETS_METERS.forEach((d, i) => {
      drops[i].push(footing - h(out(d)));
    });
    fallen.push(footing - h(out(10)) >= FALLEN_METERS);
    higher.push(h(out(10)) - footing >= HIGHER_METERS);
    // The cliff, or the water's edge, whichever comes first (water guards the wall's foot as a cliff does).
    let cliff = CLIFF_SEARCH_METERS;
    for (let d = 1; d <= CLIFF_SEARCH_METERS; d++) {
      if (terrain.waterAt(out(d)) !== null || (h(out(d)) - h(out(d + 2))) / 2 > CLIFF_GRADE) {
        cliff = d;
        break;
      }
    }
    cliffs.push(cliff);
  }
  return {
    samples: cliffs.length,
    overWater: water,
    opened,
    foldedBack,
    flatBermShare: share(fallen.map(f => !f)),
    higherOutsideShare: share(higher),
    dropAt10: quantile(drops[0], 0.5),
    dropAt20: quantile(drops[1], 0.5),
    dropAt40: quantile(drops[2], 0.5),
    scarpDistance: quantile(cliffs, 0.5),
    scarpDistanceP90: quantile(cliffs, 0.9),
    cliffBeyond20Share: share(cliffs.map(d => d > 20)),
    cliffBeyond40Share: share(cliffs.map(d => d > 40))
  };
}
