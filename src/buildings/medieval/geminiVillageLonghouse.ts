import * as THREE from "three";
import type { Author } from "@/buildings/authors";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";

export const GEMINI_VILLAGE_LONGHOUSE_AUTHOR: Author = "Gemini 4 Neon";

export type GeminiLonghouseProfile =
  | "atlantic"
  | "northern-wooded"
  | "northern-urban"
  | "stone-upland"
  | "mediterranean";

export type GeminiLonghouseQuality = "low" | "high";

export interface GeminiLonghouseSpec {
  profile: GeminiLonghouseProfile;
  length: number;
  width: number;
  entrance?: "eave" | "gable";
  homeEnd?: "right" | "left";
}

type Vec3 = readonly [number, number, number];

interface ProfilePalette {
  plinth: number;
  wall: number;
  wallAlt: number;
  timber: number;
  timberDark: number;
  roof: number;
  roofShadow: number;
  ridge: number;
  door: number;
  shutter: number;
  iron: number;
  stoneAccent: number;
  opening: number;
  soot: number;
  rope: number;
  straw: number;
}

interface ProfileMetrics {
  wallHeight: number;
  plinthHeight: number;
  roofPitchDeg: number;
  eaveOverhangX: number;
  eaveOverhangZ: number;
  roofThickness: number;
  /** 0 = pure gable, 0.3..0.4 = half-hipped (clipped gable), 1.0 = full hipped. */
  hipRatio: number;
  battered: boolean;
  palette: ProfilePalette;
}

const PROFILES: Record<GeminiLonghouseProfile, ProfileMetrics> = {
  atlantic: {
    wallHeight: 2.05,
    plinthHeight: 0.36,
    roofPitchDeg: 48,
    eaveOverhangX: 0.44,
    eaveOverhangZ: 0.5,
    roofThickness: 0.38,
    hipRatio: 0.3,
    battered: false,
    palette: {
      plinth: 0x857f72,
      wall: 0xd8cbb2,
      wallAlt: 0xcabca0,
      timber: 0x5f432d,
      timberDark: 0x453020,
      roof: 0x917d52,
      roofShadow: 0x7b6942,
      ridge: 0x6c5b38,
      door: 0x6b4b32,
      shutter: 0x583e2a,
      iron: 0x3a3b38,
      stoneAccent: 0x969083,
      opening: 0x26211c,
      soot: 0x3a342e,
      rope: 0xa6926c,
      straw: 0xc5ad6a
    }
  },
  "northern-wooded": {
    wallHeight: 2.12,
    plinthHeight: 0.28,
    roofPitchDeg: 45,
    eaveOverhangX: 0.58,
    eaveOverhangZ: 0.54,
    roofThickness: 0.2,
    hipRatio: 0,
    battered: false,
    palette: {
      plinth: 0x74726c,
      wall: 0x8b6541,
      wallAlt: 0x7a5737,
      timber: 0x63442a,
      timberDark: 0x4a331f,
      roof: 0x5e4c3d,
      roofShadow: 0x4c3d31,
      ridge: 0x473629,
      door: 0x6b4a2e,
      shutter: 0x593d25,
      iron: 0x383a39,
      stoneAccent: 0x86847d,
      opening: 0x221d18,
      soot: 0x352f29,
      rope: 0x9e8963,
      straw: 0xbba464
    }
  },
  "northern-urban": {
    wallHeight: 2.24,
    plinthHeight: 0.42,
    roofPitchDeg: 49,
    eaveOverhangX: 0.42,
    eaveOverhangZ: 0.46,
    roofThickness: 0.34,
    hipRatio: 0.36,
    battered: false,
    palette: {
      plinth: 0x7e6859,
      wall: 0xded7c6,
      wallAlt: 0xcfc7b4,
      timber: 0x433124,
      timberDark: 0x32241a,
      roof: 0x86744e,
      roofShadow: 0x71603f,
      ridge: 0x615235,
      door: 0x64462e,
      shutter: 0x513825,
      iron: 0x363735,
      stoneAccent: 0x958272,
      opening: 0x231f1b,
      soot: 0x37322c,
      rope: 0xa28e68,
      straw: 0xc2aa68
    }
  },
  "stone-upland": {
    wallHeight: 1.94,
    plinthHeight: 0.34,
    roofPitchDeg: 43,
    eaveOverhangX: 0.32,
    eaveOverhangZ: 0.34,
    roofThickness: 0.36,
    hipRatio: 1,
    battered: true,
    palette: {
      plinth: 0x74726b,
      wall: 0x86837b,
      wallAlt: 0x76736c,
      timber: 0x5c4330,
      timberDark: 0x463324,
      roof: 0x7c6d4c,
      roofShadow: 0x695b3e,
      ridge: 0x5c4f35,
      door: 0x5b422f,
      shutter: 0x4c3727,
      iron: 0x393a38,
      stoneAccent: 0x9a978e,
      opening: 0x22201d,
      soot: 0x34312d,
      rope: 0xa89570,
      straw: 0xb7a063
    }
  },
  mediterranean: {
    wallHeight: 2.32,
    plinthHeight: 0.36,
    roofPitchDeg: 25,
    eaveOverhangX: 0.46,
    eaveOverhangZ: 0.5,
    roofThickness: 0.18,
    hipRatio: 0,
    battered: false,
    palette: {
      plinth: 0xa39782,
      wall: 0xe0d1b5,
      wallAlt: 0xd1bfa0,
      timber: 0x664932,
      timberDark: 0x4e3724,
      roof: 0xaa5d41,
      roofShadow: 0x924d35,
      ridge: 0xb96c4d,
      door: 0x6b4d34,
      shutter: 0x5b6c52,
      iron: 0x3b3a37,
      stoneAccent: 0xb3a792,
      opening: 0x29231d,
      soot: 0x403831,
      rope: 0xab9772,
      straw: 0xcab474
    }
  }
};

/**
 * Color-batched flat-shaded geometry builder with strict outward-facing winding.
 * Keeps draw calls small while giving every structural element crisp Lambert shading.
 */
class SolidBuilder {
  private readonly buckets = new Map<number, number[]>();

  private bucket(color: number): number[] {
    let arr = this.buckets.get(color);
    if (!arr) {
      arr = [];
      this.buckets.set(color, arr);
    }
    return arr;
  }

  tri(a: Vec3, b: Vec3, c: Vec3, color: number): void {
    const arr = this.bucket(color);
    arr.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  }

