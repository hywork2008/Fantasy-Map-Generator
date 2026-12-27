import * as THREE from "three";
import type { Point } from "@/city-editor/types/primitives";

/** Floats a projected surface may hold (200,000 triangles). */
const RENDER_BUDGET = 1800000;
/** Halvings of one source triangle: each of its edges some ten times over. */
const MAX_DEPTH = 32;

/**
 * Subdivide only derived triangles. Analytical paths and saved footprint boundaries never move. A surface too large to
 * refine down to every cut and retaining edge in it (a field crossed by many roads on a slope) is projected at the
 * lattice spacing alone, then at twice and four times it, rather than leaving the view without it.
 */
export function projectTerrainGeometry(
  source: THREE.BufferGeometry,
  heightAt: (p: Point) => number,
  spacing = 8
): THREE.BufferGeometry {
  for (const [scale, refine] of [
    [1, true],
    [1, false],
    [2, false],
    [4, false]
  ] as const)
    try {
      return project(source, heightAt, spacing * scale, refine);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "terrain-render-budget" || scale === 4) throw error;
    }
  throw Error("terrain-render-budget");
}

function project(
  source: THREE.BufferGeometry,
  heightAt: (p: Point) => number,
  spacing: number,
  refine: boolean
): THREE.BufferGeometry {
  const original = source.index ? source.toNonIndexed() : source,
    attribute = original.getAttribute("position"),
    out: number[] = [],
    heights = new Map<string, number>();
  const sample = (x: number, z: number) => {
    const key = `${Math.round(x * 100)},${Math.round(z * 100)}`;
    let h = heights.get(key);
    if (h === undefined) {
      h = heightAt([x, -z]);
      heights.set(key, h);
    }
    return h;
  };
  type Vertex = [number, number, number];
  const minCutSpacing = Math.min(spacing, 1);
  const length = (p: Vertex, q: Vertex) => Math.hypot(p[0] - q[0], p[2] - q[2]);
  /**
   * Whether an edge must be halved: it is longer than the spacing, or the ground leaves its chord. A cut or retaining edge
   * crossing it bends it by half its height at the midpoint, a plain slope (however steep) not at all; a bank's lip can
   * show little at the midpoint, so a longer edge that bends at all is also looked at a quarter in from either end.
   */
  const splits = (p: Vertex, q: Vertex, long: number) => {
    if (long > spacing) return true;
    if (!refine || long <= minCutSpacing) return false;
    const hp = sample(p[0], p[2]),
      hq = sample(q[0], q[2]),
      bend = (t: number) => Math.abs(sample(p[0] + (q[0] - p[0]) * t, p[2] + (q[2] - p[2]) * t) - (hp + (hq - hp) * t));
    const middle = bend(0.5);
    if (middle > 0.2) return true;
    return middle > 0.05 && long > 2 * minCutSpacing && (bend(0.25) > 0.15 || bend(0.75) > 0.15);
  };
  // Each edge is judged by itself, so the triangles on its two sides halve it at the same points and no slit opens.
  const split = (a: Vertex, b: Vertex, c: Vertex, depth: number) => {
    if (out.length > RENDER_BUDGET) throw Error("terrain-render-budget");
    const corners = [a, b, c];
    let at = -1,
      longest = 0;
    if (depth < MAX_DEPTH)
      for (let i = 0; i < 3; i++) {
        const long = length(corners[i], corners[(i + 1) % 3]);
        if (long > longest && splits(corners[i], corners[(i + 1) % 3], long)) {
          at = i;
          longest = long;
        }
      }
    if (at < 0) {
      for (const v of corners) out.push(v[0], v[1] + sample(v[0], v[2]), v[2]);
      return;
    }
    const u = corners[at],
      v = corners[(at + 1) % 3],
      w = corners[(at + 2) % 3],
      mid: Vertex = [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2, (u[2] + v[2]) / 2];
    split(u, mid, w, depth + 1);
    split(mid, v, w, depth + 1);
  };
  try {
    for (let i = 0; i < attribute.count; i += 3) {
      const v = (j: number): Vertex => [attribute.getX(j), attribute.getY(j), attribute.getZ(j)];
      split(v(i), v(i + 1), v(i + 2), 0);
    }
    const result = new THREE.BufferGeometry();
    result.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
    result.computeVertexNormals();
    return result;
  } finally {
    if (original !== source) original.dispose();
  }
}
