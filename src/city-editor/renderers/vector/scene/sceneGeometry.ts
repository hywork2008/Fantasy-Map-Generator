import * as THREE from "three";
import type { VectorRenderSurface } from "../renderDataTypes";

export function shape(p: VectorRenderSurface["polygons"][number], origin: readonly [number, number]) {
  const local = (p: readonly number[]) => new THREE.Vector2(p[0] - origin[0], p[1] - origin[1]);
  const path = new THREE.Shape(p.outer.map(local));
  for (const h of p.holes) path.holes.push(new THREE.Path(h.map(local)));
  return path;
}

export function elevatedGeometry(
  polygon: VectorRenderSurface["polygons"][number],
  levels: NonNullable<VectorRenderSurface["elevations"]>[number],
  origin: readonly [number, number],
  datum: number
) {
  const rings = [polygon.outer, ...polygon.holes];
  const vertices = rings.flat();
  const triangles = THREE.ShapeUtils.triangulateShape(
    rings[0].map(p => new THREE.Vector2(...p)),
    rings.slice(1).map(r => r.map(p => new THREE.Vector2(...p)))
  );
  const count = vertices.length,
    indices: number[] = [];
  const volume = levels.top.some((h, i) => Math.abs(h - levels.bottom[i]) > 1e-9);
  for (const [a, b, c] of triangles) {
    indices.push(a, b, c);
    if (volume) indices.push(c + count, b + count, a + count);
  }
  let offset = 0;
  for (const ring of volume ? rings : []) {
    for (let i = 0; i < ring.length; i++) {
      const a = offset + i,
        b = offset + ((i + 1) % ring.length);
      indices.push(a, b, a + count, b, b + count, a + count);
    }
    offset += ring.length;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      (volume ? [levels.top, levels.bottom] : [levels.top]).flatMap(values =>
        vertices.flatMap((p, i) => [p[0] - origin[0], values[i] - datum, -p[1] + origin[1]])
      ),
      3
    )
  );
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export interface HouseBatch {
  positions: number[];
  ids: string[];
  firstTriangles: number[];
  triangles: number;
  color: string;
}
/** Appends one house prism as plain triangles, so a hit's `faceIndex` maps back to the house. */

export function appendHousePrism(
  batch: HouseBatch,
  id: string,
  polygon: VectorRenderSurface["polygons"][number],
  bottom: number,
  top: number,
  origin: readonly [number, number]
) {
  const rings = [polygon.outer, ...polygon.holes],
    vertices = rings.flat(),
    out = batch.positions,
    before = batch.triangles;
  const push = (p: readonly number[], y: number) => out.push(p[0] - origin[0], y, -p[1] + origin[1]);
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(
    rings[0].map(p => new THREE.Vector2(...p)),
    rings.slice(1).map(r => r.map(p => new THREE.Vector2(...p)))
  )) {
    push(vertices[a], top);
    push(vertices[b], top);
    push(vertices[c], top);
    batch.triangles++;
  }
  for (const ring of rings)
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length];
      push(a, bottom);
      push(b, bottom);
      push(b, top);
      push(a, bottom);
      push(b, top);
      push(a, top);
      batch.triangles += 2;
    }
  if (batch.triangles > before) {
    batch.ids.push(id);
    batch.firstTriangles.push(before);
  }
}