  /** Counter-clockwise quad (a -> b -> c -> d) viewed from outside. */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: number): void {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }

  /** Axis-aligned or Y/Z/X-rotated box centred at (cx, cy, cz). */
  box(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    color: number,
    rot: Vec3 = [0, 0, 0]
  ): void {
    const hx = sx / 2;
    const hy = sy / 2;
    const hz = sz / 2;
    const raw: Vec3[] = [
      [-hx, -hy, hz],
      [hx, -hy, hz],
      [hx, hy, hz],
      [-hx, hy, hz],
      [-hx, -hy, -hz],
      [hx, -hy, -hz],
      [hx, hy, -hz],
      [-hx, hy, -hz]
    ];
    const hasRot = rot[0] !== 0 || rot[1] !== 0 || rot[2] !== 0;
    const euler = hasRot ? new THREE.Euler(rot[0], rot[1], rot[2], "YXZ") : null;
    const v = new THREE.Vector3();
    const pts: Vec3[] = raw.map(([x, y, z]) => {
      if (euler) {
        v.set(x, y, z).applyEuler(euler);
        return [v.x + cx, v.y + cy, v.z + cz];
      }
      return [x + cx, y + cy, z + cz];
    });
    // +Z, -Z, +X, -X, +Y, -Y (all CCW from outside)
    this.quad(pts[0], pts[1], pts[2], pts[3], color);
    this.quad(pts[5], pts[4], pts[7], pts[6], color);
    this.quad(pts[1], pts[5], pts[6], pts[2], color);
    this.quad(pts[4], pts[0], pts[3], pts[7], color);
    this.quad(pts[3], pts[2], pts[6], pts[7], color);
    this.quad(pts[4], pts[5], pts[1], pts[0], color);
  }

  /** Rectangular timber beam connecting p0 to p1. */
  beam(p0: Vec3, p1: Vec3, width: number, depth: number, color: number): void {
    const a = new THREE.Vector3(...p0);
    const b = new THREE.Vector3(...p1);
    const dir = b.clone().sub(a);
    const len = dir.length();
    if (len < 1e-4) return;
    dir.divideScalar(len);
    const up = Math.abs(dir.y) > 0.96 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const side1 = new THREE.Vector3()
      .crossVectors(dir, up)
      .normalize()
      .multiplyScalar(width / 2);
    const side2 = new THREE.Vector3()
      .crossVectors(side1, dir)
      .normalize()
      .multiplyScalar(depth / 2);

    const ring = (base: THREE.Vector3): Vec3[] => [
      [base.x - side1.x - side2.x, base.y - side1.y - side2.y, base.z - side1.z - side2.z],
      [base.x + side1.x - side2.x, base.y + side1.y - side2.y, base.z + side1.z - side2.z],
      [base.x + side1.x + side2.x, base.y + side1.y + side2.y, base.z + side1.z + side2.z],
      [base.x - side1.x + side2.x, base.y - side1.y + side2.y, base.z - side1.z + side2.z]
    ];
    const r0 = ring(a);
    const r1 = ring(b);
    for (let i = 0; i < 4; i++) {
      const n = (i + 1) % 4;
      this.quad(r0[i], r0[n], r1[n], r1[i], color);
    }
    this.quad(r0[3], r0[2], r0[1], r0[0], color);
    this.quad(r1[0], r1[1], r1[2], r1[3], color);
  }

  /** Tapered cylinder between p0 and p1. */
  cylinder(p0: Vec3, p1: Vec3, r0: number, r1: number, segments: number, color: number): void {
    const a = new THREE.Vector3(...p0);
    const b = new THREE.Vector3(...p1);
    const dir = b.clone().sub(a);
    const len = dir.length();
    if (len < 1e-4) return;
    dir.divideScalar(len);
    const ref = Math.abs(dir.y) > 0.96 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const u = new THREE.Vector3().crossVectors(dir, ref).normalize();
    const v = new THREE.Vector3().crossVectors(dir, u).normalize();

    const ring0: Vec3[] = [];
    const ring1: Vec3[] = [];
    for (let i = 0; i < segments; i++) {
      const angle = (i / segments) * Math.PI * 2;
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      const ox = u.x * ca + v.x * sa;
      const oy = u.y * ca + v.y * sa;
      const oz = u.z * ca + v.z * sa;
      ring0.push([a.x + ox * r0, a.y + oy * r0, a.z + oz * r0]);
      ring1.push([b.x + ox * r1, b.y + oy * r1, b.z + oz * r1]);
    }
    for (let i = 0; i < segments; i++) {
      const n = (i + 1) % segments;
      this.quad(ring0[i], ring0[n], ring1[n], ring1[i], color);
      this.tri(p0, ring0[n], ring0[i], color);
      this.tri(p1, ring1[i], ring1[n], color);
    }
  }

  /** Frustum / battered rectangular solid from y0 to y1. */
  frustumBox(
    cx: number,
    cz: number,
    y0: number,
    y1: number,
    w0: number,
    d0: number,
    w1: number,
    d1: number,
    color: number
  ): void {
    const b: Vec3[] = [
      [cx - w0 / 2, y0, cz + d0 / 2],
      [cx + w0 / 2, y0, cz + d0 / 2],
      [cx + w0 / 2, y0, cz - d0 / 2],
      [cx - w0 / 2, y0, cz - d0 / 2]
    ];
    const t: Vec3[] = [
      [cx - w1 / 2, y1, cz + d1 / 2],
      [cx + w1 / 2, y1, cz + d1 / 2],
      [cx + w1 / 2, y1, cz - d1 / 2],
      [cx - w1 / 2, y1, cz - d1 / 2]
    ];
    for (let i = 0; i < 4; i++) {
      const n = (i + 1) % 4;
      this.quad(b[i], b[n], t[n], t[i], color);
    }
    this.quad(t[0], t[1], t[2], t[3], color);
    this.quad(b[3], b[2], b[1], b[0], color);
  }

  finish(name: string): CityStructureMeshes {
    const group = new THREE.Group();
    group.name = name;
    const pickables: THREE.Mesh[] = [];
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    for (const [color, positions] of this.buckets) {
      if (positions.length === 0) continue;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.computeVertexNormals();
      const material = new THREE.MeshLambertMaterial({ color });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `${name}-${color.toString(16).padStart(6, "0")}`;
      group.add(mesh);
      pickables.push(mesh);
      geometries.push(geometry);
      materials.push(material);
    }

    return {
      group,
      pickables,
      dispose() {
        for (const geometry of geometries) geometry.dispose();
        for (const material of materials) material.dispose();
      }
    };
  }
}

/**
 * Adds a gable, half-hipped (clipped gable), or full-hipped solid roof with thickness
 * so eaves, soffits and verges read cleanly from every angle.
 */
