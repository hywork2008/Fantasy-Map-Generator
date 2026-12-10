import * as THREE from "three";
import { BUILDING_PALETTES } from "@/buildings/appearance/palette";
import type { Point } from "@/city-editor/types/primitives";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { roofOutline } from "@/utils/roofOutline";
import { createPolygonHouseGeometry, type PolygonHouseSpec, polygonHouseSpecKey } from "./polygonHouses";
import type { RegionalHouseQuality } from "./regionalHouses";

/**
 * Kit houses (docs/plan/house-kit.md §5): a house built on CE's measured lot outline as drawn, however skewed. The
 * walls follow the outline (without the 1 cm grid's jogs, `roofOutline`); a four-cornered house takes a level ridge
 * between the midpoints of its gable walls and eaves along its side walls, so a skewed lot gets a slightly twisted
 * slope, as old roofs on such plots have. Only the street front is jettied. Openings read as set into the wall
 * (dark leaves behind reveals that stand proud), never as see-through holes. Colours are the lot's palette with
 * per-member and per-patch variation that CE can compute itself; no ray-traced occlusion.
 */
export const KIT_HOUSES = {
  author: "Claude Opus 5.5",
  note: "Kit house on the measured lot outline: level ridge with twisted slopes on skewed lots, eaves and covering thickness, jettied street front, recessed-looking doors and shuttered windows, close timber framing with braces, chimney stack."
} as const;

type RGB = readonly [number, number, number];
type V3 = readonly [number, number, number];

const PITCHED = new Set(["thatch", "tile", "slate", "shingle"]);
/** Roofs never rise more than CE's massing allows, so near and far views keep one silhouette. */
const MAX_ROOF_RISE = 4;
const EAVES_OVERHANG = 0.35;
const JETTY_CAP = 0.45;

function rgb(hex: string): RGB {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}
const scale = (c: RGB, k: number): RGB => [
  Math.min(1, Math.max(0, c[0] * k)),
  Math.min(1, Math.max(0, c[1] * k)),
  Math.min(1, Math.max(0, c[2] * k))
];
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t
];

function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Smooth value noise in [-1, 1] on a 1 m lattice scaled by `f`: patches of weathering, not texture. */
function noise(x: number, y: number, z: number, f: number, seed: number): number {
  const fx = x * f,
    fy = y * f,
    fz = z * f;
  const ix = Math.floor(fx),
    iy = Math.floor(fy),
    iz = Math.floor(fz);
  const tx = fx - ix,
    ty = fy - iy,
    tz = fz - iz;
  const s = (t: number) => t * t * (3 - 2 * t);
  const lattice = (i: number, j: number, k: number) =>
    ((Math.imul((i * 73856093) ^ (j * 19349663) ^ (k * 83492791) ^ seed, 2654435761) >>> 0) / 4294967296) * 2 - 1;
  let total = 0;
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 2; j++)
      for (let k = 0; k < 2; k++)
        total +=
          lattice(ix + i, iy + j, iz + k) * (i ? s(tx) : 1 - s(tx)) * (j ? s(ty) : 1 - s(ty)) * (k ? s(tz) : 1 - s(tz));
  return total;
}

