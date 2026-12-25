import * as THREE from "three";
import {
  type DirtyGridBounds,
  sampleHeightmapGrid,
  type TerrainBrushFalloff,
  type TerrainBrushKind
} from "@/city-editor/generators/vector/editing/terrainSculpt";
import type { HeightmapGrid } from "@/city-editor/generators/vector/terrain/heightmapEngine";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorWaterSource } from "@/city-editor/types/vector/relief";

export interface VectorSculptBrushCursor {
  kind: TerrainBrushKind;
  center: Point;
  radiusMeters: number;
  falloff: TerrainBrushFalloff;
  /** Start point when dragging a `ramp` corridor. */
  rampStart?: Point;
  /** Height sampler for draping the ring on the terrain surface. */
  heightAt: (point: Point) => number;
}

const BRUSH_RING_SEGMENTS = 48;
const FLAT_PREVIEW_GRID_SIZE = 65;

const BRUSH_COLORS: Record<TerrainBrushKind, number> = {
  raise: 0x2fa85b,
  lower: 0xe0652b,
  smooth: 0x2fa8a8,
  flatten: 0x2f7cd6,
  steep: 0xb83c7a,
  erode: 0x9c7b38,
  ramp: 0xe0b12b
};

const clamp = (value: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, value));

/** Computes linear vertex color matching `terrainMesh.ts` (`earthOrRock`). */
export function earthOrRockLinearColor(slope: number, out = new THREE.Color()): THREE.Color {
  const rock = clamp((slope - 0.7) / 0.5, 0, 1);
  const r = 0.925 + (0.55 - 0.925) * rock;
  const g = 0.902 + (0.54 - 0.902) * rock;
  const b = 0.851 + (0.52 - 0.851) * rock;
  return out.setRGB(r, g, b, THREE.SRGBColorSpace);
}

/**
 * Patches only vertices inside the dirty bounds on an existing relief ground mesh
 * so 3D sculpting stays responsive (< 8 ms/frame) without full scene rebuilds.
 */
export function patchGroundGeometryFromGrid(
  ground: THREE.Mesh,
  groupPosition: THREE.Vector3,
  grid: HeightmapGrid,
  dirty: DirtyGridBounds
): number {
  if (!ground.userData.hasReliefTerrain) return 0;
  const pos = ground.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
  if (!pos) return 0;
  const normal = ground.geometry.getAttribute("normal") as THREE.BufferAttribute | undefined;
  const color = ground.geometry.getAttribute("color") as THREE.BufferAttribute | undefined;

  const pad = grid.spacingMeters;
  const minX = dirty.minX - pad;
  const maxX = dirty.maxX + pad;
  const minY = dirty.minY - pad;
  const maxY = dirty.maxY + pad;
  const step = Math.max(1, grid.spacingMeters * 0.5);
  const tmpColor = new THREE.Color();
  let updated = 0;

  for (let i = 0; i < pos.count; i++) {
    const cx = pos.getX(i) + groupPosition.x;
    const cy = -(pos.getZ(i) + groupPosition.z);
    if (cx < minX || cx > maxX || cy < minY || cy > maxY) continue;

    const h = sampleHeightmapGrid(grid, [cx, cy]);
    pos.setY(i, h - 0.01 - groupPosition.y);

    if (normal || color) {
      const gx = (sampleHeightmapGrid(grid, [cx + step, cy]) - sampleHeightmapGrid(grid, [cx - step, cy])) / (2 * step);
      const gy = (sampleHeightmapGrid(grid, [cx, cy + step]) - sampleHeightmapGrid(grid, [cx, cy - step])) / (2 * step);
      if (normal) {
        const len = Math.hypot(gx, 1, gy) || 1;
        normal.setXYZ(i, -gx / len, 1 / len, gy / len);
      }
      if (color) {
        earthOrRockLinearColor(Math.hypot(gx, gy), tmpColor);
        color.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b);
      }
    }
    updated++;
  }

  if (updated > 0) {
    pos.needsUpdate = true;
    if (normal) normal.needsUpdate = true;
    if (color) color.needsUpdate = true;
    ground.geometry.computeBoundingSphere();
  }
  return updated;
}