function addSolidRoof(
  b: SolidBuilder,
  length: number,
  width: number,
  eaveY: number,
  rise: number,
  thickness: number,
  hipRatio: number,
  roofColor: number,
  soffitColor: number,
  centerX = 0
): { ridgeHalfX: number; ridgeTopY: number } {
  const hx = length / 2;
  const xL = centerX - hx;
  const xR = centerX + hx;
  const hz = width / 2;
  const topY = eaveY + rise;
  const ridgeTopY = topY + thickness;

  // For full hip (hipRatio === 1), ridge recedes inward by hz; for half-hip, only top fraction recedes.
  const clampedHip = Math.max(0, Math.min(1, hipRatio));
  const hipInsetX = clampedHip === 0 ? 0 : Math.min(hx * 0.42, hz * (0.55 + 0.45 * clampedHip));
  const ridgeHalfX = Math.max(0.4, hx - hipInsetX);
  const rL = centerX - ridgeHalfX;
  const rR = centerX + ridgeHalfX;

  if (clampedHip === 0) {
    // Pure gable roof: thick folded slab with overhanging eaves and verges.
    const eaveDrop = thickness * 0.35;
    const outerEaveY = eaveY - eaveDrop;
    const topFrontL: Vec3 = [xL, outerEaveY + thickness, hz];
    const topFrontR: Vec3 = [xR, outerEaveY + thickness, hz];
    const topBackL: Vec3 = [xL, outerEaveY + thickness, -hz];
    const topBackR: Vec3 = [xR, outerEaveY + thickness, -hz];
    const topRidgeL: Vec3 = [xL, ridgeTopY, 0];
    const topRidgeR: Vec3 = [xR, ridgeTopY, 0];

    const botFrontL: Vec3 = [xL, outerEaveY, hz];
    const botFrontR: Vec3 = [xR, outerEaveY, hz];
    const botBackL: Vec3 = [xL, outerEaveY, -hz];
    const botBackR: Vec3 = [xR, outerEaveY, -hz];
    const botRidgeL: Vec3 = [xL, topY, 0];
    const botRidgeR: Vec3 = [xR, topY, 0];

    // Main upper slopes (+Z and -Z)
    b.quad(topFrontL, topFrontR, topRidgeR, topRidgeL, roofColor);
    b.quad(topBackR, topBackL, topRidgeL, topRidgeR, roofColor);
    // Underside soffits
    b.quad(botFrontR, botFrontL, botRidgeL, botRidgeR, soffitColor);
    b.quad(botBackL, botBackR, botRidgeR, botRidgeL, soffitColor);
    // Eave fascias (+Z and -Z)
    b.quad(botFrontL, botFrontR, topFrontR, topFrontL, soffitColor);
    b.quad(botBackR, botBackL, topBackL, topBackR, soffitColor);
    // Verge faces (+X and -X)
    b.quad(botFrontR, botRidgeR, topRidgeR, topFrontR, soffitColor);
    b.quad(botRidgeR, botBackR, topBackR, topRidgeR, soffitColor);
    b.quad(botRidgeL, botFrontL, topFrontL, topRidgeL, soffitColor);
    b.quad(botBackL, botRidgeL, topRidgeL, topBackL, soffitColor);
    return { ridgeHalfX: hx, ridgeTopY };
  }

  if (clampedHip >= 0.95) {
    // Full hipped roof (e.g. Dartmoor stone upland): thick four-sided hip.
    const outerEaveY = eaveY - thickness * 0.25;
    const tFL: Vec3 = [xL, outerEaveY + thickness, hz];
    const tFR: Vec3 = [xR, outerEaveY + thickness, hz];
    const tBR: Vec3 = [xR, outerEaveY + thickness, -hz];
    const tBL: Vec3 = [xL, outerEaveY + thickness, -hz];
    const tRL: Vec3 = [rL, ridgeTopY, 0];
    const tRR: Vec3 = [rR, ridgeTopY, 0];

    const bFL: Vec3 = [xL, outerEaveY, hz];
    const bFR: Vec3 = [xR, outerEaveY, hz];
    const bBR: Vec3 = [xR, outerEaveY, -hz];
    const bBL: Vec3 = [xL, outerEaveY, -hz];

    // Upper hipped slopes
    b.quad(tFL, tFR, tRR, tRL, roofColor);
    b.quad(tBR, tBL, tRL, tRR, roofColor);
    b.tri(tFR, tBR, tRR, roofColor);
    b.tri(tBL, tFL, tRL, roofColor);
    // Thick eave fascia around all 4 sides
    b.quad(bFL, bFR, tFR, tFL, soffitColor);
    b.quad(bFR, bBR, tBR, tFR, soffitColor);
    b.quad(bBR, bBL, tBL, tBR, soffitColor);
    b.quad(bBL, bFL, tFL, tBL, soffitColor);
    // Bottom closure
    b.quad(bBL, bBR, bFR, bFL, soffitColor);
    return { ridgeHalfX, ridgeTopY };
  }

  // Half-hipped / clipped gable roof (Krüppelwalm / English half-hip):
  // Lower gable rises vertically at xL/xR up to clipY, then hips inward to rL/rR at ridgeTopY.
  const clipFrac = 1 - clampedHip;
  const outerEaveY = eaveY - thickness * 0.3;
  const clipY = outerEaveY + thickness + rise * clipFrac;
  const clipZ = hz * (1 - clipFrac);

  const tFL: Vec3 = [xL, outerEaveY + thickness, hz];
  const tFR: Vec3 = [xR, outerEaveY + thickness, hz];
  const tBR: Vec3 = [xR, outerEaveY + thickness, -hz];
  const tBL: Vec3 = [xL, outerEaveY + thickness, -hz];
  const tCFL: Vec3 = [xL, clipY, clipZ];
  const tCFR: Vec3 = [xR, clipY, clipZ];
  const tCBR: Vec3 = [xR, clipY, -clipZ];
  const tCBL: Vec3 = [xL, clipY, -clipZ];
  const tRL: Vec3 = [rL, ridgeTopY, 0];
  const tRR: Vec3 = [rR, ridgeTopY, 0];

  const bFL: Vec3 = [xL, outerEaveY, hz];
  const bFR: Vec3 = [xR, outerEaveY, hz];
  const bBR: Vec3 = [xR, outerEaveY, -hz];
  const bBL: Vec3 = [xL, outerEaveY, -hz];
  const bCFL: Vec3 = [xL, clipY - thickness * 0.7, clipZ];
  const bCFR: Vec3 = [xR, clipY - thickness * 0.7, clipZ];
  const bCBR: Vec3 = [xR, clipY - thickness * 0.7, -clipZ];
  const bCBL: Vec3 = [xL, clipY - thickness * 0.7, -clipZ];

  // Front (+Z) and back (-Z) main slopes split cleanly at clip level
  b.quad(tFL, tFR, tCFR, tCFL, roofColor);
  b.quad(tCFL, tCFR, tRR, tRL, roofColor);
  b.quad(tBR, tBL, tCBL, tCBR, roofColor);
  b.quad(tCBR, tCBL, tRL, tRR, roofColor);
  // Clipped hip triangles at +X and -X
  b.tri(tCFR, tCBR, tRR, roofColor);
  b.tri(tCBL, tCFL, tRL, roofColor);
  // Eave fascias (+Z, -Z)
  b.quad(bFL, bFR, tFR, tFL, soffitColor);
  b.quad(bBR, bBL, tBL, tBR, soffitColor);
  // Verge thicknesses along lower gable ends + hipped eave lip
  b.quad(bFR, bCFR, tCFR, tFR, soffitColor);
  b.quad(bCFR, bCBR, tCBR, tCFR, soffitColor);
  b.quad(bCBR, bBR, tBR, tCBR, soffitColor);
  b.quad(bCFL, bFL, tFL, tCFL, soffitColor);
  b.quad(bCBL, bCFL, tCFL, tCBL, soffitColor);
  b.quad(bBL, bCBL, tCBL, tBL, soffitColor);
  // Underside closure at eave level
  b.quad(bBL, bBR, bFR, bFL, soffitColor);

  return { ridgeHalfX, ridgeTopY };
}

/** Adds gable infill triangles at both +/- X ends for gable or half-hipped roofs. */
function addGableWallTriangles(
  b: SolidBuilder,
  length: number,
  width: number,
  wallTopY: number,
  rise: number,
  hipRatio: number,
  color: number
): void {
  if (hipRatio >= 0.95) return;
  const hx = length / 2;
  const hz = width / 2;
  const clipFrac = hipRatio === 0 ? 1 : 1 - hipRatio;
  const topY = wallTopY + rise * clipFrac;
  const topZ = hz * (1 - clipFrac);

  for (const side of [-1, 1] as const) {
    const x = side * hx;
    if (hipRatio === 0) {
      const p0: Vec3 = [x, wallTopY, side > 0 ? hz : -hz];
      const p1: Vec3 = [x, wallTopY, side > 0 ? -hz : hz];
      const p2: Vec3 = [x, topY, 0];
      b.tri(p0, p1, p2, color);
    } else {
      const p0: Vec3 = [x, wallTopY, side > 0 ? hz : -hz];
      const p1: Vec3 = [x, wallTopY, side > 0 ? -hz : hz];
      const p2: Vec3 = [x, topY, side > 0 ? -topZ : topZ];
      const p3: Vec3 = [x, topY, side > 0 ? topZ : -topZ];
      b.quad(p0, p1, p2, p3, color);
    }
  }
}