/** Flat-shaded triangles in the MV frame (x, y up, z = -plan y). */
class Soup {
  positions: number[] = [];
  normals: number[] = [];
  colors: number[] = [];
  /** One triangle; with `out` it is turned to face that way, so callers need not track winding. */
  triangle(a: V3, b: V3, c: V3, color: RGB, out?: V3) {
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2],
      vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    let nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    if (length < 1e-10) return;
    if (out && nx * out[0] + ny * out[1] + nz * out[2] < 0) {
      this.triangle(a, c, b, color);
      return;
    }
    nx /= length;
    ny /= length;
    nz /= length;
    for (const p of [a, b, c]) {
      this.positions.push(p[0], p[1], p[2]);
      this.normals.push(nx, ny, nz);
      this.colors.push(color[0], color[1], color[2]);
    }
  }
  /** A planar or slightly twisted quad, counter-clockwise seen from its front. */
  quad(a: V3, b: V3, c: V3, d: V3, color: RGB, out?: V3) {
    this.triangle(a, b, c, color, out);
    this.triangle(a, c, d, color, out);
  }
  /** A box standing on plan point `o` at height `y`: `w` along unit plan vector u, `d` out along u's right normal. */
  box(o: Point, y: number, u: Point, w: number, d: number, h: number, color: RGB) {
    const n: Point = [u[1], -u[0]];
    const at = (s: number, t: number, q: number): V3 => [
      o[0] + u[0] * s + n[0] * t,
      y + q,
      -(o[1] + u[1] * s + n[1] * t)
    ];
    const corners = [
      at(0, 0, 0),
      at(w, 0, 0),
      at(w, d, 0),
      at(0, d, 0),
      at(0, 0, h),
      at(w, 0, h),
      at(w, d, h),
      at(0, d, h)
    ];
    const centre = corners.reduce<V3>((m, p) => [m[0] + p[0] / 8, m[1] + p[1] / 8, m[2] + p[2] / 8], [0, 0, 0]);
    for (const face of [
      [0, 3, 2, 1],
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
      [3, 0, 4, 7]
    ]) {
      const [p, q, r, t] = face.map(i => corners[i]);
      const mid = [0, 1, 2].map(k => (p[k] + q[k] + r[k] + t[k]) / 4);
      this.quad(p, q, r, t, color, [mid[0] - centre[0], mid[1] - centre[1], mid[2] - centre[2]]);
    }
  }
}

function signedArea(ring: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}
function isConvex(ring: readonly Point[]): boolean {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      c = ring[(i + 2) % ring.length];
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) < -1e-7) return false;
  }
  return true;
}
const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const lerp2 = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const v3 = (p: Point, y: number): V3 => [p[0], y, -p[1]];

/** True when the kit can build the lot; otherwise the Codex polygon house stands in. */
export function kitHouseSupported(spec: PolygonHouseSpec): boolean {
  const ring = roofOutline(spec.footprint);
  if (ring.length < 3 || Math.abs(signedArea(ring)) < 1) return false;
  const form = spec.massing.roof.form;
  if (form !== "gable" && form !== "hip" && form !== "flat") return false;
  const ccw = signedArea(ring) > 0 ? ring : [...ring].reverse();
  return isConvex(ccw);
}