function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse(obj => {
    const renderable = obj as THREE.Mesh | THREE.Line;
    if (renderable.geometry) renderable.geometry.dispose();
    const mat = renderable.material;
    if (Array.isArray(mat)) {
      for (const m of mat) m.dispose();
    } else if (mat) {
      mat.dispose();
    }
  });
}

/** Creates the 3D sculpt overlay group (brush rings, water source pins, flood preview plane, flat preview). */
export function createVectorSculptOverlay(extentMeters: number) {
  const group = new THREE.Group();
  group.name = "vector-sculpt-overlay";

  // 1) Brush outer ring, plateau inner ring, and ramp corridor lines (`THREE.Line` for WebGPU compatibility).
  const outerGeo = new THREE.BufferGeometry();
  outerGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array((BRUSH_RING_SEGMENTS + 1) * 3), 3));
  const outerMat = new THREE.LineBasicMaterial({ color: BRUSH_COLORS.raise, depthTest: false, transparent: true });
  const outerRing = new THREE.Line(outerGeo, outerMat);
  outerRing.renderOrder = 950;
  outerRing.visible = false;

  const innerGeo = new THREE.BufferGeometry();
  innerGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array((BRUSH_RING_SEGMENTS + 1) * 3), 3));
  const innerMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    depthTest: false,
    transparent: true,
    opacity: 0.7
  });
  const innerRing = new THREE.Line(innerGeo, innerMat);
  innerRing.renderOrder = 951;
  innerRing.visible = false;

  const rampGeo = new THREE.BufferGeometry();
  rampGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6 * 3), 3));
  const rampMat = new THREE.LineBasicMaterial({ color: BRUSH_COLORS.ramp, depthTest: false, transparent: true });
  const rampLines = new THREE.LineSegments(rampGeo, rampMat);
  rampLines.renderOrder = 952;
  rampLines.visible = false;

  // 2) Water source pins & ripple rings.
  const sourcesGroup = new THREE.Group();
  sourcesGroup.name = "vector-water-sources";

  // 3) Semi-transparent flood level preview plane.
  const floodGeo = new THREE.PlaneGeometry(Math.max(100, extentMeters), Math.max(100, extentMeters));
  floodGeo.rotateX(-Math.PI / 2);
  const floodMat = new THREE.MeshBasicMaterial({
    color: 0x3b82f6,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const floodPlane = new THREE.Mesh(floodGeo, floodMat);
  floodPlane.name = "vector-flood-preview";
  floodPlane.renderOrder = 900;
  floodPlane.visible = false;

  // 4) Temporary live terrain mesh when sculpting an initially flat document without `data.terrain`.
  let flatPreviewMesh: THREE.Mesh | undefined;
  let flatExtentKey = 0;

  group.add(outerRing, innerRing, rampLines, sourcesGroup, floodPlane);

  const fillRing = (attr: THREE.BufferAttribute, center: Point, radius: number, heightAt: (p: Point) => number) => {
    for (let i = 0; i <= BRUSH_RING_SEGMENTS; i++) {
      const a = ((i % BRUSH_RING_SEGMENTS) / BRUSH_RING_SEGMENTS) * Math.PI * 2;
      const px = center[0] + Math.cos(a) * radius;
      const py = center[1] + Math.sin(a) * radius;
      attr.setXYZ(i, px, heightAt([px, py]) + 0.65, -py);
    }
    attr.needsUpdate = true;
  };

  const updateBrushCursor = (cursor: VectorSculptBrushCursor | null) => {
    if (!cursor) {
      outerRing.visible = false;
      innerRing.visible = false;
      rampLines.visible = false;
      return;
    }
    outerMat.color.setHex(BRUSH_COLORS[cursor.kind]);
    fillRing(
      outerGeo.getAttribute("position") as THREE.BufferAttribute,
      cursor.center,
      cursor.radiusMeters,
      cursor.heightAt
    );
    outerRing.visible = true;

    if (cursor.falloff === "plateau") {
      fillRing(
        innerGeo.getAttribute("position") as THREE.BufferAttribute,
        cursor.center,
        cursor.radiusMeters * 0.6,
        cursor.heightAt
      );
      innerRing.visible = true;
    } else {
      innerRing.visible = false;
    }

    if (cursor.kind === "ramp" && cursor.rampStart) {
      const [ax, ay] = cursor.rampStart;
      const [bx, by] = cursor.center;
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * cursor.radiusMeters;
      const ny = (dx / len) * cursor.radiusMeters;
      const attr = rampGeo.getAttribute("position") as THREE.BufferAttribute;
      const pts: Point[] = [
        [ax, ay],
        [bx, by],
        [ax + nx, ay + ny],
        [bx + nx, by + ny],
        [ax - nx, ay - ny],
        [bx - nx, by - ny]
      ];
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        attr.setXYZ(i, p[0], cursor.heightAt(p) + 0.7, -p[1]);
      }
      attr.needsUpdate = true;
      rampLines.visible = true;
    } else {
      rampLines.visible = false;
    }
  };

  const setWaterSources = (
    sources: readonly VectorWaterSource[],
    selectedId: string | null,
    heightAt: (point: Point) => number
  ) => {
    for (const child of [...sourcesGroup.children]) {
      sourcesGroup.remove(child);
      disposeObjectTree(child);
    }
    for (const src of sources) {
      const isSelected = src.id === selectedId;
      const baseColor = isSelected ? 0x47e8ff : src.kind === "inflow" ? 0x38bdf8 : 0x2563eb;
      const y = heightAt(src.position) + 0.4;
      const holder = new THREE.Group();
      holder.position.set(src.position[0], y, -src.position[1]);
      holder.userData.waterSourceId = src.id;

      const pinGeo = new THREE.CylinderGeometry(1.4, 0.5, 7, 10);
      const pinMat = new THREE.MeshBasicMaterial({ color: baseColor });
      const pin = new THREE.Mesh(pinGeo, pinMat);
      pin.position.y = 3.5;
      pin.userData.waterSourceId = src.id;

      const headGeo = new THREE.SphereGeometry(isSelected ? 2.8 : 2.1, 12, 10);
      const headMat = new THREE.MeshBasicMaterial({ color: isSelected ? 0xffffff : baseColor });
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.y = 7.4;
      head.userData.waterSourceId = src.id;

      const ringRadius = clamp(4 + Math.sqrt(Math.max(0.1, src.discharge)) * 2.5, 5, 22);
      const ringGeo = new THREE.BufferGeometry();
      const ringPts = new Float32Array((24 + 1) * 3);
      for (let i = 0; i <= 24; i++) {
        const a = ((i % 24) / 24) * Math.PI * 2;
        ringPts[i * 3] = Math.cos(a) * ringRadius;
        ringPts[i * 3 + 1] = 0.25;
        ringPts[i * 3 + 2] = -Math.sin(a) * ringRadius;
      }
      ringGeo.setAttribute("position", new THREE.BufferAttribute(ringPts, 3));
      const ringMat = new THREE.LineBasicMaterial({ color: baseColor });
      const ring = new THREE.Line(ringGeo, ringMat);
      ring.userData.waterSourceId = src.id;

      holder.add(pin, head, ring);
      sourcesGroup.add(holder);
    }
  };

  const pickWaterSource = (raycaster: THREE.Raycaster): string | null => {
    if (!sourcesGroup.children.length) return null;
    const hits = raycaster.intersectObjects(sourcesGroup.children, true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj) {
        if (typeof obj.userData.waterSourceId === "string") return obj.userData.waterSourceId;
        obj = obj.parent;
      }
    }
    return null;
  };

  const setFloodPreview = (levelMeters: number | null, extent: number, center: Point) => {
    if (levelMeters === null || !Number.isFinite(levelMeters)) {
      floodPlane.visible = false;
      return;
    }
    const scale = Math.max(100, extent) / Math.max(100, extentMeters);
    floodPlane.scale.set(scale, 1, scale);
    floodPlane.position.set(center[0], levelMeters, -center[1]);
    floodPlane.visible = true;
  };

  const updateFlatLivePreview = (grid: HeightmapGrid) => {
    const extent = grid.spacingMeters * (grid.columns - 1);
    const n = FLAT_PREVIEW_GRID_SIZE;
    if (!flatPreviewMesh || Math.abs(flatExtentKey - extent) > 1e-3) {
      if (flatPreviewMesh) {
        group.remove(flatPreviewMesh);
        disposeObjectTree(flatPreviewMesh);
      }
      const geo = new THREE.BufferGeometry();
      const count = n * n;
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
      geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
      const indices: number[] = [];
      for (let r = 0; r < n - 1; r++) {
        for (let c = 0; c < n - 1; c++) {
          const i00 = r * n + c;
          const i10 = i00 + 1;
          const i01 = i00 + n;
          const i11 = i01 + 1;
          indices.push(i00, i10, i11, i00, i11, i01);
        }
      }
      geo.setIndex(indices);
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
      flatPreviewMesh = new THREE.Mesh(geo, mat);
      flatPreviewMesh.name = "vector-flat-sculpt-preview";
      flatExtentKey = extent;
      group.add(flatPreviewMesh);
    }

    const pos = flatPreviewMesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    const normal = flatPreviewMesh.geometry.getAttribute("normal") as THREE.BufferAttribute;
    const color = flatPreviewMesh.geometry.getAttribute("color") as THREE.BufferAttribute;
    const step = extent / (n - 1);
    const dStep = Math.max(1, grid.spacingMeters * 0.5);
    const tmpColor = new THREE.Color();

    for (let r = 0; r < n; r++) {
      const cy = grid.origin[1] + r * step;
      for (let c = 0; c < n; c++) {
        const cx = grid.origin[0] + c * step;
        const idx = r * n + c;
        const h = sampleHeightmapGrid(grid, [cx, cy]);
        pos.setXYZ(idx, cx, h + 0.02, -cy);
        const gx =
          (sampleHeightmapGrid(grid, [cx + dStep, cy]) - sampleHeightmapGrid(grid, [cx - dStep, cy])) / (2 * dStep);
        const gy =
          (sampleHeightmapGrid(grid, [cx, cy + dStep]) - sampleHeightmapGrid(grid, [cx, cy - dStep])) / (2 * dStep);
        const len = Math.hypot(gx, 1, gy) || 1;
        normal.setXYZ(idx, -gx / len, 1 / len, gy / len);
        earthOrRockLinearColor(Math.hypot(gx, gy), tmpColor);
        color.setXYZ(idx, tmpColor.r, tmpColor.g, tmpColor.b);
      }
    }
    pos.needsUpdate = true;
    normal.needsUpdate = true;
    color.needsUpdate = true;
    flatPreviewMesh.geometry.computeBoundingSphere();
    flatPreviewMesh.visible = true;
  };

  const clearFlatLivePreview = () => {
    if (flatPreviewMesh) flatPreviewMesh.visible = false;
  };

  return {
    group,
    updateBrushCursor,
    setWaterSources,
    pickWaterSource,
    setFloodPreview,
    updateFlatLivePreview,
    clearFlatLivePreview,
    dispose() {
      disposeObjectTree(group);
      flatPreviewMesh = undefined;
    }
  };
}