/** Adds a recessed plank door with frame, lintel, optional threshold stone, strap hinges and timber hood. */
function addDoorway(
  b: SolidBuilder,
  face: "+z" | "-z" | "+x" | "-x",
  posAlongWall: number,
  wallOffset: number,
  doorW: number,
  doorH: number,
  palette: ProfilePalette,
  high: boolean,
  options: { doubleLeaf?: boolean; stoneLintel?: boolean; hood?: boolean; threshold?: boolean } = {}
): void {
  const frameT = 0.11;
  const frameDepth = 0.14;
  const leafDepth = 0.06;
  const isZ = face === "+z" || face === "-z";
  const sign = face === "+z" || face === "+x" ? 1 : -1;

  const placeBox = (along: number, y: number, out: number, w: number, h: number, d: number, color: number) => {
    if (isZ) {
      b.box(along, y, wallOffset + sign * out, w, h, d, color);
    } else {
      b.box(wallOffset + sign * out, y, along, d, h, w, color);
    }
  };

  // Dark recess and door leaf
  placeBox(posAlongWall, doorH / 2, 0.015, doorW, doorH, leafDepth, palette.door);
  // Left & right jambs (seated at y = 0)
  placeBox(
    posAlongWall - doorW / 2 - frameT / 2,
    (doorH + 0.04) / 2,
    0.04,
    frameT,
    doorH + 0.04,
    frameDepth,
    palette.timberDark
  );
  placeBox(
    posAlongWall + doorW / 2 + frameT / 2,
    (doorH + 0.04) / 2,
    0.04,
    frameT,
    doorH + 0.04,
    frameDepth,
    palette.timberDark
  );
  // Lintel
  placeBox(
    posAlongWall,
    doorH + (options.stoneLintel ? 0.11 : 0.07),
    0.05,
    doorW + frameT * 2 + (options.stoneLintel ? 0.24 : 0.08),
    options.stoneLintel ? 0.22 : 0.14,
    options.stoneLintel ? 0.2 : frameDepth + 0.02,
    options.stoneLintel ? palette.stoneAccent : palette.timberDark
  );

  // Double leaf vertical centre seam
  if (options.doubleLeaf) {
    placeBox(posAlongWall, doorH / 2, 0.048, 0.04, doorH - 0.04, 0.02, palette.opening);
  }

  // Threshold flagstone
  if (options.threshold) {
    placeBox(posAlongWall, 0.045, 0.24, doorW + 0.44, 0.09, 0.56, palette.stoneAccent);
  }

  // Timber rain hood over street entrance
  if (options.hood) {
    const hoodY = doorH + 0.26;
    const hoodW = doorW + 0.65;
    if (isZ) {
      b.box(posAlongWall, hoodY, wallOffset + sign * 0.34, hoodW, 0.09, 0.68, palette.roofShadow, [sign * 0.34, 0, 0]);
      for (const side of [-1, 1]) {
        const bx = posAlongWall + side * (doorW / 2 + 0.14);
        b.beam(
          [bx, doorH - 0.22, wallOffset + sign * 0.04],
          [bx, hoodY - 0.08, wallOffset + sign * 0.56],
          0.07,
          0.07,
          palette.timberDark
        );
      }
    } else {
      b.box(wallOffset + sign * 0.34, hoodY, posAlongWall, 0.68, 0.09, hoodW, palette.roofShadow, [0, 0, -sign * 0.34]);
      for (const side of [-1, 1]) {
        const bz = posAlongWall + side * (doorW / 2 + 0.14);
        b.beam(
          [wallOffset + sign * 0.04, doorH - 0.22, bz],
          [wallOffset + sign * 0.56, hoodY - 0.08, bz],
          0.07,
          0.07,
          palette.timberDark
        );
      }
    }
  }

  if (high) {
    // Horizontal ledges & iron strap hinges
    const hingeYs = [doorH * 0.24, doorH * 0.76];
    for (const hy of hingeYs) {
      placeBox(posAlongWall, hy, 0.052, doorW - 0.08, 0.08, 0.025, palette.timberDark);
      if (options.doubleLeaf) {
        placeBox(posAlongWall - doorW * 0.32, hy, 0.066, doorW * 0.3, 0.045, 0.018, palette.iron);
        placeBox(posAlongWall + doorW * 0.32, hy, 0.066, doorW * 0.3, 0.045, 0.018, palette.iron);
      } else {
        placeBox(posAlongWall - doorW * 0.22, hy, 0.066, doorW * 0.5, 0.045, 0.018, palette.iron);
      }
    }
    // Iron latch / ring handle
    placeBox(
      posAlongWall + (options.doubleLeaf ? 0.08 : doorW * 0.32),
      doorH * 0.5,
      0.072,
      0.09,
      0.06,
      0.03,
      palette.iron
    );
    // Plank seams
    const plankCount = options.doubleLeaf ? 6 : 4;
    for (let i = 1; i < plankCount; i++) {
      const px = posAlongWall - doorW / 2 + (doorW * i) / plankCount;
      placeBox(px, doorH / 2, 0.046, 0.014, doorH - 0.08, 0.01, palette.opening);
    }
  }
}

/** Adds a small peasant window with wooden frame, sill, optional open shutters and mullions. */
function addWindow(
  b: SolidBuilder,
  face: "+z" | "-z" | "+x" | "-x",
  posAlongWall: number,
  wallOffset: number,
  centerY: number,
  winW: number,
  winH: number,
  palette: ProfilePalette,
  high: boolean,
  options: { openShutters?: boolean; stoneSill?: boolean } = {}
): void {
  const isZ = face === "+z" || face === "-z";
  const sign = face === "+z" || face === "+x" ? 1 : -1;
  const frameT = 0.075;

  const placeBox = (along: number, y: number, out: number, w: number, h: number, d: number, color: number) => {
    if (isZ) {
      b.box(along, y, wallOffset + sign * out, w, h, d, color);
    } else {
      b.box(wallOffset + sign * out, y, along, d, h, w, color);
    }
  };

  // Dark recessed window opening
  placeBox(posAlongWall, centerY, 0.015, winW, winH, 0.05, palette.opening);
  // Timber surround
  placeBox(posAlongWall - winW / 2 - frameT / 2, centerY, 0.04, frameT, winH + frameT * 2, 0.1, palette.timberDark);
  placeBox(posAlongWall + winW / 2 + frameT / 2, centerY, 0.04, frameT, winH + frameT * 2, 0.1, palette.timberDark);
  placeBox(posAlongWall, centerY + winH / 2 + frameT / 2, 0.045, winW + frameT * 2, frameT, 0.11, palette.timberDark);
  placeBox(
    posAlongWall,
    centerY - winH / 2 - frameT / 2,
    0.06,
    winW + frameT * 2 + (options.stoneSill ? 0.16 : 0.06),
    options.stoneSill ? 0.11 : frameT,
    options.stoneSill ? 0.18 : 0.14,
    options.stoneSill ? palette.stoneAccent : palette.timberDark
  );

  // Open side shutters
  if (options.openShutters) {
    const shW = winW * 0.48;
    placeBox(posAlongWall - winW / 2 - frameT - shW / 2, centerY, 0.055, shW, winH, 0.045, palette.shutter);
    placeBox(posAlongWall + winW / 2 + frameT + shW / 2, centerY, 0.055, shW, winH, 0.045, palette.shutter);
  }

  if (high) {
    // Wooden mullions (diamond-less medieval vertical bars)
    placeBox(posAlongWall, centerY, 0.038, 0.04, winH, 0.04, palette.timber);
    placeBox(posAlongWall, centerY, 0.038, winW, 0.035, 0.04, palette.timber);
  }
}

