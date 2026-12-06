import * as THREE from "three";
import type { Point } from "@/city-editor/types/primitives";

/** Floats a projected surface may hold (200,000 triangles). */
const RENDER_BUDGET = 1800000;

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
  const split = (a: Vertex, b: Vertex, c: Vertex, depth: number) => {
    if (out.length > RENDER_BUDGET) throw Error("terrain-render-budget");
    const length = (p: Vertex, q: Vertex) => Math.hypot(p[0] - q[0], p[2] - q[2]);
    const edges = [length(a, b), length(b, c), length(c, a)],
      longest = Math.max(...edges);
    if (depth >= 12) {
      for (const v of [a, b, c]) out.push(v[0], v[1] + sample(v[0], v[2]), v[2]);
      return;
    }
    if (longest <= spacing) {
      const ha = sample(a[0], a[2]),
        hb = sample(b[0], b[2]),
        hc = sample(c[0], c[2]),
        // How far the ground leaves the flat triangle at its edges' midpoints: a cut or retaining edge crossing the
        // triangle bends it by half its height there, a plain slope (however steep) not at all.
        bend = !refine
          ? 0
          : Math.max(
              Math.abs(sample((a[0] + b[0]) / 2, (a[2] + b[2]) / 2) - (ha + hb) / 2),
              Math.abs(sample((b[0] + c[0]) / 2, (b[2] + c[2]) / 2) - (hb + hc) / 2),
              Math.abs(sample((c[0] + a[0]) / 2, (c[2] + a[2]) / 2) - (hc + ha) / 2)
            );
      // Refine triangles straddling a cut or retaining edge so a coarse chord does not drape over levelled buildings.
      if (longest <= minCutSpacing || bend <= 0.2) {
        out.push(a[0], a[1] + ha, a[2], b[0], b[1] + hb, b[2], c[0], c[1] + hc, c[2]);
        return;
      }
    }
    const i = edges.indexOf(longest),
      u = [a, b, c][i],
      v = [b, c, a][i],
      w = [c, a, b][i],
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