export function createKitHouseGeometry(spec: PolygonHouseSpec, quality: RegionalHouseQuality = "high") {
  if (!kitHouseSupported(spec)) return createPolygonHouseGeometry(spec, quality);
  const detailed = quality === "high";
  const seed = hashString(polygonHouseSpecKey(spec));
  const rng = random(seed);
  const outline = roofOutline(spec.footprint);
  const reversed = signedArea(outline) <= 0;
  const ring = reversed ? [...outline].reverse() : outline;
  const n = ring.length;
  const { massing, appearance } = spec;
  // Walls shared with a neighbour (terraceRoofs.ts), renumbered when the ring was turned counter-clockwise.
  const party = new Set((massing.roof.partyWalls ?? []).map(k => (reversed ? (2 * n - 2 - k) % n : k)));
  const palette = (id: keyof typeof BUILDING_PALETTES | undefined, fallback: string) =>
    rgb(id ? BUILDING_PALETTES[id][appearance.shadeBin] : fallback);
  const wall = palette(appearance.wallPaletteId, "#C5B697");
  const roof = palette(appearance.roofPaletteId, "#8F5442");
  const frame = palette(appearance.framePaletteId, "#69513B");
  const framed = appearance.wallFinish === "plaster-infill";
  const soup = new Soup();

  // The street front: the wall nearest the entrance.
  const front = ring
    .map((a, i) => ({ i, d: distance(lerp2(a, ring[(i + 1) % n], 0.5), spec.entrance) }))
    .sort((a, b) => a.d - b.d)[0].i;
  // Upper floors overhang the street only (CE pushes every wall out, into the neighbours).
  const jetty = isConvex(ring) && n === 4 ? Math.min(JETTY_CAP, massing.jettyMeters) : 0;
  const rings: Point[][] = massing.floors.map((_, level) => {
    if (!jetty || level === 0) return ring;
    const a = ring[front],
      b = ring[(front + 1) % n],
      length = distance(a, b),
      reach = jetty * Math.min(level, 2),
      normal: Point = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
    // Each front corner slides along its side wall, so on a skewed lot the overhang stays on the party-wall line
    // instead of leaning into the neighbour.
    const slide = (corner: Point, from: Point): Point => {
      const side = distance(from, corner),
        u: Point = [(corner[0] - from[0]) / side, (corner[1] - from[1]) / side],
        along = u[0] * normal[0] + u[1] * normal[1];
      return along > 0.5
        ? [corner[0] + (u[0] * reach) / along, corner[1] + (u[1] * reach) / along]
        : [corner[0] + normal[0] * reach, corner[1] + normal[1] * reach];
    };
    const a1 = slide(a, ring[(front + n - 1) % n]),
      b1 = slide(b, ring[(front + 2) % n]);
    return ring.map((p, i) => (i === front ? a1 : i === (front + 1) % n ? b1 : p));
  });

  let y = 0;
  massing.floors.forEach((floor, level) => {
    const h = floor.heightMeters,
      r = rings[level];
    for (let i = 0; i < n; i++) {
      const a = r[i],
        b = r[(i + 1) % n],
        length = distance(a, b);
      if (length < 0.05) continue;
      const u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      const steps = detailed ? Math.max(1, Math.round(length / 0.8)) : 1;
      for (let s = 0; s < steps; s++) {
        const p0 = lerp2(a, b, s / steps),
          p1 = lerp2(a, b, (s + 1) / steps);
        let c = scale(wall, 1 + 0.06 * noise(p0[0], y, p0[1], 0.7, seed));
        if (level === 0) c = mix(c, rgb("#6B5A48"), 0.12);
        soup.quad(v3(p0, y), v3(p1, y), v3(p1, y + h), v3(p0, y + h), c, [u[1], 0, u[0]]);
      }
      // A party wall is blind: the neighbour stands against it.
      if (!party.has(i))
        wallDetails(soup, rng, a, u, length, y, h, level, i === front, framed, frame, detailed, spec.entrance);
    }
    if (level > 0 && jetty) {
      // Soffit under the jettied front and the joist ends that carry it.
      const a0 = rings[level - 1][front],
        b0 = rings[level - 1][(front + 1) % n],
        a1 = r[front],
        b1 = r[(front + 1) % n];
      soup.quad(v3(a0, y), v3(b0, y), v3(b1, y), v3(a1, y), scale(frame, 0.7), [0, -1, 0]);
      if (detailed) {
        const length = distance(a1, b1),
          u: Point = [(b1[0] - a1[0]) / length, (b1[1] - a1[1]) / length],
          reach = jetty * Math.min(level, 2) + 0.08;
        for (let j = 1, k = Math.floor(length / 0.5); j < k; j++) {
          const p = lerp2(a1, b1, j / k);
          soup.box([p[0] - u[0] * 0.06, p[1] - u[1] * 0.06], y - 0.16, u, 0.12, -reach, 0.16, scale(frame, 0.85));
        }
      }
    }
    y += h;
  });

  addRoof(soup, rng, seed, spec, rings[rings.length - 1], y, roof, wall, detailed, party);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(soup.positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(soup.normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(soup.colors, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function wallDetails(
  soup: Soup,
  rng: () => number,
  a: Point,
  u: Point,
  length: number,
  y: number,
  h: number,
  level: number,
  isFront: boolean,
  framed: boolean,
  frame: RGB,
  detailed: boolean,
  entrance: Point
) {
  const tone = (k: number) => scale(frame, k * (1 + 0.12 * (rng() - 0.5)));
  // A timber laid on the wall face, standing 7 cm proud.
  const member = (s: number, z0: number, w: number, hh: number, k = 1) =>
    soup.box([a[0] + u[0] * s, a[1] + u[1] * s], y + z0, u, w, 0.07, hh, tone(k));
  if (framed && detailed) {
    member(0, 0, 0.22, h);
    member(length - 0.22, 0, 0.22, h);
    member(0, 0, length, 0.2, 0.9);
    member(0, h - 0.2, length, 0.2, 0.9);
  }
  const bays = Math.max(1, Math.floor(length / 2.4)),
    bay = length / bays;
  // The door stands at CE's entrance on the ground floor of the front (where the street or court path arrives);
  // the window bays keep clear of it.
  const doorWidth = Math.min(1.0, length - 0.6);
  const door =
    isFront && level === 0 && doorWidth >= 0.6
      ? Math.max(
          doorWidth / 2 + 0.3,
          Math.min(length - doorWidth / 2 - 0.3, (entrance[0] - a[0]) * u[0] + (entrance[1] - a[1]) * u[1])
        )
      : null;
  if (door !== null) opening(soup, a, u, door, y, doorWidth, Math.min(2.05, h - 0.3), 0, frame, true, detailed);
  for (let k = 0; k < bays; k++) {
    const c = (k + 0.5) * bay;
    // Bay posts stop at the door frame; window bays keep a clear metre beside it.
    if (framed && detailed && k > 0 && (door === null || Math.abs(k * bay - door) > doorWidth / 2 + 0.2))
      member(k * bay - 0.1, 0.2, 0.2, h - 0.4);
    if (door !== null && Math.abs(c - door) < doorWidth / 2 + 0.95) continue;
    if (length < 1.6 || rng() < 0.25) {
      if (framed && detailed) brace(soup, a, u, k * bay, bay, y, h, tone(0.9));
      continue;
    }
    const sill = level ? 0.95 : 1.0;
    const wh = Math.min(level ? 1.0 : 0.9, h - 0.25 - sill);
    if (wh < 0.4) continue;
    opening(soup, a, u, c, y, Math.min(0.75, bay - 0.6), wh, sill, frame, false, detailed);
    if (framed && detailed) {
      member(c - 0.6, sill - 0.12, 1.2, 0.1, 0.95);
      for (const side of [-1, 1]) member(c + side * 0.425 - 0.05, 0.2, 0.1, h - 0.4, 1.05);
    }
  }
}

function brace(soup: Soup, a: Point, u: Point, s0: number, bay: number, y: number, h: number, color: RGB) {
  if (bay < 0.8) return;
  const n: Point = [u[1], -u[0]];
  const at = (s: number, q: number, lift: number): V3 => [
    a[0] + u[0] * s + n[0] * 0.06,
    y + q + lift,
    -(a[1] + u[1] * s + n[1] * 0.06)
  ];
  const s1 = s0 + 0.15,
    s2 = s0 + bay - 0.15,
    w = 0.11;
  soup.quad(at(s1, 0.25, -w), at(s2, h - 0.25, -w), at(s2, h - 0.25, w), at(s1, 0.25, w), color, [n[0], 0, -n[1]]);
}

function opening(
  soup: Soup,
  a: Point,
  u: Point,
  c: number,
  y: number,
  w: number,
  hgt: number,
  sill: number,
  frame: RGB,
  door: boolean,
  detailed: boolean
) {
  if (w < 0.3) return;
  const n: Point = [u[1], -u[0]];
  const s0 = c - w / 2;
  const at = (s: number, q: number, out: number): V3 => [
    a[0] + u[0] * s + n[0] * out,
    y + sill + q,
    -(a[1] + u[1] * s + n[1] * out)
  ];
  const leaf = rgb(door ? "#5A3B26" : "#1D2226");
  const outward: V3 = [n[0], 0, -n[1]];
  soup.quad(at(s0, 0, 0.005), at(s0 + w, 0, 0.005), at(s0 + w, hgt, 0.005), at(s0, hgt, 0.005), leaf, outward);
  if (door && detailed)
    for (let k = 1; k < 4; k++) {
      const s = s0 + (w * k) / 4;
      soup.quad(
        at(s - 0.012, 0, 0.01),
        at(s + 0.012, 0, 0.01),
        at(s + 0.012, hgt, 0.01),
        at(s - 0.012, hgt, 0.01),
        rgb("#241A12"),
        outward
      );
    }
  if (!detailed) return;
  // Reveals 12 cm proud make the leaf read as set back into the wall.
  const f = scale(frame, 1.08),
    t = 0.1;
  const base = (s: number): Point => [a[0] + u[0] * s, a[1] + u[1] * s];
  soup.box(base(s0 - t), y + sill, u, t, 0.12, hgt + t, f);
  soup.box(base(s0 + w), y + sill, u, t, 0.12, hgt + t, f);
  soup.box(base(s0 - t), y + sill + hgt, u, w + 2 * t, 0.12, t, f);
  if (door) return;
  soup.box(base(s0 - t - 0.03), y + sill - 0.06, u, w + 2 * t + 0.06, 0.16, 0.07, f);
  const shutter = scale(frame, 0.8);
  soup.box(
    [base(s0 - t - w / 2)[0] + n[0] * 0.02, base(s0 - t - w / 2)[1] + n[1] * 0.02],
    y + sill,
    u,
    w / 2,
    0.035,
    hgt,
    shutter
  );
  soup.box(
    [base(s0 + w + t)[0] + n[0] * 0.02, base(s0 + w + t)[1] + n[1] * 0.02],
    y + sill,
    u,
    w / 2,
    0.035,
    hgt,
    shutter
  );
}

function addRoof(
  soup: Soup,
  rng: () => number,
  seed: number,
  spec: PolygonHouseSpec,
  ring: readonly Point[],
  y: number,
  roof: RGB,
  wall: RGB,
  detailed: boolean,
  party: ReadonlySet<number>
) {
  const { massing } = spec;
  const material = massing.roof.material;
  let form = massing.roof.form;
  let pitch = massing.roof.pitchDeg;
  if (form === "flat" && PITCHED.has(material) && isConvex(ring)) {
    // An old document can still give a thatched or tiled house a flat roof (house-kit.md §5.1).
    form = "gable";
    pitch = material === "thatch" ? 48 : 36;
  }
  const n = ring.length;
  if (form === "flat" || !isConvex(ring)) {
    // A flat roof: a parapet-less slab with a lip.
    const centre = ring.reduce<Point>((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n], [0, 0]);
    for (let i = 0; i < n; i++)
      soup.triangle(
        v3(centre, y + 0.1),
        v3(ring[i], y + 0.1),
        v3(ring[(i + 1) % n], y + 0.1),
        scale(roof, 0.95),
        [0, 1, 0]
      );
    for (let i = 0; i < n; i++) {
      const a = ring[i],
        b = ring[(i + 1) % n];
      const length = distance(a, b) || 1;
      soup.quad(v3(a, y), v3(b, y), v3(b, y + 0.1), v3(a, y + 0.1), scale(wall, 0.9), [
        (b[1] - a[1]) / length,
        0,
        (b[0] - a[0]) / length
      ]);
    }
    return;
  }
  const tan = Math.tan((pitch * Math.PI) / 180);
  const thick = material === "thatch" ? 0.38 : 0.12;
  const az = massing.roof.ridgeAzimuth,
    along: Point = [Math.cos(az), Math.sin(az)];
  /** A roof slope over wall `edge` (from ring[edge] to the next corner), rising to ridge points q0 and q1. */
  type Slope = { edge: number; q0: Point; q1: Point };
  /** How far each wall's eaves reach past it: gable walls carry no verge, so a terrace closes up. */
  const reach = ring.map((_, k) => (party.has(k) ? 0 : EAVES_OVERHANG));
  const slopes: Slope[] = [];
  const ends: { a: Point; b: Point; q: Point }[] = [];
  let rise: number;
  let ridge: [Point, Point] | null = null;
  if (n === 4) {
    const mid = (i: number, j: number) => lerp2(ring[i], ring[j], 0.5);
    const alignment = (i: number) => {
      const p = mid(i, (i + 1) % 4),
        q = mid((i + 2) % 4, (i + 3) % 4),
        d = distance(p, q);
      return d > 1e-6 ? Math.abs((q[0] - p[0]) * along[0] + (q[1] - p[1]) * along[1]) / d : 0;
    };
    const i = alignment(0) >= alignment(1) ? 0 : 1;
    const [A, B, C, D] = [ring[i], ring[(i + 1) % 4], ring[(i + 2) % 4], ring[(i + 3) % 4]];
    const s = lerp2(A, B, 0.5),
      e = lerp2(C, D, 0.5),
      span = distance(s, e),
      half = (distance(A, B) + distance(C, D)) / 4;
    // A hip stands only at a free end; against a neighbour the end is a gable (house-kit.md §5.2).
    const hip0 = form === "hip" && !party.has(i),
      hip1 = form === "hip" && !party.has((i + 2) % 4);
    const inset = Math.min(half, span / (hip0 && hip1 ? 2 : 1) - 0.01);
    rise = Math.min(MAX_ROOF_RISE, half * tan);
    const r0 = hip0 && span > 1e-6 ? lerp2(s, e, inset / span) : s,
      r1 = hip1 && span > 1e-6 ? lerp2(e, s, inset / span) : e;
    ridge = [r0, r1];
    slopes.push({ edge: (i + 1) % 4, q0: r0, q1: r1 }, { edge: (i + 3) % 4, q0: r1, q1: r0 });
    // Hipped ends are slopes of their own with the same eaves; gable ends are walls up to the ridge, with no verge.
    if (hip0) slopes.push({ edge: i, q0: r0, q1: r0 });
    else {
      ends.push({ a: A, b: B, q: r0 });
      reach[i] = 0;
    }
    if (hip1) slopes.push({ edge: (i + 2) % 4, q0: r1, q1: r1 });
    else {
      ends.push({ a: C, b: D, q: r1 });
      reach[(i + 2) % 4] = 0;
    }
  } else {
    // Other convex outlines: every wall slopes to a ridge along the azimuth (CE's own method).
    const cx = ring.reduce((s, p) => s + p[0], 0) / n,
      cy = ring.reduce((s, p) => s + p[1], 0) / n;
    const proj = ring.map(p => (p[0] - cx) * along[0] + (p[1] - cy) * along[1]);
    const half = Math.max(...ring.map(p => Math.abs(-(p[0] - cx) * along[1] + (p[1] - cy) * along[0])));
    const lo = Math.min(...proj) + half * 0.6,
      hi = Math.max(Math.min(...proj) + half * 0.6, Math.max(...proj) - half * 0.6);
    rise = Math.min(MAX_ROOF_RISE, half * 0.8 * tan);
    const onRidge = (k: number): Point => {
      const q = Math.max(lo, Math.min(hi, proj[k]));
      return [cx + along[0] * q, cy + along[1] * q];
    };
    for (let k = 0; k < n; k++) slopes.push({ edge: k, q0: onRidge(k), q1: onRidge((k + 1) % n) });
  }
  const top = y + rise;
  const step = detailed ? 0.6 : 3;
  const planCentre = ring.reduce<Point>((m, p) => [m[0] + p[0] / n, m[1] + p[1] / n], [0, 0]);
  const centre3 = v3(planCentre, y);
  // Eaves corners: where the walls' lines, each moved out by its reach, meet. Shared by neighbouring slopes, so
  // hips and verges close without gaps; the eaves drop by the slope over the reach.
  const outward = (k: number): Point => {
    const a = ring[k],
      b = ring[(k + 1) % n],
      d = distance(a, b) || 1;
    return [(b[1] - a[1]) / d, -(b[0] - a[0]) / d];
  };
  const corner = (k: number): Point => {
    const j = (k + n - 1) % n,
      nj = outward(j),
      nk = outward(k);
    const pj: Point = [ring[j][0] + nj[0] * reach[j], ring[j][1] + nj[1] * reach[j]],
      dj: Point = [ring[k][0] - ring[j][0], ring[k][1] - ring[j][1]],
      pk: Point = [ring[k][0] + nk[0] * reach[k], ring[k][1] + nk[1] * reach[k]],
      dk: Point = [ring[(k + 1) % n][0] - ring[k][0], ring[(k + 1) % n][1] - ring[k][1]];
    const det = dj[0] * dk[1] - dj[1] * dk[0];
    if (Math.abs(det) < 1e-9) return pk;
    const t = ((pk[0] - pj[0]) * dk[1] - (pk[1] - pj[1]) * dk[0]) / det;
    return [pj[0] + dj[0] * t, pj[1] + dj[1] * t];
  };
  for (const { edge, q0, q1 } of slopes) {
    const a2 = corner(edge),
      b2 = corner((edge + 1) % n),
      // Eaves drop by the slope over their reach; a party wall's eaves stay on the wall head.
      ya = y - reach[edge] * tan,
      yb = ya;
    const su = Math.max(1, Math.round(distance(a2, b2) / step)),
      sv = Math.max(1, Math.round(Math.max(distance(a2, q0), distance(b2, q1)) / step));
    const point = (i: number, j: number): V3 => {
      const e = lerp2(a2, b2, i / su),
        r = lerp2(q0, q1, i / su),
        p = lerp2(e, r, j / sv),
        ye = ya + (yb - ya) * (i / su);
      return [p[0], ye + (top - ye) * (j / sv) + thick, -p[1]];
    };
    for (let j = 0; j < sv; j++)
      for (let i = 0; i < su; i++) {
        const p = point(i, j);
        let c = scale(roof, 1 + 0.1 * noise(p[0], p[1], p[2], 0.9, seed + 7) + 0.04 * (rng() - 0.5));
        if (material === "thatch") c = mix(c, rgb("#5F5A44"), 0.25 * Math.max(0, noise(p[0], 0, p[2], 0.35, seed + 3)));
        else if (j % 2) c = scale(c, 0.93);
        soup.quad(point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1), c, [0, 1, 0]);
      }
    // Underside, eaves edge and the verges: the thickness of the covering seen from the street.
    const under = (i: number, j: number): V3 => [point(i, j)[0], point(i, j)[1] - thick, point(i, j)[2]];
    soup.quad(under(0, sv), under(su, sv), under(su, 0), under(0, 0), scale(roof, 0.55), [0, -1, 0]);
    const rim = scale(roof, material === "thatch" ? 0.75 : 0.6);
    const away = (p: V3): V3 => [p[0] - centre3[0], 0, p[2] - centre3[2]];
    const eaveMid = lerp2(a2, b2, 0.5);
    soup.quad(under(0, 0), under(su, 0), point(su, 0), point(0, 0), rim, away(v3(eaveMid, 0)));
    soup.quad(under(0, sv), under(0, 0), point(0, 0), point(0, sv), rim, away(point(0, 0)));
    soup.quad(under(su, 0), under(su, sv), point(su, sv), point(su, 0), rim, away(point(su, 0)));
  }
  for (const { a, b, q } of ends) {
    const m = lerp2(a, b, 0.5);
    soup.triangle(v3(a, y), v3(b, y), v3(q, top), scale(wall, 0.96), [
      m[0] - planCentre[0],
      0,
      -(m[1] - planCentre[1])
    ]);
  }
  if (!ridge || !detailed) return;
  const [r0, r1] = ridge,
    length = distance(r0, r1);
  if (length > 0.3) {
    const u: Point = [(r1[0] - r0[0]) / length, (r1[1] - r0[1]) / length];
    const w = material === "thatch" ? 0.5 : 0.28;
    soup.box(
      [r0[0] + u[1] * (w / 2), r0[1] - u[0] * (w / 2)],
      top + thick - 0.06,
      u,
      length,
      -w,
      material === "thatch" ? 0.2 : 0.14,
      scale(roof, material === "tile" ? 0.8 : 0.7)
    );
  }
  if (length > 1.5 && rng() < 0.7) {
    // A chimney stack astride the ridge, a quarter of the way along.
    const u: Point = [(r1[0] - r0[0]) / length, (r1[1] - r0[1]) / length];
    const at = lerp2(r0, r1, rng() < 0.5 ? 0.25 : 0.75);
    const stone = rgb(material === "thatch" ? "#8A7F70" : "#8D5A45");
    const o: Point = [at[0] - u[0] * 0.4 + u[1] * 0.3, at[1] - u[1] * 0.4 - u[0] * 0.3];
    soup.box(o, top - 1.2, u, 0.8, -0.6, 2.3, stone);
    soup.box(
      [o[0] - u[0] * 0.05 + u[1] * 0.05, o[1] - u[1] * 0.05 - u[0] * 0.05],
      top + 1.1,
      u,
      0.9,
      -0.7,
      0.1,
      scale(stone, 0.85)
    );
  }
}

export function createKitHouse(spec: PolygonHouseSpec, quality: RegionalHouseQuality = "high"): CityStructureMeshes {
  const geometry = createKitHouseGeometry(spec, quality);
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.name = "kit-house";
  group.add(mesh);
  return {
    group,
    pickables: [mesh],
    dispose() {
      geometry.dispose();
      material.dispose();
    }
  };
}