/** Narrow vertical ventilation slit on the byre (livestock) side. */
function addSlitVent(
  b: SolidBuilder,
  face: "+z" | "-z",
  x: number,
  wallOffset: number,
  centerY: number,
  palette: ProfilePalette,
  stoneFrame: boolean
): void {
  const sign = face === "+z" ? 1 : -1;
  b.box(x, centerY, wallOffset + sign * 0.02, 0.14, 0.48, 0.06, palette.opening);
  const frameColor = stoneFrame ? palette.stoneAccent : palette.timberDark;
  b.box(x - 0.1, centerY, wallOffset + sign * 0.035, 0.06, 0.56, 0.08, frameColor);
  b.box(x + 0.1, centerY, wallOffset + sign * 0.035, 0.06, 0.56, 0.08, frameColor);
  b.box(x, centerY + 0.28, wallOffset + sign * 0.04, 0.28, 0.07, 0.09, frameColor);
  b.box(x, centerY - 0.28, wallOffset + sign * 0.04, 0.28, 0.07, 0.09, frameColor);
}

/** Adds the ridge smoke louver over the domestic hearth (no masonry chimney). */
function addSmokeLouver(
  b: SolidBuilder,
  profile: GeminiLonghouseProfile,
  hearthX: number,
  ridgeTopY: number,
  palette: ProfilePalette,
  high: boolean
): void {
  const louverW = profile === "mediterranean" ? 0.95 : 1.15;
  const louverD = 0.78;
  const baseY = ridgeTopY - 0.28;
  const bodyH = profile === "stone-upland" ? 0.58 : 0.74;

  // Soot-darkened vent core
  b.box(hearthX, baseY + bodyH / 2, 0, louverW, bodyH, louverD, palette.soot);
  // Corner posts of louver turret
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box(
        hearthX + sx * (louverW / 2 - 0.04),
        baseY + bodyH / 2,
        sz * (louverD / 2 - 0.04),
        0.1,
        bodyH + 0.08,
        0.1,
        profile === "stone-upland" ? palette.stoneAccent : palette.timberDark
      );
    }
  }
  // Louver slats on high tier
  if (high) {
    for (let i = 0; i < 3; i++) {
      const sy = baseY + 0.2 + i * 0.16;
      b.box(hearthX, sy, louverD / 2 + 0.02, louverW - 0.12, 0.05, 0.07, palette.timber);
      b.box(hearthX, sy, -louverD / 2 - 0.02, louverW - 0.12, 0.05, 0.07, palette.timber);
    }
  }
  // Small pitched cap over the louver
  const capRise = profile === "mediterranean" ? 0.24 : 0.42;
  addSolidRoof(
    b,
    louverW + 0.36,
    louverD + 0.34,
    baseY + bodyH,
    capRise,
    0.1,
    profile === "stone-upland" ? 0.5 : 0,
    palette.ridge,
    palette.timberDark,
    hearthX
  );
}

