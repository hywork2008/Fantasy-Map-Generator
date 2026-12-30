import * as THREE from "three";
import { BUILDING_PALETTES } from "@/buildings/appearance/palette";
import type { BuildingAppearance } from "@/buildings/appearance/types";
import type { Point } from "@/city-editor/types/primitives";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { roofOutline } from "@/utils/roofOutline";
import kitParts from "./kitParts.json";
import {
  createPolygonHouseGeometry,
  createPolygonHouses,
  type PolygonHouseSpec,
  polygonHouseSpecKey
} from "./polygonHouses";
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
  note: "Kit house on the measured lot outline: level ridge with twisted slopes on skewed lots, eaves and covering thickness, jettied street front, recessed-looking doors and shuttered windows, close timber framing with braces, board-and-batten, coursed stone or limewash walls with dressed quoins, round-arched shop bays, shop rooms with Blender shelves, chimney stack."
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

export function hashString(text: string): number {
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
  /** One triangle with a colour per corner (the Blender parts' baked shades), turned to face `out`. */
  shadedTriangle(a: V3, b: V3, c: V3, colors: readonly [RGB, RGB, RGB], out: V3) {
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
    let order = [0, 1, 2];
    if (nx * out[0] + ny * out[1] + nz * out[2] < 0) {
      order = [0, 2, 1];
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const corners = [a, b, c];
    for (const k of order) {
      const p = corners[k];
      this.positions.push(p[0], p[1], p[2]);
      this.normals.push(nx / length, ny / length, nz / length);
      this.colors.push(colors[k][0], colors[k][1], colors[k][2]);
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

/**
 * How the kit finishes a wall: a timber frame with plaster infill, vertical boards with battens over the joints, or
 * coursed stone with dressed quoins and stone heads and sills to its openings, or limewashed plaster with the same
 * dressings.
 */
export type KitWallFinish = "frame" | "boarding" | "stone" | "plaster";
/**
 * The appearance wall finishes the kit builds; any other stays with the regional house (regionalHouseSite) and the
 * Opus shop-house's own walls (kitWorkhome). Taking a finish out of this table puts those houses back as they were.
 */
export const KIT_WALL_FINISHES: Readonly<Partial<Record<BuildingAppearance["wallFinish"], KitWallFinish>>> = {
  "plaster-infill": "frame",
  "timber-boarding": "boarding",
  stone: "stone",
  limewash: "plaster"
};

/**
 * The finishes whose near-rectangular lots take the kit in place of the regional house (regionalHouseSite). The
 * regional model's boarded and stone houses carry more of their own detail (relief, shutters, copings), so they keep
 * it there; the kit builds those finishes on the lots the regional model cannot take. Adding a finish here moves its
 * rectangular lots to the kit as well.
 */
export const KIT_RECTANGLE_FINISHES: ReadonlySet<BuildingAppearance["wallFinish"]> = new Set(["plaster-infill"]);

/** What a street house built on the kit (the Opus shop-house, docs/plan/house-kit.md §12) fixes itself. */
export interface KitHouseOptions {
  /** Eaves reach past the walls, so a house keeps its plot's margins. */
  eaves?: number;
  /** The street front's shop openings, metres along it from its first corner, in place of the kit's own choice. */
  shops?: readonly { a: number; b: number }[];
  /** Shops let down for trade, or shuttered. */
  shopsOpen?: boolean;
  /** Eaves reach past each wall of the footprint (by its index), party walls included, in place of `eaves`. */
  reach?: readonly number[];
  /** How many storeys step out over the street, each by the jetty (the kit's own is two). */
  jettyLevels?: number;
  /** Doors, windows, shops and the jetty, but no studs or braces, plain walls and a coarse roof: a Low shop-house. */
  lean?: boolean;
  /** Fixes the house's random choices (windows, chimney) in place of its spec, e.g. whichever side walls are seen. */
  seed?: number;
  /** The ground storey's own finish under the upper storeys' (a stone ground storey under a frame or plaster). */
  groundFinish?: KitWallFinish;
  /** The ground storey's wall colour when it has its own finish. */
  groundWall?: keyof typeof BUILDING_PALETTES;
  /** The street door and shops under round stone arches, the shops with a stone counter (the Midi's shop-house). */
  arched?: boolean;
  /** Barred windows on the ground storey's street front, at these distances from its first corner (a guild house). */
  groundWindows?: readonly number[];
  /** A row of close-set windows across the street front of one storey, `pitch` apart (a guild's Stube). */
  frontRow?: { level: number; at: readonly number[]; pitch: number };
}

export function createKitHouseGeometry(
  spec: PolygonHouseSpec,
  quality: RegionalHouseQuality = "high",
  options: KitHouseOptions = {}
) {
  if (!kitHouseSupported(spec)) return createPolygonHouseGeometry(spec, quality);
  const detailed = quality === "high";
  const seed = options.seed ?? hashString(polygonHouseSpecKey(spec));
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
  const finish = KIT_WALL_FINISHES[appearance.wallFinish];
  // A storey's finish and colour: the ground storey may have its own (a stone ground storey).
  const finishAt = (level: number) => (level === 0 && options.groundFinish) || finish;
  const wallAt = (level: number) =>
    level === 0 && options.groundFinish ? palette(options.groundWall, "#A79C84") : wall;
  const framed = finish === "frame",
    boarded = finish === "boarding",
    stony = finish === "stone";
  // A boarded house has no frame of its own: its door and window frames are of the boards' wood, a shade darker.
  const frame = appearance.framePaletteId
    ? palette(appearance.framePaletteId, "#69513B")
    : boarded
      ? scale(wall, 0.72)
      : rgb("#69513B");
  const soup = new Soup();

  // The street front: the wall nearest the entrance.
  const front = ring
    .map((a, i) => ({ i, d: distance(lerp2(a, ring[(i + 1) % n], 0.5), spec.entrance) }))
    .sort((a, b) => a.d - b.d)[0].i;
  // Upper floors overhang the street only (CE pushes every wall out, into the neighbours).
  // A stone house carries no jetty: its upper floors stand on the walls below.
  const jetty = !stony && isConvex(ring) && n === 4 ? Math.min(JETTY_CAP, massing.jettyMeters) : 0;
  const jettyLevels = options.jettyLevels ?? 2;
  const rings: Point[][] = massing.floors.map((_, level) => {
    if (!jetty || level === 0) return ring;
    const a = ring[front],
      b = ring[(front + 1) % n],
      length = distance(a, b),
      reach = jetty * Math.min(level, jettyLevels),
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
      const out: V3 = [u[1], 0, u[0]];
      const storeyFinish = finishAt(level),
        storeyWall = wallAt(level),
        top = level === massing.floors.length - 1;
      // The open shops' rooms stand behind the street front: the wall is left open over them (shopRoom).
      const rooms =
        level === 0 && i === front && detailed && options.shopsOpen !== false
          ? frontPlan(length, a, u, h, spec.entrance, massing.floors[0].use, options).shops.map(shopRoomOpening)
          : [];
      const paint = wallPainter(soup, a, u, y, out, rooms);
      if (storeyFinish === "boarding")
        boardedWall(paint, a, length, y, h, level, top, storeyWall, seed, detailed && !options.lean);
      else if (storeyFinish === "stone" && detailed && !options.lean)
        stoneWall(paint, length, h, level, top, storeyWall, seed + 97 * i);
      else {
        const steps = detailed && !options.lean ? Math.max(1, Math.round(length / 0.8)) : 1;
        for (let s = 0; s < steps; s++) {
          const p0 = lerp2(a, b, s / steps);
          let c = scale(storeyWall, 1 + 0.06 * noise(p0[0], y, p0[1], 0.7, seed));
          if (level === 0) c = mix(c, rgb("#6B5A48"), 0.12);
          paint((s * length) / steps, ((s + 1) * length) / steps, 0, h, c, c);
        }
      }
      // A lean house's square shop already shows its Blender front: its room stands empty to keep Low's budget.
      for (const room of rooms)
        shopRoom(
          { soup, a, u, n: [u[1], -u[0]], length, y, h },
          room,
          storeyWall,
          !options.lean || room.arched === true
        );
      // A party wall is blind: the neighbour stands against it.
      if (!party.has(i))
        // Each wall draws from its own stream, so its windows do not move when another wall gets more timbers.
        wallDetails(
          soup,
          random(seed + 1009 * (level + 1) + 31 * i),
          a,
          u,
          length,
          y,
          h,
          level,
          i === front,
          storeyFinish ?? "plain",
          frame,
          storeyWall,
          detailed,
          spec.entrance,
          massing.floors[0].use,
          options
        );
    }
    if (level > 0 && jetty) {
      // Soffit under the jettied front and the joist ends that carry it.
      const a0 = rings[level - 1][front],
        b0 = rings[level - 1][(front + 1) % n],
        a1 = r[front],
        b1 = r[(front + 1) % n];
      soup.quad(v3(a0, y), v3(b0, y), v3(b1, y), v3(a1, y), scale(frame, 0.7), [0, -1, 0]);
      if (detailed) {
        // The jetty after the reference house: joist ends at 0.42 m carry the upper sill (bressummer), whose
        // lower arris is moulded; on a framed house curved brackets stand under it from the ground-floor posts.
        const length = distance(a1, b1),
          u: Point = [(b1[0] - a1[0]) / length, (b1[1] - a1[1]) / length],
          step = jetty * (Math.min(level, jettyLevels) - Math.min(level - 1, jettyLevels));
        const reach = distance(a0, a1) > 1e-6 ? step : 0;
        for (let j = 0, k = Math.max(1, Math.round((length - 0.14) / 0.42)); j <= k && !options.lean; j++) {
          const p = lerp2(a1, b1, (0.07 + ((length - 0.14) * j) / k) / length);
          soup.box(
            [p[0] - u[0] * 0.07, p[1] - u[1] * 0.07],
            y - 0.18,
            u,
            0.14,
            -reach - 0.05,
            0.18,
            scale(frame, 0.82)
          );
        }
        const upper: Face = { soup, a: a1, u, n: [u[1], -u[0]], length, y, h: 0 };
        slab(upper, rect(0, 0.0, length, 0.06), 0.04, 0.1, scale(frame, 0.9));
        if (framed && reach > 0.1) {
          const lowerLength = distance(a0, b0),
            lu: Point = [(b0[0] - a0[0]) / lowerLength, (b0[1] - a0[1]) / lowerLength];
          const lower: Face = { soup, a: a0, u: lu, n: [lu[1], -lu[0]], length: lowerLength, y: y - 0.18, h: 0 };
          for (const s of [0.11, lowerLength - 0.11]) placePart(lower, "bracket", s, 0, frame, reach / 0.5);
        }
      }
    }
    y += h;
  });

  // The roof's own stream: the chimney stands in the same place at every level of detail.
  addRoof(
    soup,
    random(seed + 7919),
    seed,
    spec,
    rings[rings.length - 1],
    y,
    roof,
    wall,
    detailed,
    party,
    framed && !options.lean ? frame : null,
    // Per-wall reach is given for the spec's footprint; the ring may run the other way (an involution, as for party).
    options.reach
      ? ring.map((_, k) => options.reach?.[reversed ? (2 * n - 2 - k) % n : k] ?? 0)
      : (options.eaves ?? EAVES_OVERHANG),
    options.lean === true,
    boarded ? wall : null,
    stony ? wall : null
  );

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(soup.positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(soup.normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(soup.colors, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** A wall face seen from outside: s runs along it (left to right), z up from the floor, out away from the wall. */
interface Face {
  soup: Soup;
  a: Point;
  u: Point;
  n: Point;
  length: number;
  y: number;
  h: number;
}
const faceAt = (f: Face, s: number, z: number, out: number): V3 => [
  f.a[0] + f.u[0] * s + f.n[0] * out,
  f.y + z,
  -(f.a[1] + f.u[1] * s + f.n[1] * out)
];

/** A convex outline in the wall's (s, z) plane standing out of the wall from `out0` to `out1`: a timber or board. */
function slab(
  f: Face,
  poly: readonly (readonly [number, number])[],
  out0: number,
  out1: number,
  color: RGB,
  /** Leave out the level edges' faces (a batten's ends, hidden under the drip board and the eaves). */
  open = false
) {
  if (poly.length < 3) return;
  const front = poly.map(([s, z]) => faceAt(f, s, z, out1));
  const back = poly.map(([s, z]) => faceAt(f, s, z, out0));
  const outward: V3 = [f.n[0], 0, -f.n[1]];
  for (let i = 1; i < poly.length - 1; i++) f.soup.triangle(front[0], front[i], front[i + 1], color, outward);
  const cs = poly.reduce((m, p) => m + p[0], 0) / poly.length,
    cz = poly.reduce((m, p) => m + p[1], 0) / poly.length;
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    if (open && Math.abs(poly[i][1] - poly[j][1]) < 1e-9) continue;
    const side = faceAt(f, (poly[i][0] + poly[j][0]) / 2 - cs, (poly[i][1] + poly[j][1]) / 2 - cz, 0),
      origin = faceAt(f, 0, 0, 0);
    f.soup.quad(back[i], back[j], front[j], front[i], scale(color, 0.82), [
      side[0] - origin[0],
      side[1] - origin[1],
      side[2] - origin[2]
    ]);
  }
}
const rect = (s0: number, z0: number, s1: number, z1: number): [number, number][] => [
  [s0, z0],
  [s1, z0],
  [s1, z1],
  [s0, z1]
];

/** A brace along a-b, clipped to the panel between its post, plate and sill faces so its ends sit flush on them
 * (as in the reference model's braces). */
function bracePoly(
  sa: number,
  za: number,
  sb: number,
  zb: number,
  box: readonly [number, number, number, number],
  w = 0.16
): [number, number][] {
  const L = Math.hypot(sb - sa, zb - za),
    us = (sb - sa) / L,
    uz = (zb - za) / L,
    ns = (-uz * w) / 2,
    nz = (us * w) / 2;
  let poly: [number, number][] = [
    [sa - us + ns, za - uz + nz],
    [sb + us + ns, zb + uz + nz],
    [sb + us - ns, zb + uz - nz],
    [sa - us - ns, za - uz - nz]
  ];
  const planes: [0 | 1, number, boolean][] = [
    [0, box[0], true],
    [0, box[1], false],
    [1, box[2], true],
    [1, box[3], false]
  ];
  for (const [axis, bound, above] of planes) {
    const out: [number, number][] = [];
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length],
        pin = above ? p[axis] >= bound : p[axis] <= bound,
        qin = above ? q[axis] >= bound : q[axis] <= bound;
      if (pin) out.push(p);
      if (pin !== qin) {
        const t = (bound - p[axis]) / (q[axis] - p[axis]);
        out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    });
    poly = out;
  }
  return poly;
}

type PartName = keyof typeof kitParts.parts;
const ROLE_COLOURS: Record<string, RGB | null> = {
  timber: null,
  leaf: rgb("#5A3B26"),
  board: rgb("#6A5038"),
  dark: rgb("#1D1915"),
  iron: rgb("#2B2724"),
  // The shop room's back wall takes the colour it is given, as timber does.
  plaster: null,
  pot: rgb("#9A5C3E"),
  cloth: rgb("#7C3F34"),
  linen: rgb("#B9AE95")
};

/** Place a Blender part (assets-src/models/house_parts.py) on the face: its x along s from `s`, y up from `z`, z out
 * of the wall (stretched by `reach`). Timber takes the house's frame colour; every corner keeps its baked shade. */
function placePart(
  f: Face,
  name: PartName,
  s: number,
  z: number,
  timber: RGB,
  reach = 1,
  wide = 1,
  /** Where the part's wall face stands, out from the wall (a shop room's back wall stands behind it). */
  out0 = 0,
  tall = 1
) {
  const part = kitParts.parts[name];
  const p = part.positions,
    nrm = part.normals;
  for (let t = 0; t < part.roles.length; t++) {
    const role = kitParts.roles[part.roles[t]];
    const base = ROLE_COLOURS[role] ?? timber;
    const corner = (k: number): V3 =>
      faceAt(f, s + p[9 * t + 3 * k] * wide, z + p[9 * t + 3 * k + 1] * tall, out0 + p[9 * t + 3 * k + 2] * reach);
    const nx = nrm[9 * t] / wide,
      ny = nrm[9 * t + 1] / tall,
      nz = nrm[9 * t + 2] / reach;
    const normal: V3 = [f.u[0] * nx + f.n[0] * nz, ny, -(f.u[1] * nx + f.n[1] * nz)];
    f.soup.shadedTriangle(
      corner(0),
      corner(1),
      corner(2),
      [0, 1, 2].map(k => scale(base, part.shades[3 * t + k])) as [RGB, RGB, RGB],
      normal
    );
  }
}

interface Opening {
  s0: number;
  s1: number;
  z0: number;
  z1: number;
  /** Under its own stone arch, which takes the place of a lintel. */
  arched?: boolean;
}

/**
 * The face of one wall on one floor, after the reference jettied house (docs/plan/jetty-house-reference.md): corner
 * posts (jowled upstairs), sill and plate, a rail at window-sill height, studs (close on the street front), braces cut
 * flush into the end panels, and the Blender parts for the door, shop front and windows. Only `framed` walls get
 * the timbers; every wall gets its openings.
 */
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
  finish: KitWallFinish | "plain",
  frame: RGB,
  wall: RGB,
  detailed: boolean,
  entrance: Point,
  groundUse: string,
  options: KitHouseOptions = {}
) {
  if (!detailed || length < 0.9) return;
  const f: Face = { soup, a, u, n: [u[1], -u[0]], length, y, h };
  // Timber shades come from a second stream: the windows (drawn from rng) stay put however many timbers there are.
  const shades = random(Math.floor(rng() * 2 ** 31));
  const tone = (k = 1) => scale(frame, k * (0.88 + 0.24 * shades()));
  const openings: Opening[] = [];
  const free = (s0: number, s1: number) =>
    s0 >= 0.3 && s1 <= length - 0.3 && openings.every(o => s1 + 0.25 < o.s0 || s0 - 0.25 > o.s1);
  if (isFront && level === 0) {
    const plan = frontPlan(length, a, u, h, entrance, groundUse, options);
    if (plan.door !== undefined) {
      const s = plan.door;
      placePart(f, "door", s, 0, frame);
      if (options.arched) {
        // A round arch springs from the door frame's head, its tympanum walled in dressed stone.
        // It spans the door's own opening, so its ring stays over the frame, clear of the shops' arches beside it.
        const crown = stoneArch(
          f,
          s - 0.45,
          s + 0.45,
          2.06,
          ARCH_RISE,
          stoneOf(wall),
          shades,
          "tympanum",
          options.lean,
          0.16
        );
        openings.push({ s0: s - 0.61, s1: s + 0.61, z0: 0, z1: crown, arched: true });
      } else openings.push({ s0: s - 0.61, s1: s + 0.61, z0: 0, z1: 2.06 });
    }
    const shopWidth = kitParts.parts.shop.width;
    for (const shop of plan.shops) {
      const { s0, s1 } = shop;
      if (shop.arched) {
        const crown = archedShop(f, s0, s1, options.shopsOpen !== false, stoneOf(wall), wall, shades, options.lean);
        openings.push({ s0: s0 - 0.2, s1: s1 + 0.2, z0: 0.81, z1: crown, arched: true });
        continue;
      }
      // The shop part's 2.0 m opening, stretched to the given one.
      const c = (s0 + s1) / 2,
        w = s1 - s0 + 0.2;
      if (options.shopsOpen === false) {
        // Shuttered: the two leaves stand closed in the opening, with their ledges.
        slab(f, rect(s0, 0.95, s1, 2.15), 0, 0.05, ROLE_COLOURS.board!);
        for (const z of [1.2, 1.9]) slab(f, rect(s0 + 0.05, z, s1 - 0.05, z + 0.1), 0.05, 0.09, ROLE_COLOURS.board!);
        slab(f, rect(s0 - 0.1, 0.81, s1 + 0.1, 0.95), 0, 0.1, scale(frame, 0.92));
        slab(f, rect(s0 - 0.1, 2.15, s1 + 0.1, 2.27), 0, 0.1, scale(frame, 0.92));
      } else placePart(f, "shop", c, 0, frame, 1, w / shopWidth);
      openings.push({ s0: c - w / 2, s1: c + w / 2, z0: 0.81, z1: 2.27 });
    }
  }
  const sill = level === 0 ? 1.05 : 0.9;
  const fits = (wh: number) => sill + wh + 0.3 <= h;
  const tryWindow = (name: "window2" | "window4", c: number, wh: number, width: number) => {
    if (!fits(wh) || !free(c - width / 2, c + width / 2)) return false;
    if (options.lean && !isFront) {
      // Seen from afar: the dark light in its frame, without the part's mullions and shutters.
      slab(f, rect(c - width / 2, sill - 0.06, c + width / 2, sill + wh + 0.06), 0, 0.03, scale(frame, 0.9));
      slab(f, rect(c - width / 2 + 0.08, sill, c + width / 2 - 0.08, sill + wh), 0.03, 0.035, ROLE_COLOURS.dark!);
    } else placePart(f, name, c, sill, frame);
    openings.push({ s0: c - width / 2, s1: c + width / 2, z0: sill - 0.1, z1: sill + wh + 0.1 });
    return true;
  };
  const row = options.frontRow;
  if (isFront && level === 0 && options.groundWindows) {
    // Barred windows beside the door: the ground storey kept the guild's chest and stores.
    for (const c of options.groundWindows)
      if (tryWindow("window2", c, 0.72, 0.91) && !options.lean)
        for (const dx of [-0.2, 0, 0.2])
          slab(f, rect(c + dx - 0.015, sill - 0.02, c + dx + 0.015, sill + 0.74), 0.1, 0.13, ROLE_COLOURS.iron!);
  } else if (isFront && row && level === row.level) {
    // A row of close-set lights across the front (a guild's Stube, Reihenfenster): two-light parts side by side.
    for (const c of row.at) {
      if (!fits(0.72) || c - row.pitch / 2 < 0.25 || c + row.pitch / 2 > length - 0.25) continue;
      // Each light in its frame, the posts between the lights shared; a sill runs under the row at High.
      slab(f, rect(c - row.pitch / 2, sill - 0.06, c + row.pitch / 2, sill + 0.78), 0, 0.03, scale(frame, 0.9));
      slab(
        f,
        rect(c - row.pitch / 2 + 0.07, sill, c + row.pitch / 2 - 0.07, sill + 0.72),
        0.03,
        0.035,
        ROLE_COLOURS.dark!
      );
      if (!options.lean) slab(f, rect(c - row.pitch / 2, sill - 0.1, c + row.pitch / 2, sill - 0.04), 0, 0.1, frame);
      openings.push({ s0: c - row.pitch / 2, s1: c + row.pitch / 2, z0: sill - 0.1, z1: sill + 0.82 });
    }
  } else if (isFront && level > 0) {
    // The street front of an upper floor: a long window of four lights, with a smaller one where there is room.
    const placedWide = length >= 2.6 && tryWindow("window4", length * 0.58, 0.8, 1.65);
    if (!placedWide) tryWindow("window2", length / 2, 0.72, 0.91);
    if (placedWide) tryWindow("window2", length * 0.58 - 1.45, 0.72, 0.91);
  } else {
    const bays = Math.max(1, Math.floor(length / 2.6));
    for (let k = 0; k < bays; k++)
      if (rng() < (isFront ? 0.9 : 0.55)) tryWindow("window2", ((k + 0.5) * length) / bays, 0.72, 0.91);
  }
  if (finish === "boarding") {
    wallBoards(f, openings, level, wall, shades, options.lean === true);
    return;
  }
  if (finish === "stone" || finish === "plaster") {
    if (!options.lean) stoneDressings(f, openings, stoneOf(wall, finish === "plaster"), shades);
    return;
  }
  // A lean house frames only its street front; its other walls keep their windows.
  if (finish !== "frame" || (options.lean && !isFront)) return;

  const post = 0.22,
    plate = 0.2,
    proud = 0.06;
  const member = (s0: number, z0: number, s1: number, z1: number, k = 1, out = proud) =>
    slab(f, rect(s0, z0, s1, z1), 0, out, tone(k));
  // Corner posts, sill and plate.
  member(0, 0, post, h);
  member(length - post, 0, length, h);
  member(post, 0, length - post, plate, 0.92);
  member(post, h - plate, length - post, h, 0.92);
  if (level > 0 && !options.lean) {
    // Jowled heads: the corner posts swell under the plate.
    for (const [s, dir] of [
      [post, 1],
      [length - post, -1]
    ] as const)
      slab(
        f,
        [
          [s, h - plate - 0.45],
          [s + dir * 0.06, h - plate - 0.18],
          [s + dir * 0.06, h - plate],
          [s, h - plate]
        ],
        0,
        proud,
        tone()
      );
  }
  // Every opening stands between two full-height posts (a door and a shop side by side share one); the short
  // studs come only above and below a window, inside its width. No stud is cut off beside an opening.
  const jambs: { s: number; w: number }[] = [];
  for (const o of openings) {
    const w = o.z0 < 0.9 ? 0.18 : 0.15;
    for (const s of [o.s0 - w / 2, o.s1 + w / 2]) {
      const near = jambs.find(j => Math.abs(j.s - s) < 0.2);
      if (near) {
        near.s = (near.s + s) / 2;
        near.w = Math.max(near.w, w);
      } else jambs.push({ s, w });
    }
  }
  for (const j of jambs)
    if (j.s - j.w / 2 > post + 0.04 && j.s + j.w / 2 < length - post - 0.04)
      member(j.s - j.w / 2, plate, j.s + j.w / 2, h - plate, 1, proud - 0.005);
  const rail = sill - 0.12;
  const blocked = (s0: number, s1: number, z0: number, z1: number) =>
    openings.some(o => s1 > o.s0 - 0.2 && s0 < o.s1 + 0.2 && z1 > o.z0 && z0 < o.z1);
  // The rail at window-sill height runs on under the windows (their sills sit on it) and stops only at the door and
  // the shop, whose openings go down through it.
  let start = post;
  const cuts = [...openings].filter(o => o.z0 < rail && o.z1 > rail).sort((p, q) => p.s0 - q.s0);
  for (const o of cuts) {
    if (o.s0 - 0.09 > start) member(start, rail, o.s0 - (o.z0 < 0.9 ? 0.18 : 0), rail + 0.12, 0.95, proud - 0.01);
    start = Math.max(start, o.s1 + (o.z0 < 0.9 ? 0.18 : 0));
  }
  if (length - post > start) member(start, rail, length - post, rail + 0.12, 0.95, proud - 0.01);
  if (options.lean) return;
  // Braces in the end panels: from the corner post's head down to the sill (upward only at the back of a house
  // is not known here, so all are tension braces), cut flush; none where a window or door stands.
  const braceRun = Math.min(1.0, length / 3);
  for (const [corner, dir] of [
    [post, 1],
    [length - post, -1]
  ] as const) {
    const far = corner + dir * braceRun;
    const top = isFront && level > 0 ? rail + 0.12 : plate;
    if (blocked(Math.min(corner, far), Math.max(corner, far), top, h - plate) || braceRun < 0.6) continue;
    const box: [number, number, number, number] =
      dir > 0 ? [corner, length, top, h - plate] : [0, corner, top, h - plate];
    slab(f, bracePoly(corner, h - plate, far, top, box), 0, proud + 0.01, tone(0.95));
  }
  // Studs: close on the street front, wider elsewhere; split round openings and the rail.
  const spacing = isFront ? 0.45 : 0.62;
  const bands: [number, number][] = [
    [plate, rail],
    [rail + 0.12, h - plate]
  ];
  // Each panel between two full-height members (corner posts and jamb posts) is divided evenly, so no stud stands
  // in a sliver beside a post; inside an opening's width the studs come only above and below it.
  const edges: [number, number][] = [
    [0, post],
    ...jambs
      .filter(j => j.s - j.w / 2 > post + 0.04 && j.s + j.w / 2 < length - post - 0.04)
      .map(j => [j.s - j.w / 2, j.s + j.w / 2] as [number, number]),
    [length - post, length]
  ];
  edges.sort((p, q) => p[0] - q[0]);
  const studs: number[] = [];
  for (let e = 0; e + 1 < edges.length; e++) {
    const left = edges[e][1],
      width = edges[e + 1][0] - left;
    const n = Math.max(0, Math.round((width + 0.15) / spacing) - 1);
    for (let i = 1; i <= n; i++) studs.push(left + (width * i) / (n + 1));
  }
  for (const s of studs) {
    for (const [z0, z1] of bands) {
      if (z1 - z0 < 0.2) continue;
      let lo = z0;
      const hits = openings.filter(o => s > o.s0 && s < o.s1 && o.z1 > z0 && o.z0 < z1).sort((p, q) => p.z0 - q.z0);
      for (const o of hits) {
        if (o.z0 - lo > 0.15) member(s - 0.075, lo, s + 0.075, o.z0, 1, proud - 0.015);
        lo = Math.max(lo, o.z1);
      }
      if (z1 - lo > 0.15) member(s - 0.075, lo, s + 0.075, z1, 1, proud - 0.015);
    }
  }
}

/** Board-and-batten (docs/plan/mv-blender-variable-kits.md V5): boards this wide, battens over their joints. */
const BOARD = 0.32,
  BATTEN = 0.065,
  BATTEN_PROUD = 0.028,
  /** The rubble footing a boarded house stands on, and the water-table board over it. */
  FOOTING = 0.42;
const RUBBLE: readonly RGB[] = BUILDING_PALETTES.rubble.map(rgb);

/**
 * The boards of one wall on one floor, each its own shade of weathered wood: darker where rain splashes at the foot
 * of the ground floor and in the shadow under the eaves at the head of the top floor. CE bakes no occlusion for a
 * kit house, so this is the shading it gets in its place. A lean wall is one quad with the same fall of shade.
 */
function boardedWall(
  paint: Painter,
  a: Point,
  length: number,
  y: number,
  h: number,
  level: number,
  top: boolean,
  wall: RGB,
  seed: number,
  detailed: boolean
) {
  const steps = detailed ? Math.max(1, Math.round(length / BOARD)) : 1;
  // Shade bands up the wall: [height, factor].
  const bands: [number, number][] = [[0, level === 0 ? 0.7 : 0.9]];
  if (level === 0) bands.push([Math.min(h, 1.2), 1]);
  if (top) bands.push([Math.max(0, h - 0.9), 1], [h, 0.66]);
  else bands.push([h, level === 0 ? 1 : 0.96]);
  for (let s = 0; s < steps; s++) {
    const k = detailed ? 0.86 + 0.22 * ((Math.imul(seed ^ (s * 2654435761), 1597334677) >>> 0) / 4294967296) : 1;
    const c = scale(wall, k * (1 + 0.05 * noise(a[0], y, a[1] + (s * length) / steps, 0.5, seed)));
    for (let j = 0; j + 1 < bands.length; j++) {
      const [z0, f0] = bands[j],
        [z1, f1] = bands[j + 1];
      if (z1 - z0 < 1e-3) continue;
      paint((s * length) / steps, ((s + 1) * length) / steps, z0, z1, scale(c, f0), scale(c, f1));
    }
  }
}

/**
 * The trim of a boarded wall: corner boards, battens over the board joints (broken by the openings, whose frames
 * are the kit's parts), a drip board at each storey line and, on the ground floor, the rubble footing and the
 * water-table board over it (the northern-wooded profile, regionalHouseStyles.ts).
 */
function wallBoards(
  f: Face,
  openings: readonly Opening[],
  level: number,
  wall: RGB,
  shades: () => number,
  lean: boolean
) {
  const { length, h } = f;
  const tone = (k = 1) => scale(wall, k * (0.8 + 0.16 * shades()));
  const base = level === 0 ? FOOTING : 0;
  if (level === 0) {
    // Rubble in two courses of stones of mixed lengths; none under the door, whose sill steps down to the street.
    const door = openings.filter(o => o.z0 < 0.1);
    const clear = (s0: number, s1: number) => door.every(o => s1 <= o.s0 || s0 >= o.s1);
    const courses = lean
      ? [[0, FOOTING]]
      : [
          [0, 0.2],
          [0.2, FOOTING]
        ];
    // The stones' level faces are left out: the joints between the courses read as mortar, and the water-table
    // board covers the top course.
    courses.forEach(([z0, z1], c) => {
      // The second course breaks joint with the first.
      let s = 0,
        w = lean ? length : c * 0.3;
      while (s < length - 1e-3) {
        if (w > 0 && clear(s, s + w)) {
          const stone = scale(RUBBLE[Math.floor(shades() * 3)], 0.86 + 0.14 * shades());
          slab(f, rect(s, z0, s + w - (lean ? 0 : 0.012), z1 - 0.012), 0, 0.06, stone, !lean);
        }
        s += w;
        w = Math.min(length - s, 0.45 + 0.4 * shades());
      }
    });
    // A lean house keeps the footing (it holds the wall's outline) but none of the trim.
    if (lean) return;
    for (const [s0, s1] of gaps(0, length, door))
      slab(f, rect(s0, FOOTING - 0.012, s1, FOOTING + 0.09), 0, 0.068, tone(0.92));
  } else if (!lean) slab(f, rect(0, 0, length, 0.12), 0, 0.05, tone(0.9));
  if (lean) return;
  // Corner boards, and battens over the joints between them: each split round the openings it meets.
  const corner = 0.15;
  for (const s of [0, length - corner])
    slab(f, rect(s, base, s + corner, h), 0, BATTEN_PROUD + 0.008, tone(0.95), true);
  const z0 = base + (level === 0 ? 0.09 : 0.12);
  for (let s = BOARD; s < length - corner - BATTEN; s += BOARD) {
    if (s < corner + 0.02) continue;
    let lo = z0;
    const hits = openings
      .filter(o => s + BATTEN / 2 > o.s0 && s - BATTEN / 2 < o.s1 && o.z1 > z0 && o.z0 < h)
      .sort((p, q) => p.z0 - q.z0);
    for (const o of hits) {
      if (o.z0 - lo > 0.12) slab(f, rect(s - BATTEN / 2, lo, s + BATTEN / 2, o.z0), 0, BATTEN_PROUD, tone(), true);
      lo = Math.max(lo, o.z1);
    }
    if (h - lo > 0.12) slab(f, rect(s - BATTEN / 2, lo, s + BATTEN / 2, h), 0, BATTEN_PROUD, tone(), true);
  }
}

/** Stone courses (docs/plan/mv-blender-variable-kits.md V5): about this high, the same on every wall of a floor. */
const COURSE = 0.32;
const courseHeights = (h: number) => {
  const n = Math.max(1, Math.round(h / COURSE));
  return Array.from({ length: n + 1 }, (_, k) => (h * k) / n);
};

/**
 * Coursed rubble (the stone-upland profile's "coursed rubble", regionalHouseStyles.ts; Wood, The English Mediaeval
 * House, 1965, ch. 21): each stone its own shade, the courses level round the house so the quoins (stoneDressings)
 * bond with them. The foot of the ground floor and the head of the top floor are shaded, as on the boarded wall.
 */
function stoneWall(paint: Painter, length: number, h: number, level: number, top: boolean, wall: RGB, seed: number) {
  const rows = courseHeights(h);
  const rng = random(seed + 389 * (level + 1));
  for (let k = 0; k + 1 < rows.length; k++) {
    const z0 = rows[k],
      z1 = rows[k + 1];
    // Shade at the course's foot and head: splash at the ground, the eaves' shadow under the roof.
    const fall = (z: number) =>
      (level === 0 ? 0.78 + 0.22 * Math.min(1, z / 1.1) : 1) * (top ? 1 - 0.3 * Math.max(0, (z - (h - 0.8)) / 0.8) : 1);
    let s = 0;
    while (s < length - 1e-3) {
      const w = Math.min(length - s, 0.45 + 0.55 * rng());
      const left = length - s - w < 0.25 ? length - s : w;
      const c = scale(wall, 0.84 + 0.22 * rng());
      paint(s, s + left, z0, z1, scale(c, fall(z0)), scale(c, fall(z1)));
      s += left;
    }
  }
}

/** Paints a patch of a wall, from `lo` at its foot to `hi` at its head: (s, z) in the wall's frame. */
type Painter = (s0: number, s1: number, z0: number, z1: number, lo: RGB, hi: RGB) => void;

/**
 * A painter for one wall of one floor that leaves `holes` (the open shops, whose rooms stand behind them) unpainted:
 * a patch across a hole is split round it, its shade carried on up the patch.
 */
function wallPainter(soup: Soup, a: Point, u: Point, y: number, out: V3, holes: readonly Opening[]): Painter {
  const at = (s: number, z: number): V3 => [a[0] + u[0] * s, y + z, -(a[1] + u[1] * s)];
  const paint: Painter = (s0, s1, z0, z1, lo, hi) => {
    if (s1 - s0 < 1e-4 || z1 - z0 < 1e-4) return;
    const hole = holes.find(o => o.s0 < s1 && o.s1 > s0 && o.z0 < z1 && o.z1 > z0);
    if (hole) {
      const shade = (z: number) => mix(lo, hi, (z - z0) / (z1 - z0));
      const h0 = Math.max(z0, hole.z0),
        h1 = Math.min(z1, hole.z1);
      paint(s0, hole.s0, z0, z1, lo, hi);
      paint(hole.s1, s1, z0, z1, lo, hi);
      const m0 = Math.max(s0, hole.s0),
        m1 = Math.min(s1, hole.s1);
      paint(m0, m1, z0, h0, lo, shade(h0));
      paint(m0, m1, h1, z1, shade(h1), hi);
      return;
    }
    soup.shadedTriangle(at(s0, z0), at(s1, z0), at(s1, z1), [lo, lo, hi], out);
    soup.shadedTriangle(at(s0, z0), at(s1, z1), at(s0, z1), [lo, hi, hi], out);
  };
  return paint;
}

/** A stone gable in courses, each stone clipped to the gable's triangle and shaded under the verges. */
function gableStones(
  soup: Soup,
  rng: () => number,
  a: Point,
  b: Point,
  q: Point,
  y: number,
  rise: number,
  wall: RGB,
  out: V3
) {
  const length = distance(a, b);
  const u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const apex = (q[0] - a[0]) * u[0] + (q[1] - a[1]) * u[1];
  const gable: [number, number][] = [
    [0, 0],
    [length, 0],
    [apex, rise]
  ];
  const at = (sz: readonly [number, number]): V3 => v3([a[0] + u[0] * sz[0], a[1] + u[1] * sz[0]], y + sz[1]);
  const n = Math.max(1, Math.round(rise / COURSE));
  for (let k = 0; k < n; k++) {
    const z0 = (rise * k) / n,
      z1 = (rise * (k + 1)) / n;
    let s = 0;
    while (s < length - 1e-3) {
      const w = Math.min(length - s, 0.45 + 0.55 * rng());
      const cut = clipConvex(rect(s, z0, s + w, z1), gable);
      const c = scale(wall, (0.84 + 0.22 * rng()) * (0.95 - 0.12 * (z0 / rise)));
      for (let i = 1; i + 1 < cut.length; i++) soup.triangle(at(cut[0]), at(cut[i]), at(cut[i + 1]), c, out);
      s += w;
    }
  }
}

/**
 * The dressed stone of a stone wall: quoins at both corners, long and short in turn on the courses, and a lintel
 * over and a sill under each opening (a door or shop takes only the lintel).
 */
function stoneDressings(f: Face, openings: readonly Opening[], stone: RGB, shades: () => number) {
  const { length, h } = f;
  const dressed = (k = 1) => scale(stone, k * (0.92 + 0.12 * shades()));
  const rows = courseHeights(h);
  for (let k = 0; k + 1 < rows.length; k++) {
    const z0 = rows[k] + 0.012,
      z1 = rows[k + 1] - 0.012;
    const long = k % 2 === 0;
    slab(f, rect(0, z0, long ? 0.5 : 0.28, z1), 0, 0.03, dressed());
    slab(f, rect(length - (long ? 0.28 : 0.5), z0, length, z1), 0, 0.03, dressed());
  }
  for (const o of openings) {
    // A window's opening is under 1.2 m high with its frame; a door and a shop come down lower or stand taller.
    const light = o.z0 > 0.5 && o.z1 - o.z0 < 1.2;
    if (o.arched) continue;
    if (o.z1 + 0.08 < h)
      slab(f, rect(o.s0 - 0.12, o.z1, o.s1 + 0.12, Math.min(h - 0.02, o.z1 + 0.22)), 0, 0.04, dressed(0.97));
    if (light) slab(f, rect(o.s0 - 0.06, o.z0 - 0.08, o.s1 + 0.06, o.z0), 0, 0.06, dressed(0.9));
  }
}

/** The dressed stone of a wall: its own stone a shade lighter, or on a plastered wall a pale limestone. */
const stoneOf = (wall: RGB, plastered = false): RGB =>
  plastered ? rgb(BUILDING_PALETTES.limestone[1]) : mix(wall, rgb("#D8D0BC"), 0.3);

/** The rise of a round-headed opening's arch (the Opus shop-house's, opusWorkhome.ts ARCH_RISE). */
const ARCH_RISE = 0.5;

/**
 * A stone arch over the span [s0, s1] springing at `spring`: voussoirs round a segment of `rise` (a semicircle where
 * the span allows), standing proud of the wall. `fill` is what shows under it: a walled tympanum, or the dark of an
 * open bay. Returns the height of the ring's crown.
 */
function stoneArch(
  f: Face,
  s0: number,
  s1: number,
  spring: number,
  rise: number,
  stone: RGB,
  shades: () => number,
  /** A walled tympanum, or the colour of what shows under the arch (the shop room's shade, or dark). */
  fill: "tympanum" | RGB,
  /** Seen from afar (a lean house): three voussoirs. */
  coarse = false,
  ring = 0.2
): number {
  const half = (s1 - s0) / 2,
    f0 = Math.min(rise, half),
    radius = (half * half + f0 * f0) / (2 * f0),
    cs = (s0 + s1) / 2,
    cz = spring + f0 - radius,
    sweep = Math.asin(Math.min(1, half / radius));
  const n = coarse ? 3 : Math.max(5, Math.round(((2 * sweep * radius) / 0.22) | 1));
  const at = (angle: number, r: number): [number, number] => [cs + r * Math.sin(angle), cz + r * Math.cos(angle)];
  // The intrados as a fan, then each voussoir.
  const intrados: [number, number][] = [];
  for (let k = 0; k <= n; k++) intrados.push(at(-sweep + (2 * sweep * k) / n, radius));
  const under: [number, number][] = [[s1, spring], [s0, spring], ...intrados];
  if (fill === "tympanum") slab(f, under, 0, 0.01, scale(stone, 0.88));
  else slab(f, under, 0, 0.004, fill);
  for (let k = 0; k < n; k++) {
    const a0 = -sweep + (2 * sweep * k) / n,
      a1 = -sweep + (2 * sweep * (k + 1)) / n,
      gap = 0.006 / radius;
    slab(
      f,
      [at(a0 + gap, radius), at(a0 + gap, radius + ring), at(a1 - gap, radius + ring), at(a1 - gap, radius)].reverse(),
      0,
      0.05,
      scale(stone, k === (n - 1) / 2 ? 1.04 : 0.9 + 0.12 * shades())
    );
  }
  return cz + radius + ring;
}

/**
 * A round-headed shop bay of the Midi (Garrigou Grandchamp 2002, the "maison polyvalente"): dressed jambs, a stone
 * counter on which the goods stand, and the arch over the bay; open, the dark of the shop shows behind the counter,
 * shut, boarded leaves fill the bay under the arch. Returns the crown of the arch's ring.
 */
function archedShop(
  f: Face,
  s0: number,
  s1: number,
  open: boolean,
  stone: RGB,
  wall: RGB,
  shades: () => number,
  coarse = false
): number {
  const rise = Math.min(ARCH_RISE, (s1 - s0) / 2);
  // The crown stands where the square head's would (the shop head plus a little), as on the Opus shop-house.
  const spring = 2.45 - rise;
  for (const [a, b] of [
    [s0 - 0.2, s0],
    [s1, s1 + 0.2]
  ])
    slab(f, rect(a, 0, b, spring), 0, 0.04, scale(stone, 0.94 + 0.1 * shades()));
  // Open, the shop room stands behind the bay (shopRoom); shut, boarded leaves fill it.
  if (!open) {
    slab(f, rect(s0, 0.95, s1, spring), 0, 0.004, ROLE_COLOURS.board!);
    for (const z of [1.25, 1.95]) slab(f, rect(s0 + 0.05, z, s1 - 0.05, z + 0.1), 0.004, 0.05, ROLE_COLOURS.board!);
  }
  // The counter: a stone slab on the sill wall, its front a little proud.
  slab(f, rect(s0 - 0.05, 0.81, s1 + 0.05, 0.95), 0, 0.42, scale(stone, 1.02));
  // Open, the room's ceiling shows in the arch's head, in shade (shopRoomShade); shut, the dark behind the leaves.
  return stoneArch(
    f,
    s0,
    s1,
    spring,
    rise,
    stone,
    shades,
    open ? shopRoomShade(wall).deep : ROLE_COLOURS.dark!,
    coarse
  );
}

/** A shop on the street front: its opening from s0 to s1 (inside the frame), square-headed or arched. */
interface FrontShop {
  s0: number;
  s1: number;
  arched: boolean;
}

/**
 * Where the door and the shops of a ground floor's street front stand: the door at CE's entrance, where the street or
 * court path arrives (kept clear of the corners), and the shops the layout gives or, for a shop or workshop, one
 * beside the door (Abbey Lawn Cottages), on the wider side between the door post and the corner post; a narrow
 * front takes a narrower shop (down to 1.5 m overall). The walls (the shop rooms) and their details share it.
 */
function frontPlan(
  length: number,
  a: Point,
  u: Point,
  h: number,
  entrance: Point,
  groundUse: string,
  options: KitHouseOptions
): { door?: number; shops: FrontShop[] } {
  if (length < 1.7) return { shops: [] };
  const along = (entrance[0] - a[0]) * u[0] + (entrance[1] - a[1]) * u[1];
  const edge = options.shops ? 0.66 : 0.78;
  const door = Math.max(Math.min(edge, length / 2), Math.min(length - edge, along));
  if (options.shops)
    return { door, shops: options.shops.map(o => ({ s0: o.a, s1: o.b, arched: options.arched === true })) };
  const shops: FrontShop[] = [];
  if ((groundUse === "retail" || groundUse === "craft") && h >= 2.5) {
    const shopWidth = kitParts.parts.shop.width,
      gap = 0.16,
      corner = 0.22;
    const rightRoom = length - corner - (door + 0.61 + gap),
      leftRoom = door - 0.61 - gap - corner;
    const room = Math.max(rightRoom, leftRoom);
    if (room >= 1.5) {
      const w = Math.min(shopWidth, room);
      const c = rightRoom >= leftRoom ? door + 0.61 + gap + w / 2 : door - 0.61 - gap - w / 2;
      shops.push({ s0: c - w / 2 + 0.1, s1: c + w / 2 - 0.1, arched: false });
    }
  }
  return { door, shops };
}

/** How deep a shop room runs back from the street front. */
const SHOP_ROOM = 0.9;

/** The open bay of a shop, where the wall gives onto its room: above the counter, up to the head or the arch's spring. */
function shopRoomOpening(shop: FrontShop): Opening {
  if (shop.arched)
    return {
      s0: shop.s0,
      s1: shop.s1,
      z0: 0.95,
      z1: 2.45 - Math.min(ARCH_RISE, (shop.s1 - shop.s0) / 2),
      arched: true
    };
  // The square shop part's opening is 2.0 m of its 2.2 m, stretched to the shop.
  const c = (shop.s0 + shop.s1) / 2,
    half = ((shop.s1 - shop.s0 + 0.2) * (2.0 / 2.2)) / 2;
  return { s0: c - half, s1: c + half, z0: 0.95, z1: 2.15 };
}

/** The shop room's walls in the house's wall colour, in shade: lit at the bay, darker the further in. */
function shopRoomShade(wall: RGB): { inner: RGB; deep: RGB } {
  // Linear colours: a third of the sunlit wall reads as a room in shade.
  const inner = scale(mix(wall, rgb("#B8AA92"), 0.3), 0.34);
  return { inner, deep: scale(inner, 0.5) };
}

/**
 * The room behind an open shop (HY: an open front shows what is inside, never a dark board): its side walls and
 * ceiling in the house's wall colour, a shade darker the further in, and the Blender shelves and goods on its back
 * wall (assets-src/models/house_parts.py, shop-back), stretched to the bay.
 */
function shopRoom(f: Face, room: Opening, wall: RGB, shelves: boolean) {
  const { inner, deep } = shopRoomShade(wall);
  const p = (s: number, z: number, out: number) => faceAt(f, s, z, out);
  const along: V3 = [f.u[0], 0, -f.u[1]];
  const { s0, s1, z0, z1 } = room;
  const d = -SHOP_ROOM;
  // Sides, facing into the room.
  f.soup.shadedTriangle(p(s0, z0, 0), p(s0, z0, d), p(s0, z1, d), [inner, deep, deep], along);
  f.soup.shadedTriangle(p(s0, z0, 0), p(s0, z1, d), p(s0, z1, 0), [inner, deep, inner], along);
  const back: V3 = [-along[0], 0, -along[2]];
  f.soup.shadedTriangle(p(s1, z0, 0), p(s1, z0, d), p(s1, z1, d), [inner, deep, deep], back);
  f.soup.shadedTriangle(p(s1, z0, 0), p(s1, z1, d), p(s1, z1, 0), [inner, deep, inner], back);
  // Ceiling and the inner counter's top.
  f.soup.shadedTriangle(p(s0, z1, 0), p(s1, z1, 0), p(s1, z1, d), [inner, inner, deep], [0, -1, 0]);
  f.soup.shadedTriangle(p(s0, z1, 0), p(s1, z1, d), p(s0, z1, d), [inner, deep, deep], [0, -1, 0]);
  f.soup.shadedTriangle(p(s0, z0, 0), p(s1, z0, 0), p(s1, z0, d), [inner, inner, deep], [0, 1, 0]);
  f.soup.shadedTriangle(p(s0, z0, 0), p(s1, z0, d), p(s0, z0, d), [inner, deep, deep], [0, 1, 0]);
  // The back wall with its shelves, clipped to the room's height.
  const width = s1 - s0,
    part = kitParts.parts["shop-back"];
  if (shelves)
    placePart(f, "shop-back", (s0 + s1) / 2, z0, inner, 1, width / part.width, d, Math.min(1, (z1 - z0) / part.height));
}

/** The stretches of [s0, s1] left between openings. */
function gaps(s0: number, s1: number, openings: readonly Opening[]): [number, number][] {
  const result: [number, number][] = [];
  let at = s0;
  for (const o of [...openings].sort((p, q) => p.s0 - q.s0)) {
    if (o.s0 > at) result.push([at, Math.min(o.s0, s1)]);
    at = Math.max(at, o.s1);
  }
  if (at < s1) result.push([at, s1]);
  return result.filter(([a, b]) => b - a > 0.05);
}

/** Battens on a boarded gable, over the joints of its vertical boards, clipped to the gable's triangle. */
function gableBoards(
  soup: Soup,
  rng: () => number,
  a: Point,
  b: Point,
  q: Point,
  y: number,
  rise: number,
  wall: RGB,
  thick: number,
  lean: boolean
) {
  const length = distance(a, b);
  if (length < 1.5 || rise < 0.5) return;
  const u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const f: Face = { soup, a, u, n: [u[1], -u[0]], length, y, h: rise };
  const apex = (q[0] - a[0]) * u[0] + (q[1] - a[1]) * u[1];
  const gable: [number, number][] = [
    [0, 0],
    [length, 0],
    [apex, rise]
  ];
  // Barge boards over the covering's edge, running on past the apex where they cross as gable horns (the
  // northern-wooded profile's crossed horns, regionalHouseStyles.ts).
  const horn = 0.45;
  for (const [s0, z0] of gable.slice(0, 2)) {
    const L = Math.hypot(apex - s0, rise - z0),
      ds = (apex - s0) / L,
      dz = (rise - z0) / L,
      s1 = apex + ds * horn,
      z1 = rise + dz * horn;
    slab(
      f,
      ds > 0
        ? [
            [s0, z0 - 0.1],
            [s1, z1 - 0.1],
            [s1, z1 + thick + 0.06],
            [s0, z0 + thick + 0.06]
          ]
        : [
            [s1, z1 - 0.1],
            [s0, z0 - 0.1],
            [s0, z0 + thick + 0.06],
            [s1, z1 + thick + 0.06]
          ],
      0.01,
      0.06,
      scale(wall, 0.7)
    );
  }
  // A lean house keeps the barge boards and horns (they hold its height) but none of the trim.
  if (lean) return;
  // The drip board at the gable's foot, then the battens.
  slab(f, rect(0, 0, length, 0.12), 0, 0.05, scale(wall, 0.78));
  for (let s = BOARD; s < length - BATTEN; s += BOARD) {
    const cut = clipConvex(rect(s - BATTEN / 2, 0.12, s + BATTEN / 2, rise), gable);
    if (cut.length >= 3 && Math.max(...cut.map(p => p[1])) - 0.12 > 0.15)
      slab(f, cut, 0, BATTEN_PROUD, scale(wall, 0.8 + 0.16 * rng()), true);
  }
}

/** Keeps the part of a convex polygon (s, z) inside the convex polygon `clip` (counter-clockwise). */
function clipConvex(poly: [number, number][], clip: readonly (readonly [number, number])[]): [number, number][] {
  let out = poly;
  for (let k = 0; k < clip.length && out.length; k++) {
    const [ps, pz] = clip[k],
      [qs, qz] = clip[(k + 1) % clip.length];
    const side = ([s, z]: [number, number]) => (qs - ps) * (z - pz) - (qz - pz) * (s - ps);
    const next: [number, number][] = [];
    for (let i = 0; i < out.length; i++) {
      const c = out[i],
        d = out[(i + 1) % out.length],
        sc = side(c),
        sd = side(d);
      if (sc >= 0) next.push(c);
      if (sc >= 0 !== sd >= 0) {
        const t = sc / (sc - sd);
        next.push([c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t]);
      }
    }
    out = next;
  }
  return out;
}

/**
 * The framed gable above the top floor's wall plate, after the reference house: principal rafters along the
 * verges, a collar at mid-height, a king post up to the apex and studs in the panels, each cut to the gable.
 */
function gableFrame(soup: Soup, rng: () => number, a: Point, b: Point, q: Point, y: number, rise: number, frame: RGB) {
  const length = distance(a, b);
  if (length < 1.5 || rise < 0.8) return;
  const u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const f: Face = { soup, a, u, n: [u[1], -u[0]], length, y, h: rise };
  const apex = (q[0] - a[0]) * u[0] + (q[1] - a[1]) * u[1];
  const gable: [number, number][] = [
    [0, 0],
    [length, 0],
    [apex, rise]
  ];
  const tone = (k = 1) => scale(frame, k * (0.88 + 0.24 * rng()));
  const proud = 0.06;
  const put = (poly: [number, number][], k: number, out = proud) => {
    const cut = clipConvex(poly, gable);
    let area = 0;
    for (let i = 0; i < cut.length; i++) {
      const [s0, z0] = cut[i],
        [s1, z1] = cut[(i + 1) % cut.length];
      area += s0 * z1 - s1 * z0;
    }
    // Slivers in the gable's sharp corners are left out.
    if (cut.length >= 3 && area / 2 > 0.01) slab(f, cut, 0, out, tone(k));
  };
  // Principal rafters: strips 0.18 m wide inside each verge.
  const w = 0.18;
  for (const [[s0, z0], [s1, z1]] of [
    [gable[2], gable[0]],
    [gable[1], gable[2]]
  ] as const) {
    const L = Math.hypot(s1 - s0, z1 - z0),
      ns = (-(z1 - z0) / L) * w,
      nz = ((s1 - s0) / L) * w;
    put(
      [
        [s0, z0],
        [s1, z1],
        [s1 + ns, z1 + nz],
        [s0 + ns, z0 + nz]
      ].map(([s, z]) => [s, z] as [number, number]),
      0.9,
      proud + 0.01
    );
  }
  // Collar and king post.
  const collar = rise * 0.45;
  put(
    [
      [0, collar],
      [length, collar],
      [length, collar + 0.16],
      [0, collar + 0.16]
    ],
    0.92
  );
  put(
    [
      [apex - 0.1, 0],
      [apex + 0.1, 0],
      [apex + 0.1, rise],
      [apex - 0.1, rise]
    ],
    1
  );
  // Studs, evenly in each half between the wall's corner and the king post, broken by the collar.
  for (const [s0, s1] of [
    [0.1, apex - 0.1],
    [apex + 0.1, length - 0.1]
  ] as const) {
    const width = s1 - s0,
      n = Math.max(0, Math.round((width + 0.15) / 0.5) - 1);
    for (let i = 1; i <= n; i++) {
      const s = s0 + (width * i) / (n + 1);
      for (const [z0, z1] of [
        [0, collar],
        [collar + 0.16, rise]
      ] as const)
        put(
          [
            [s - 0.075, z0],
            [s + 0.075, z0],
            [s + 0.075, z1],
            [s - 0.075, z1]
          ],
          1,
          proud - 0.015
        );
    }
  }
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
  party: ReadonlySet<number>,
  frame: RGB | null,
  eaves: number | readonly number[],
  lean = false,
  boards: RGB | null = null,
  stones: RGB | null = null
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
  const reach = ring.map((_, k) => (typeof eaves === "number" ? (party.has(k) ? 0 : eaves) : eaves[k]));
  const slopes: Slope[] = [];
  const ends: { edge: number; a: Point; b: Point; q: Point }[] = [];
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
      ends.push({ edge: i, a: A, b: B, q: r0 });
      reach[i] = 0;
    }
    if (hip1) slopes.push({ edge: (i + 2) % 4, q0: r1, q1: r1 });
    else {
      ends.push({ edge: (i + 2) % 4, a: C, b: D, q: r1 });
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
  const step = detailed && !lean ? 0.6 : 3;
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
  for (const { edge, a, b, q } of ends) {
    const m = lerp2(a, b, 0.5);
    const outward: V3 = [m[0] - planCentre[0], 0, -(m[1] - planCentre[1])];
    if (stones && detailed && !lean)
      gableStones(soup, random(seed + 829 * (edge + 1)), a, b, q, y, rise, stones, outward);
    else soup.triangle(v3(a, y), v3(b, y), v3(q, top), scale(wall, 0.96), outward);
    if (frame && detailed && !party.has(edge))
      gableFrame(soup, random(seed + 613 * (edge + 1)), a, b, q, y, rise, frame);
    if (boards && detailed && !party.has(edge))
      gableBoards(soup, random(seed + 613 * (edge + 1)), a, b, q, y, rise, boards, thick, lean);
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
  // The chimney draws from its own stream, so it stands in the same place however finely the roof is cut.
  const stack = random(seed + 4271);
  if (length > 1.5 && stack() < 0.7) {
    // A chimney stack astride the ridge, a quarter of the way along.
    const u: Point = [(r1[0] - r0[0]) / length, (r1[1] - r0[1]) / length];
    const at = lerp2(r0, r1, stack() < 0.5 ? 0.25 : 0.75);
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

/**
 * A terrace of three jettied shops on the reference house's plots (docs/plan/jetty-house-reference.md: 4.2 m fronts,
 * 5.8 m deep, eaves to the street, plain tiles), the back wall a little skewed as CE's lots are. The middle house
 * has party walls on both sides, the ends on one.
 */
export function kitTerraceSpecs(): PolygonHouseSpec[] {
  return [0, 1, 2].map(k => {
    const x0 = (k - 1.5) * 4.2,
      x1 = x0 + 4.2,
      skew = 0.25;
    const partyWalls = k === 0 ? [1] : k === 2 ? [3] : [1, 3];
    return {
      footprint: [
        [x0, -2.9],
        [x1, -2.9],
        [x1 + skew, 2.9],
        [x0 + skew, 2.9]
      ],
      entrance: [x0 + 1.0, -2.9],
      massing: {
        storeys: 2,
        floors: [
          { level: 0, use: k === 1 ? "craft" : "retail", heightMeters: 2.75 },
          { level: 1, use: "residential", heightMeters: 2.55 }
        ],
        cellar: false,
        jettyMeters: 0.45,
        eaveHeightMeters: 5.3,
        baseElevationMeters: 0,
        tint: 1,
        wall: "timber-frame",
        roof: { form: "gable", pitchDeg: 50, ridgeAzimuth: 0, material: "tile", partyWalls }
      },
      appearance: {
        version: 1,
        profileId: "northern-urban",
        wallPaletteId: "limewash",
        roofPaletteId: "urban-tile",
        framePaletteId: "timber",
        shadeBin: k as 0 | 1 | 2,
        wallFinish: "plaster-infill"
      }
    } as PolygonHouseSpec;
  });
}

/** MV's kit samples: CE's three polygon sample lots and, behind them, the jettied terrace. */
export function createKitHouseSamples(quality: RegionalHouseQuality = "high"): CityStructureMeshes {
  const samples = createPolygonHouses(quality, createKitHouse);
  const row = kitTerraceSpecs().map(spec => createKitHouse(spec, quality));
  const group = new THREE.Group();
  group.add(samples.group);
  for (const house of row) {
    house.group.position.z = -12;
    group.add(house.group);
  }
  return {
    group,
    pickables: [...samples.pickables, ...row.flatMap(house => house.pickables)],
    dispose() {
      samples.dispose();
      for (const house of row) house.dispose();
    }
  };
}