/** Adds regional wall articulation: timber framing, notched log corners, granite quoins, etc. */
function addRegionalWallStructure(
  b: SolidBuilder,
  profile: GeminiLonghouseProfile,
  L: number,
  W: number,
  m: ProfileMetrics,
  homeSign: number,
  passageX: number,
  high: boolean
): void {
  const hx = L / 2;
  const hz = W / 2;
  const wallH = m.wallHeight;
  const plinthH = m.plinthHeight;
  const p = m.palette;

  if (profile === "northern-wooded") {
    // Corner foundation boulders & side pad stones
    const padCount = Math.max(4, Math.round(L / 2.8));
    for (let i = 0; i <= padCount; i++) {
      const x = -hx + (L * i) / padCount;
      for (const sz of [-1, 1]) {
        b.box(x, plinthH / 2, sz * (hz - 0.08), 0.52, plinthH, 0.44, p.plinth);
      }
    }
    // Horizontal notched log walls: low uses stacked timber courses + protruding crossed corner ends,
    // high uses individual rounded octagonal log tiers.
    const logDia = 0.22;
    const courses = Math.max(7, Math.round((wallH - plinthH) / logDia));
    const stepY = (wallH - plinthH) / courses;
    const notchOut = 0.3;

    if (high) {
      for (let i = 0; i < courses; i++) {
        const y = plinthH + (i + 0.5) * stepY;
        const logColor = i % 2 === 0 ? p.wall : p.wallAlt;
        // Long side logs (+Z and -Z)
        for (const sz of [-1, 1]) {
          b.cylinder(
            [-hx - notchOut, y, sz * (hz - 0.04)],
            [hx + notchOut, y, sz * (hz - 0.04)],
            0.115,
            0.115,
            8,
            logColor
          );
        }
        // End gable logs (+X and -X), staggered by half a log height
        const endY = Math.min(wallH - 0.08, y + stepY * 0.48);
        const endColor = i % 2 === 0 ? p.wallAlt : p.wall;
        for (const sx of [-1, 1]) {
          b.cylinder(
            [sx * (hx - 0.04), endY, -hz - notchOut],
            [sx * (hx - 0.04), endY, hz + notchOut],
            0.115,
            0.115,
            8,
            endColor
          );
        }
      }
      // Vertical gable boarding above wall plate
      const rise = (W / 2) * Math.tan((m.roofPitchDeg * Math.PI) / 180);
      const boardCount = Math.max(8, Math.round(W / 0.42));
      for (const sx of [-1, 1]) {
        for (let i = 1; i < boardCount; i++) {
          const z = -hz + (W * i) / boardCount;
          const localH = rise * (1 - Math.abs(z) / hz) - 0.06;
          if (localH <= 0.15) continue;
          b.box(sx * (hx + 0.025), wallH + localH / 2, z, 0.03, localH, 0.04, p.timberDark);
        }
      }
    } else {
      // Low tier: solid timber box plus signature protruding crossed corner log stubs
      b.box(0, plinthH + (wallH - plinthH) / 2, 0, L, wallH - plinthH, W, p.wall);
      const stubCourses = 5;
      for (let i = 0; i < stubCourses; i++) {
        const y = plinthH + ((i + 0.5) / stubCourses) * (wallH - plinthH);
        const c = i % 2 === 0 ? p.wallAlt : p.timber;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            b.box(sx * (hx + notchOut / 2), y, sz * (hz - 0.08), notchOut, 0.15, 0.18, c);
            b.box(sx * (hx - 0.08), y + 0.08, sz * (hz + notchOut / 2), 0.18, 0.15, notchOut, c);
          }
        }
      }
    }
    return;
  }

  if (profile === "stone-upland") {
    // Battered granite rubble walls (Dartmoor / Hound Tor style)
    b.frustumBox(0, 0, 0, wallH, L + 0.24, W + 0.24, L, W, p.wall);
    // Corner quoins (alternating large dressed granite blocks)
    const quoinCount = high ? 6 : 4;
    const qH = wallH / quoinCount;
    for (let i = 0; i < quoinCount; i++) {
      const y = (i + 0.5) * qH;
      const longAlongX = i % 2 === 0;
      const qx = longAlongX ? 0.52 : 0.34;
      const qz = longAlongX ? 0.34 : 0.52;
      const taper = 0.11 * (1 - y / wallH);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          b.box(
            sx * (hx + taper - qx / 2 + 0.06),
            y,
            sz * (hz + taper - qz / 2 + 0.06),
            qx,
            qH * 0.88,
            qz,
            i % 2 === 0 ? p.stoneAccent : p.plinth
          );
        }
      }
    }
    if (high) {
      // Subtle protruding rubble courses along the long walls
      const stones = Math.round(L * 1.4);
      for (let i = 0; i < stones; i++) {
        const t = (i + 0.5) / stones;
        const x = -hx + 0.7 + t * (L - 1.4);
        if (Math.abs(x - passageX) < 0.9) continue;
        const y = 0.35 + ((i * 37) % 10) * 0.13;
        if (y > wallH - 0.25) continue;
        const sz = i % 2 === 0 ? 1 : -1;
        const taper = 0.12 * (1 - y / wallH);
        b.box(
          x,
          y,
          sz * (hz + taper + 0.015),
          0.42 + (i % 3) * 0.12,
          0.18,
          0.07,
          i % 3 === 0 ? p.stoneAccent : p.wallAlt
        );
      }
    }
    return;
  }

  // Plinth + main body for atlantic, northern-urban, mediterranean
  b.box(0, plinthH / 2, 0, L + 0.12, plinthH, W + 0.12, p.plinth);
  b.box(0, plinthH + (wallH - plinthH) / 2, 0, L, wallH - plinthH, W, p.wall);

  if (profile === "mediterranean") {
    // Limestone corner quoins & subtle rubble patches peeking through limewash
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        for (let i = 0; i < (high ? 6 : 3); i++) {
          const y = plinthH + ((i + 0.5) / (high ? 6 : 3)) * (wallH - plinthH);
          b.box(
            sx * (hx - 0.16),
            y,
            sz * (hz - 0.16),
            i % 2 === 0 ? 0.42 : 0.28,
            0.24,
            i % 2 === 0 ? 0.28 : 0.42,
            p.stoneAccent
          );
        }
      }
    }
    return;
  }

  // Timber-framed longhouses: atlantic (English box/cruck-braced frame) & northern-urban (dense Fachwerk Wohnstallhaus)
  const dense = profile === "northern-urban";
  const postT = dense ? 0.14 : 0.16;
  const bayCount = Math.max(dense ? 6 : 4, Math.round(L / (dense ? 1.85 : 2.5)));
  const timberOut = 0.045;

  // Sill beam & wall plate along all 4 sides
  for (const sz of [-1, 1]) {
    b.box(0, plinthH + 0.08, sz * (hz + timberOut / 2), L + 0.12, 0.15, postT, p.timber);
    b.box(0, wallH - 0.07, sz * (hz + timberOut / 2), L + 0.12, 0.16, postT, p.timber);
    if (dense) {
      b.box(0, plinthH + (wallH - plinthH) * 0.52, sz * (hz + timberOut / 2), L + 0.08, 0.12, postT * 0.9, p.timber);
    }
  }
  for (const sx of [-1, 1]) {
    b.box(sx * (hx + timberOut / 2), plinthH + 0.08, 0, postT, 0.15, W + 0.12, p.timber);
    b.box(sx * (hx + timberOut / 2), wallH - 0.07, 0, postT, 0.16, W + 0.12, p.timber);
    if (dense) {
      b.box(sx * (hx + timberOut / 2), plinthH + (wallH - plinthH) * 0.52, 0, postT * 0.9, 0.12, W + 0.08, p.timber);
    }
  }

  // Vertical posts & diagonal braces along long walls
  for (let i = 0; i <= bayCount; i++) {
    const x = -hx + (L * i) / bayCount;
    for (const sz of [-1, 1]) {
      // Skip post directly inside cross-passage doorway
      if (Math.abs(x - passageX) < 0.62) continue;
      b.box(x, plinthH + (wallH - plinthH) / 2, sz * (hz + timberOut / 2), postT, wallH - plinthH, postT, p.timber);
    }
  }

  // Corner & bay diagonal braces
  for (const sz of [-1, 1]) {
    const zPos = sz * (hz + timberOut / 2);
    // Corner braces at both ends
    b.beam([-hx + 0.06, plinthH + 0.14, zPos], [-hx + 0.85, wallH - 0.12, zPos], 0.11, 0.11, p.timber);
    b.beam([hx - 0.06, plinthH + 0.14, zPos], [hx - 0.85, wallH - 0.12, zPos], 0.11, 0.11, p.timber);
    if (high) {
      // Additional cruck-like upper knee braces on atlantic or mid-bay braces on northern-urban
      for (let i = 1; i < bayCount; i++) {
        const x = -hx + (L * i) / bayCount;
        if (Math.abs(x - passageX) < 0.95) continue;
        const dir = i % 2 === 0 ? 1 : -1;
        b.beam([x, wallH - 0.62, zPos], [x + dir * 0.55, wallH - 0.12, zPos], 0.095, 0.095, p.timber);
      }
    }
  }

  // Gable end framing posts & collar beam
  const rise = (W / 2) * Math.tan((m.roofPitchDeg * Math.PI) / 180);
  const clipFrac = m.hipRatio === 0 ? 1 : 1 - m.hipRatio;
  const gableTopY = wallH + rise * clipFrac;
  const gableTopZ = hz * (1 - clipFrac);
  for (const sx of [-1, 1]) {
    const xPos = sx * (hx + timberOut / 2);
    // Corner & intermediate studs in the gable wall
    for (const z of [-hz, -hz * 0.5, 0, hz * 0.5, hz]) {
      // Leave centre clear on the byre gable for the wide byre door
      if (sx === -homeSign && Math.abs(z) < 0.95) continue;
      b.box(xPos, plinthH + (wallH - plinthH) / 2, z, postT, wallH - plinthH, postT, p.timber);
    }
    // Upper gable triangle framing
    const midY = wallH + (gableTopY - wallH) * 0.52;
    const midZ = hz - (hz - gableTopZ) * 0.52;
    b.box(xPos, midY, 0, postT * 0.85, 0.12, midZ * 2, p.timber);
    b.box(xPos, wallH + (gableTopY - wallH) / 2, 0, postT * 0.85, gableTopY - wallH, postT * 0.85, p.timber);
    if (dense) {
      // Eulenloch (triangular smoke vent under the clipped hip apex)
      b.box(xPos + sx * 0.02, gableTopY - 0.28, 0, 0.08, 0.34, 0.42, p.opening);
      // Hayloft hatch & protruding hoist beam on the byre gable (Wohnstallhaus Grote Dör)
      if (sx === -homeSign) {
        b.box(xPos + sx * 0.03, wallH + 0.72, 0, 0.08, 0.95, 0.88, p.door);
        b.beam([xPos, gableTopY - 0.12, 0], [xPos + sx * 0.95, gableTopY - 0.12, 0], 0.13, 0.13, p.timberDark);
      }
    }
  }
}

/** Adds regional roof dressings: ridge caps, thatch courses, bargeboards, barrel tiles, or anchor ropes. */
function addRegionalRoofDetails(
  b: SolidBuilder,
  profile: GeminiLonghouseProfile,
  roofL: number,
  roofW: number,
  eaveY: number,
  ridgeHalfX: number,
  ridgeTopY: number,
  m: ProfileMetrics,
  high: boolean
): void {
  const p = m.palette;
  const hx = roofL / 2;
  const hz = roofW / 2;

  // Ridge cap along the ridge line
  if (profile === "mediterranean") {
    b.cylinder([-ridgeHalfX, ridgeTopY + 0.06, 0], [ridgeHalfX, ridgeTopY + 0.06, 0], 0.13, 0.13, 8, p.ridge);
  } else {
    b.box(0, ridgeTopY + 0.05, 0, ridgeHalfX * 2 + 0.12, 0.18, 0.3, p.ridge);
  }

  // Northern wooded: bargeboards with crossed Nordic ridge horns (finials)
  if (profile === "northern-wooded") {
    const outerEaveY = eaveY - m.roofThickness * 0.35 + m.roofThickness;
    for (const sx of [-1, 1]) {
      const gx = sx * (hx + 0.03);
      for (const sz of [-1, 1]) {
        // Extend bargeboards 0.48 m past the ridge to form crossed gable horns
        const dirZ = -sz * hz;
        const dirY = ridgeTopY - outerEaveY;
        const len = Math.hypot(dirZ, dirY);
        const hornZ = (dirZ / len) * 0.48;
        const hornY = (dirY / len) * 0.48;
        b.beam([gx, outerEaveY, sz * hz], [gx, ridgeTopY + hornY, hornZ], 0.09, 0.15, p.timberDark);
      }
    }
  }

  if (!high) return;

  if (profile === "mediterranean") {
    // Barrel tile ribs down both slopes + exposed rafter tails under eaves
    const ribStep = 0.56;
    const ribCount = Math.max(12, Math.floor(roofL / ribStep));
    const outerEaveY = eaveY + m.roofThickness * 0.65;
    for (let i = 0; i <= ribCount; i++) {
      const x = -hx + 0.15 + ((roofL - 0.3) * i) / ribCount;
      for (const sz of [-1, 1]) {
        b.cylinder(
          [x, outerEaveY + 0.05, sz * (hz - 0.05)],
          [x, ridgeTopY + 0.02, sz * 0.08],
          0.065,
          0.065,
          6,
          i % 2 === 0 ? p.roofShadow : p.ridge
        );
      }
    }
    const rafterCount = Math.max(8, Math.round(roofL / 1.15));
    for (let i = 0; i <= rafterCount; i++) {
      const x = -hx + 0.35 + ((roofL - 0.7) * i) / rafterCount;
      for (const sz of [-1, 1]) {
        b.box(x, eaveY - 0.08, sz * (hz - 0.25), 0.09, 0.11, 0.48, p.timberDark);
      }
    }
    return;
  }

  if (profile === "stone-upland") {
    // Wind-anchor ropes draped across the thatched roof with hanging granite anchor stones
    const ropeCount = Math.max(5, Math.round(roofL / 2.2));
    const outerEaveY = eaveY + m.roofThickness * 0.75;
    for (let i = 0; i < ropeCount; i++) {
      const x = -ridgeHalfX + 0.4 + ((ridgeHalfX * 2 - 0.8) * i) / Math.max(1, ropeCount - 1);
      for (const sz of [-1, 1]) {
        b.beam([x, ridgeTopY + 0.12, 0], [x, outerEaveY + 0.04, sz * (hz + 0.02)], 0.04, 0.04, p.rope);
        // Hanging granite weight stone below the eave
        b.beam([x, outerEaveY + 0.02, sz * (hz + 0.02)], [x, eaveY - 0.32, sz * (hz + 0.02)], 0.03, 0.03, p.rope);
        b.box(x, eaveY - 0.38, sz * (hz + 0.02), 0.16, 0.18, 0.14, p.stoneAccent);
      }
    }
    return;
  }

  // Atlantic, Northern-urban, Northern-wooded: layered thatch or shingle shadow courses & ridge spars
  const layers = profile === "northern-wooded" ? 5 : 4;
  const outerEaveY = eaveY + m.roofThickness * 0.7;
  for (let i = 1; i <= layers; i++) {
    const t = i / (layers + 1);
    const y = outerEaveY + t * (ridgeTopY - outerEaveY);
    const z = hz * (1 - t);
    const spanX =
      m.hipRatio === 0
        ? roofL - 0.08
        : roofL - (roofL - ridgeHalfX * 2) * Math.max(0, (t - (1 - m.hipRatio)) / Math.max(0.01, m.hipRatio)) - 0.12;
    for (const sz of [-1, 1]) {
      b.box(0, y, sz * (z + 0.025), Math.max(1, spanX), 0.055, 0.055, p.roofShadow);
    }
  }
  if (profile === "atlantic" || profile === "northern-urban") {
    // Hazel spars (cross-pegs) pinning the decorative thatch ridge
    const sparCount = Math.max(6, Math.round((ridgeHalfX * 2) / 1.35));
    for (let i = 0; i < sparCount; i++) {
      const x = -ridgeHalfX + 0.35 + ((ridgeHalfX * 2 - 0.7) * i) / Math.max(1, sparCount - 1);
      b.box(x, ridgeTopY + 0.08, 0, 0.06, 0.06, 0.56, p.timber);
    }
  }
}

/** Adds byre drain channel and subtle under-eave peasant props (within the roof footprint). */
function addRuralFittings(
  b: SolidBuilder,
  L: number,
  W: number,
  homeSign: number,
  passageX: number,
  palette: ProfilePalette,
  high: boolean
): void {
  const hx = L / 2;
  const hz = W / 2;
  const byreEndX = -homeSign * hx;
  const outSign = -homeSign;

  // Byre stone drain channel exiting from the livestock end (present in both Low and High)
  const drainZ = 0.95;
  b.box(byreEndX + outSign * 0.55, 0.05, drainZ, 1.1, 0.1, 0.52, palette.plinth);
  b.box(byreEndX + outSign * 0.58, 0.095, drainZ, 1.05, 0.03, 0.22, palette.opening);
  // Cover flagstone where the drain leaves the wall
  b.box(byreEndX + outSign * 0.22, 0.13, drainZ, 0.42, 0.07, 0.56, palette.stoneAccent);

  if (!high) return;

  // Stacked firewood pile tucked under the domestic-end back eave (-Z)
  const woodX = homeSign * (hx * 0.55);
  const stackW = 1.45;
  b.box(woodX - stackW / 2, 0.42, -hz - 0.24, 0.08, 0.84, 0.08, palette.timberDark);
  b.box(woodX + stackW / 2, 0.42, -hz - 0.24, 0.08, 0.84, 0.08, palette.timberDark);
  for (let row = 0; row < 4; row++) {
    const count = 6 - (row % 2);
    for (let col = 0; col < count; col++) {
      const lx = woodX - stackW / 2 + 0.14 + (col + (row % 2) * 0.5) * 0.21;
      const ly = 0.11 + row * 0.165;
      b.cylinder(
        [lx, ly, -hz - 0.42],
        [lx, ly, -hz - 0.04],
        0.075,
        0.075,
        6,
        (row + col) % 2 === 0 ? palette.wallAlt : palette.timber
      );
    }
  }

  // Timber chopping block beside the woodpile
  b.cylinder(
    [woodX - homeSign * 1.15, 0, -hz - 0.28],
    [woodX - homeSign * 1.15, 0.48, -hz - 0.28],
    0.22,
    0.2,
    8,
    palette.timber
  );

  // Wooden peasant bench tucked against the domestic front wall (+Z)
  const benchX = homeSign * Math.min(hx - 1.2, Math.max(Math.abs(passageX) + 1.5, hx * 0.42));
  b.box(benchX, 0.44, hz + 0.24, 1.35, 0.07, 0.34, palette.timber);
  b.box(benchX - 0.52, 0.22, hz + 0.24, 0.1, 0.44, 0.3, palette.timberDark);
  b.box(benchX + 0.52, 0.22, hz + 0.24, 0.1, 0.44, 0.3, palette.timberDark);

  // Wooden livestock trough near the byre front eave
  const troughX = -homeSign * (hx * 0.62);
  b.box(troughX, 0.24, hz + 0.28, 1.18, 0.34, 0.42, palette.timberDark);
  b.box(troughX, 0.39, hz + 0.28, 1.04, 0.06, 0.28, palette.straw);
}

/**
 * Gemini 4 Neon's original medieval peasant longhouse:
 * single-storey home and byre under one steep roof, cross-passage with opposed doors,
 * hearth smoke louver over the domestic end, wide byre door, slit vents and drain at the livestock end.
 */
export function createGeminiVillageLonghouse(
  spec: GeminiLonghouseSpec,
  quality: GeminiLonghouseQuality = "low"
): CityStructureMeshes {
  const high = quality === "high";
  const L = Math.max(10, Math.min(22, spec.length));
  const W = Math.max(4.5, Math.min(7, spec.width));
  const m = PROFILES[spec.profile];
  const p = m.palette;
  const homeSign = spec.homeEnd === "left" ? -1 : 1;
  const gableEntrance = spec.entrance === "gable";

  const hx = L / 2;
  const hz = W / 2;
  const wallH = m.wallHeight;
  const roofL = L + m.eaveOverhangX * 2;
  const roofW = W + m.eaveOverhangZ * 2;
  const roofRise = (roofW / 2) * Math.tan((m.roofPitchDeg * Math.PI) / 180);
  const bodyRise = (W / 2) * Math.tan((m.roofPitchDeg * Math.PI) / 180);

  // Cross-passage separates the larger domestic end (~58%) from the byre (~42%)
  const passageX = -homeSign * L * 0.08;
  const hearthX = homeSign * L * 0.19;

  const b = new SolidBuilder();

  // 1. Regional wall shell, plinth & framing / logs / quoins
  addRegionalWallStructure(b, spec.profile, L, W, m, homeSign, passageX, high);

  // 2. Gable triangles above wall plate (for gable and half-hipped profiles)
  addGableWallTriangles(b, L, W, wallH, bodyRise, m.hipRatio, spec.profile === "northern-wooded" ? p.wallAlt : p.wall);

  // 3. Thick solid roof & regional roof details
  const { ridgeHalfX, ridgeTopY } = addSolidRoof(
    b,
    roofL,
    roofW,
    wallH,
    roofRise,
    m.roofThickness,
    m.hipRatio,
    p.roof,
    p.roofShadow
  );
  addRegionalRoofDetails(b, spec.profile, roofL, roofW, wallH, ridgeHalfX, ridgeTopY, m, high);

  // 4. Hearth smoke louver on the ridge over the domestic hall
  addSmokeLouver(b, spec.profile, hearthX, ridgeTopY, p, high);

  // 5. Doors: cross-passage opposed doors + byre wide double door + optional gable street entrance
  const stoneLintel = spec.profile === "stone-upland" || spec.profile === "mediterranean";
  const wallFaceZ = m.battered ? hz + 0.06 : hz;
  const wallFaceX = m.battered ? hx + 0.06 : hx;

  // Opposed cross-passage doors on +Z and -Z
  addDoorway(b, "+z", passageX, wallFaceZ, 1.02, Math.min(1.78, wallH - 0.18), p, high, {
    stoneLintel,
    hood: !gableEntrance && spec.profile !== "stone-upland",
    threshold: true
  });
  addDoorway(b, "-z", passageX, -wallFaceZ, 0.96, Math.min(1.74, wallH - 0.2), p, high, {
    stoneLintel,
    threshold: high
  });

  // Wide byre (livestock) double door at the byre gable end (-homeSign)
  addDoorway(b, homeSign > 0 ? "-x" : "+x", -0.25, -homeSign * wallFaceX, 1.68, Math.min(1.82, wallH - 0.12), p, high, {
    doubleLeaf: true,
    stoneLintel,
    threshold: true
  });

  // Street entrance in the domestic gable when end-on to the street
  if (gableEntrance) {
    addDoorway(b, homeSign > 0 ? "+x" : "-x", 0, homeSign * wallFaceX, 1.06, Math.min(1.8, wallH - 0.16), p, high, {
      stoneLintel,
      hood: spec.profile !== "stone-upland",
      threshold: true
    });
  }

  // 6. Domestic windows (small shuttered openings in the living end)
  const winY = Math.min(wallH - 0.56, m.plinthHeight + 0.88);
  const winW = spec.profile === "mediterranean" ? 0.78 : 0.68;
  const winH = spec.profile === "stone-upland" ? 0.62 : 0.74;
  const openShutters = spec.profile === "mediterranean" || spec.profile === "northern-urban" || high;
  const domesticSpan = hx - Math.abs(passageX) - 1.1;
  const domesticWinXs =
    domesticSpan > 4.2 ? [homeSign * (hx * 0.24), homeSign * (hx * 0.68)] : [homeSign * (hx * 0.48)];

  for (const wx of domesticWinXs) {
    addWindow(b, "+z", wx, wallFaceZ, winY, winW, winH, p, high, { openShutters, stoneSill: stoneLintel });
    addWindow(b, "-z", wx, -wallFaceZ, winY, winW, winH, p, high, {
      openShutters: high && openShutters,
      stoneSill: stoneLintel
    });
  }
  // Domestic gable window (beside or centred on the gable end)
  if (gableEntrance) {
    addWindow(b, homeSign > 0 ? "+x" : "-x", -1.45, homeSign * wallFaceX, winY, 0.58, 0.64, p, high, {
      openShutters,
      stoneSill: stoneLintel
    });
    addWindow(b, homeSign > 0 ? "+x" : "-x", 1.45, homeSign * wallFaceX, winY, 0.58, 0.64, p, high, {
      openShutters,
      stoneSill: stoneLintel
    });
  } else {
    addWindow(b, homeSign > 0 ? "+x" : "-x", 0, homeSign * wallFaceX, winY, winW + 0.08, winH, p, high, {
      openShutters,
      stoneSill: stoneLintel
    });
  }

  // 7. Byre ventilation slits along the livestock half
  const byreMidStart = -homeSign * (Math.abs(passageX) + 1.35);
  const byreEndInner = -homeSign * (hx - 1.05);
  const slitCount = L >= 16 ? 3 : 2;
  for (let i = 0; i < slitCount; i++) {
    const t = slitCount === 1 ? 0.5 : i / (slitCount - 1);
    const sx = byreMidStart + (byreEndInner - byreMidStart) * t;
    const slitY = wallH - 0.52;
    addSlitVent(b, "+z", sx, wallFaceZ, slitY, p, stoneLintel);
    addSlitVent(b, "-z", sx, -wallFaceZ, slitY, p, stoneLintel);
  }

  // 8. Byre drain & under-eave rural fittings
  addRuralFittings(b, L, W, homeSign, passageX, p, high);

  return b.finish(`gemini-village-longhouse-${spec.profile}-${quality}`);
}
