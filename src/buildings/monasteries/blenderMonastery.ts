import * as THREE from "three";
import partsHigh from "@/buildings/blender/models/monastery-parts.high.json";
import partsLow from "@/buildings/blender/models/monastery-parts.low.json";
import type { Point } from "@/city-editor/types/document";
import type { MonasteryProfile, PrecinctBuilding } from "@/city-editor/types/vector/monastery";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import type { MonasteryContext } from "./monasteryComponents";

/**
 * The Latin religious houses on Blender parts (docs/plan/mv-blender-variable-kits.md §4.7, V6): the walls, roofs and
 * floors follow the fitted plan's polygons, as every precinct is shaped to its block, and the dressed stonework is
 * placed on them from assets-src/models/monastery.py (lancets and buttresses, the west doorway and window, the range
 * windows and doors, the cloister arcade, the bellcote, the belfry openings, the gate arch and the wall coping).
 * Heights are the plan's own (monasteryContext): church walls 7.2 units, ranges and the gatehouse 5.4, the crossing
 * tower 14 and a bell tower 10, the cloister walk's eaves 2.8 at the garth and 3.3 at the ranges, the precinct wall
 * 1.8; a unit is the plan's scale in metres. Walls are coursed stone, each block its own shade, darker at the foot;
 * roofs are slate over the church and tile over the ranges, in courses.
 */

interface PartData {
  positions: number[];
  normals: number[];
  colors: number[];
}
type PartName = keyof typeof partsHigh;
type Parts = Record<PartName, PartData>;
type RGB = readonly [number, number, number];

const PITCH = Math.tan((32 * Math.PI) / 180);
const linear = (hex: string): RGB => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
const STONE = linear("#B3A890");
const SLATE = linear("#59616A");
const TILE = linear("#9A5A44");
/**
 * How a house of each faith looks (plan D4): its walls and roofs, the windows and doorway of its church and ranges,
 * the crown over its dome and the kind of its bell tower. A Latin house keeps its own church (lancets, buttresses, west
 * front); every other house builds its church as the arms of the Orthodox plan, with its faith's windows and crown.
 */
interface HouseStyle {
  wall: RGB;
  sacredRoof: RGB;
  rangeRoof: RGB;
  /** The church's windows and their sill; the ranges' windows and their scale. */
  window: PartName;
  sill: number;
  rangeWindow: PartName;
  rangeScale: number;
  portal: PartName;
  crown: "onion" | "saucer-dome" | "islamic-dome" | "stupa" | "tiered-roof";
  tower: "latin" | "orthodox" | "plain" | "minaret" | "pagoda";
  /** Limewashed or plastered: its blocks differ less. */
  rendered: boolean;
}
const STYLES: Record<MonasteryProfile, HouseStyle> = {
  latin: {
    wall: STONE,
    sacredRoof: SLATE,
    rangeRoof: TILE,
    window: "lancet",
    sill: 3.4,
    rangeWindow: "range-window",
    rangeScale: 1,
    portal: "portal",
    crown: "onion",
    tower: "latin",
    rendered: false
  },
  orthodox: {
    wall: linear("#D8D2C3"),
    sacredRoof: linear("#4F6B5E"),
    rangeRoof: TILE,
    window: "round-window",
    sill: 3.0,
    rangeWindow: "round-window",
    rangeScale: 0.6,
    portal: "round-portal",
    crown: "onion",
    tower: "orthodox",
    rendered: true
  },
  // A sanctuary of marble-faced ashlar under terracotta, its dome low (Vitruvius IV; the Pantheon).
  classical: {
    wall: linear("#D6CCB8"),
    sacredRoof: linear("#A35B3F"),
    rangeRoof: TILE,
    window: "square-window",
    sill: 3.2,
    rangeWindow: "square-window",
    rangeScale: 1,
    portal: "classical-door",
    crown: "saucer-dome",
    tower: "plain",
    rendered: false
  },
  // A Protestant college: plain limewashed walls under slate.
  protestant: {
    wall: linear("#E2DDD2"),
    sacredRoof: SLATE,
    rangeRoof: SLATE,
    window: "square-window",
    sill: 3.2,
    rangeWindow: "square-window",
    rangeScale: 1,
    portal: "classical-door",
    crown: "saucer-dome",
    tower: "plain",
    rendered: true
  },
  // A folk shrine of earth-washed rubble under thatch.
  folk: {
    wall: linear("#B7A486"),
    sacredRoof: linear("#958562"),
    rangeRoof: linear("#958562"),
    window: "square-window",
    sill: 3.0,
    rangeWindow: "square-window",
    rangeScale: 0.8,
    portal: "range-door",
    crown: "saucer-dome",
    tower: "plain",
    rendered: true
  },
  // A khanqah of limewashed walls, horseshoe windows, a pointed dome and a minaret (Cairo, 14th-15th c.).
  islamic: {
    wall: linear("#E3D8C2"),
    sacredRoof: linear("#B98C62"),
    rangeRoof: linear("#B98C62"),
    window: "horseshoe-window",
    sill: 3.0,
    rangeWindow: "horseshoe-window",
    rangeScale: 0.7,
    portal: "round-portal",
    crown: "islamic-dome",
    tower: "minaret",
    rendered: true
  },
  // A vihara of ochre plaster under terracotta, its stupa and pagoda (Sanchi; Nalanda).
  dharmic: {
    wall: linear("#C9A46C"),
    sacredRoof: TILE,
    rangeRoof: TILE,
    window: "square-window",
    sill: 3.0,
    rangeWindow: "square-window",
    rangeScale: 0.8,
    portal: "range-door",
    crown: "stupa",
    tower: "pagoda",
    rendered: true
  },
  // A temple monastery of white plaster under dark grey tiles, its tiered roofs and pagoda (Hōryū-ji).
  eastAsian: {
    wall: linear("#E0DACD"),
    sacredRoof: linear("#4A4D52"),
    rangeRoof: linear("#4A4D52"),
    window: "square-window",
    sill: 3.0,
    rangeWindow: "square-window",
    rangeScale: 0.8,
    portal: "range-door",
    crown: "tiered-roof",
    tower: "pagoda",
    rendered: true
  }
};
const FLOOR = linear("#A39A88");
const scaled = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** A stream of numbers in [0, 1) from a seed, the same on every run. */
function stream(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
    s ^= s >>> 13;
    return (s >>> 0) / 4294967296;
  };
}

const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const len = (a: Point) => Math.hypot(a[0], a[1]);
const unit = (a: Point): Point => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l];
};
const centroid = (ring: readonly Point[]): Point =>
  ring.reduce<Point>((m, p) => [m[0] + p[0] / ring.length, m[1] + p[1] / ring.length], [0, 0]);
function inside(p: Point, ring: readonly Point[]) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i],
      [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Triangles in CE's frame (plan x, height, -plan y), with a colour per corner. */
class Mason {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];
  /** The walls' colour and the church's roof; a church on the Orthodox plan (every faith but the Latin). */
  readonly stone: RGB;
  readonly sacredRoof: RGB;
  readonly crossPlan: boolean;
  constructor(
    readonly parts: Parts,
    readonly high: boolean,
    readonly style: HouseStyle = STYLES.latin
  ) {
    this.stone = style.wall;
    this.sacredRoof = style.sacredRoof;
    this.crossPlan = style !== STYLES.latin;
  }
  /** One triangle from plan points and heights, turned to face `out` (a CE-frame direction). */
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, colors: readonly [RGB, RGB, RGB], out?: THREE.Vector3) {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (n.lengthSq() < 1e-12) return;
    n.normalize();
    let order = [0, 1, 2];
    if (out && n.dot(out) < 0) {
      n.negate();
      order = [0, 2, 1];
    }
    const corners = [a, b, c];
    for (const k of order) {
      this.positions.push(corners[k].x, corners[k].y, corners[k].z);
      this.normals.push(n.x, n.y, n.z);
      this.colors.push(...colors[k]);
    }
  }
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, lo: RGB, hi: RGB, out?: THREE.Vector3) {
    this.tri(a, b, c, [lo, lo, hi], out);
    this.tri(a, c, d, [lo, hi, hi], out);
  }
  /**
   * A Blender part on a wall: its x along `u` from plan point `at` (stretched by `sx`), its z out along `n`, its y up
   * from `y`; every length times `s`.
   */
  place(name: PartName, at: Point, y: number, u: Point, n: Point, s: number, sx = 1) {
    const part = this.parts[name];
    const p = part.positions,
      nn = part.normals,
      c = part.colors;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i] * s * sx,
        z = p[i + 2] * s;
      this.positions.push(at[0] + u[0] * x + n[0] * z, y + p[i + 1] * s, -(at[1] + u[1] * x + n[1] * z));
      const nx = nn[i] / sx,
        nz = nn[i + 2];
      const v = new THREE.Vector3(u[0] * nx + n[0] * nz, nn[i + 1], -(u[1] * nx + n[1] * nz)).normalize();
      this.normals.push(v.x, v.y, v.z);
      this.colors.push(c[i], c[i + 1], c[i + 2]);
    }
  }
  /** A part stretched along its own axes by `size` (x along u, y up, z along n), from plan point `at` at height y. */
  placeScaled(name: PartName, at: Point, y: number, u: Point, n: Point, size: readonly [number, number, number]) {
    const part = this.parts[name];
    const p = part.positions,
      nn = part.normals,
      c = part.colors;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i] * size[0],
        z = p[i + 2] * size[2];
      this.positions.push(at[0] + u[0] * x + n[0] * z, y + p[i + 1] * size[1], -(at[1] + u[1] * x + n[1] * z));
      const v = new THREE.Vector3(
        u[0] * (nn[i] / size[0]) + n[0] * (nn[i + 2] / size[2]),
        nn[i + 1] / size[1],
        -(u[1] * (nn[i] / size[0]) + n[1] * (nn[i + 2] / size[2]))
      ).normalize();
      this.normals.push(v.x, v.y, v.z);
      this.colors.push(c[i], c[i + 1], c[i + 2]);
    }
  }
  /**
   * The face of a stone wall from plan a to b, between heights y0 and y1, seen from `n` (plan): coursed blocks at
   * High, one patch at Low; darker at the foot. `holes` are left open: [s0, s1, z0, z1] along the wall from a.
   */
  wall(a: Point, b: Point, y0: number, y1: number, n: Point, s: number, seed: number, holes: number[][] = []) {
    const length = len(sub(b, a));
    if (length < 1e-3 || y1 - y0 < 1e-3) return;
    const u = unit(sub(b, a));
    const out = new THREE.Vector3(n[0], 0, -n[1]);
    const at = (t: number, y: number) => new THREE.Vector3(a[0] + u[0] * t, y, -(a[1] + u[1] * t));
    const foot = (y: number) => 0.74 + 0.26 * Math.min(1, (y - y0) / (1.6 * s));
    const paint = (t0: number, t1: number, z0: number, z1: number, c: RGB): void => {
      if (t1 - t0 < 1e-4 || z1 - z0 < 1e-4) return;
      const hole = holes.find(h => h[0] < t1 && h[1] > t0 && h[2] < z1 && h[3] > z0);
      if (hole) {
        paint(t0, Math.min(t1, hole[0]), z0, z1, c);
        paint(Math.max(t0, hole[1]), t1, z0, z1, c);
        const m0 = Math.max(t0, hole[0]),
          m1 = Math.min(t1, hole[1]);
        paint(m0, m1, z0, Math.max(z0, hole[2]), c);
        paint(m0, m1, Math.min(z1, hole[3]), z1, c);
        return;
      }
      this.quad(at(t0, z0), at(t1, z0), at(t1, z1), at(t0, z1), scaled(c, foot(z0)), scaled(c, foot(z1)), out);
    };
    if (!this.high) {
      paint(0, length, y0, y1, this.stone);
      return;
    }
    const rng = stream(seed);
    const course = 0.5 * s;
    const rows = Math.max(1, Math.round((y1 - y0) / course));
    for (let k = 0; k < rows; k++) {
      const z0 = y0 + ((y1 - y0) * k) / rows,
        z1 = y0 + ((y1 - y0) * (k + 1)) / rows;
      let t = 0;
      while (t < length - 1e-3) {
        const w = Math.min(length - t, (0.7 + 0.9 * rng()) * s);
        const step = length - t - w < 0.3 * s ? length - t : w;
        // Limewash hides the coursing: its blocks differ less.
        paint(t, t + step, z0, z1, scaled(this.stone, this.style.rendered ? 0.95 + 0.06 * rng() : 0.86 + 0.2 * rng()));
        t += step;
      }
    }
  }
  /** A roof plane through four CE-frame corners, in courses running along a-b (the eaves) at High. */
  roof(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, colour: RGB, s: number, seed: number) {
    const out = new THREE.Vector3(0, 1, 0);
    const rows = this.high ? Math.max(1, Math.round(a.distanceTo(d) / (0.45 * s))) : 1;
    const rng = stream(seed);
    for (let k = 0; k < rows; k++) {
      const t0 = k / rows,
        t1 = (k + 1) / rows;
      const p0 = a.clone().lerp(d, t0),
        p1 = b.clone().lerp(c, t0),
        p2 = b.clone().lerp(c, t1),
        p3 = a.clone().lerp(d, t1);
      const tone = scaled(colour, this.high ? 0.9 + 0.14 * rng() : 1);
      this.quad(p0, p1, p2, p3, scaled(tone, 0.82), tone, out);
    }
  }
  finish(name: string): CityStructureMeshes {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    const group = new THREE.Group();
    group.name = name;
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
}

/** Is the house Orthodox (its own kind, or a house of the Orthodox faith on another plan)? */
/** The look of a house: its faith's, or its kind's where the plan names none. */
const styleOf = (context: MonasteryContext): HouseStyle =>
  STYLES[context.plan.profile ?? (context.plan.kind === "orthodoxMonastery" ? "orthodox" : "latin")];
const masonFor = (high: boolean, context: MonasteryContext) =>
  new Mason((high ? partsHigh : partsLow) as unknown as Parts, high, styleOf(context));

/**
 * The plan's buildings a Blender monastery builds: every building of every house, each under its faith's crown (a
 * dome stands only on the Orthodox plan, which the houses of the other faiths share).
 */
export function blenderMonasteryBuilds(context: MonasteryContext, index: number) {
  return index >= 0 && index < context.plan.buildings.length;
}

/** A rectangle's frame from its ridge (or its first side): along, across, extents and centre. */
function frameOf(building: PrecinctBuilding) {
  const ring = building.polygon;
  const r = building.ridge ? unit(sub(building.ridge[1], building.ridge[0])) : unit(sub(ring[1], ring[0]));
  const v: Point = [-r[1], r[0]];
  const along = ring.map(p => p[0] * r[0] + p[1] * r[1]);
  const across = ring.map(p => p[0] * v[0] + p[1] * v[1]);
  const a0 = Math.min(...along),
    a1 = Math.max(...along),
    c0 = Math.min(...across),
    c1 = Math.max(...across);
  const point = (x: number, y: number): Point => [r[0] * x + v[0] * y, r[1] * x + v[1] * y];
  return { r, v, a0, a1, c0, c1, point };
}

/** Is the ground just outside a wall's point open (no other building, no cloister walk)? */
function openAt(context: MonasteryContext, self: number, p: Point) {
  const { plan } = context;
  if (plan.walk && inside(p, plan.walk.outer)) return false;
  return plan.buildings.every((b, i) => i === self || !inside(p, b.polygon));
}

/** The stretches of a wall from a to b (as distances from a) that stand inside none of `others`. */
function openStretches(a: Point, b: Point, others: readonly (readonly Point[])[]): [number, number][] {
  const length = len(sub(b, a));
  const cuts = [0, length];
  const d = sub(b, a);
  for (const ring of others)
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i],
        e = sub(ring[(i + 1) % ring.length], p);
      const den = d[0] * e[1] - d[1] * e[0];
      if (Math.abs(den) < 1e-12) continue;
      const w = sub(p, a);
      const t = (w[0] * e[1] - w[1] * e[0]) / den,
        q = (w[0] * d[1] - w[1] * d[0]) / den;
      if (t > 0 && t < 1 && q >= 0 && q <= 1) cuts.push(t * length);
    }
  cuts.sort((x, y) => x - y);
  const u = unit(d);
  const result: [number, number][] = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const t0 = cuts[k],
      t1 = cuts[k + 1];
    if (t1 - t0 < 1e-3) continue;
    const m: Point = [a[0] + (u[0] * (t0 + t1)) / 2, a[1] + (u[1] * (t0 + t1)) / 2];
    if (others.some(ring => inside(m, ring))) continue;
    const last = result.at(-1);
    if (last && Math.abs(last[1] - t0) < 1e-6) last[1] = t1;
    else result.push([t0, t1]);
  }
  return result;
}

/**
 * The walls of a building's ring from `y0` to `y1`, left out where another building stands against them (`hidden`
 * false draws them all, as a tower's over the crossing). `seed` keeps each wall's coursing its own.
 */
function ringWalls(
  m: Mason,
  context: MonasteryContext,
  index: number,
  y0: number,
  y1: number,
  skipEdge = -1,
  hidden = true
) {
  const { plan, scale: s } = context;
  const ring = plan.buildings[index].polygon;
  const c = centroid(ring);
  // Where two buildings overlap (two ranges at a corner), the earlier one keeps its walls through the overlap and the
  // later one's walls give way there: if both gave way the corner would stand open. Towers and domes rise over the
  // others and take no wall away.
  const others = hidden ? plan.buildings.filter((b, j) => j < index && !TOWERS.has(b.role)).map(b => b.polygon) : [];
  for (let i = 0; i < ring.length; i++) {
    if (i === skipEdge) continue;
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    const u = unit(sub(b, a));
    let n: Point = [u[1], -u[0]];
    const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if ((mid[0] - c[0]) * n[0] + (mid[1] - c[1]) * n[1] < 0) n = [-n[0], -n[1]];
    // Probed a little inside the wall, so a neighbour that only touches it does not hide it.
    const ia: Point = [a[0] - n[0] * 0.05, a[1] - n[1] * 0.05],
      ib: Point = [b[0] - n[0] * 0.05, b[1] - n[1] * 0.05];
    for (const [k, [t0, t1]] of openStretches(ia, ib, others).entries())
      m.wall(
        [a[0] + u[0] * t0, a[1] + u[1] * t0],
        [a[0] + u[0] * t1, a[1] + u[1] * t1],
        y0,
        y1,
        n,
        s,
        9973 * (index + 1) + 131 * i + k
      );
  }
}

/** Roles that stand over the others' walls rather than beside them. */
const TOWERS = new Set<PrecinctBuilding["role"]>(["crossing-tower", "bell-tower", "dome"]);

/**
 * A gable roof over a rectangle along its ridge, with its gable triangles; returns the ridge's height. An end that
 * runs into another building (two ranges overlapping at a corner) is hipped at the same pitch instead of gabled: its
 * hip lies in the other roof's slope, so the corner closes as a hipped corner and no gable stands up through the
 * other's eaves.
 */
function gableRoof(m: Mason, context: MonasteryContext, index: number, eave: number, colour: RGB) {
  const { plan, scale: s, elevation } = context;
  const building = plan.buildings[index];
  const f = frameOf(building);
  const half = (f.c1 - f.c0) / 2,
    mid = (f.c0 + f.c1) / 2,
    rise = half * PITCH,
    over = 0.35 * s,
    end = 0.15 * s;
  const y = elevation + eave;
  const v3 = (p: Point, h: number) => new THREE.Vector3(p[0], h, -p[1]);
  const drop = over * PITCH;
  const others = plan.buildings.filter((b, j) => j !== index && !TOWERS.has(b.role));
  const hipped = (x: number, inward: number) => {
    const probe = f.point(x + inward * 0.5 * s, mid);
    return others.some(b => inside(probe, b.polygon));
  };
  const hip0 = hipped(f.a0, 1),
    hip1 = hipped(f.a1, -1);
  // A hipped end's eaves run round it with the side's overhang, its ridge stops half the span short.
  const e0x = hip0 ? f.a0 - over : f.a0 - end,
    e1x = hip1 ? f.a1 + over : f.a1 + end;
  const ridge0 = v3(f.point(hip0 ? f.a0 + half : f.a0 - end, mid), y + rise),
    ridge1 = v3(f.point(hip1 ? f.a1 - half : f.a1 + end, mid), y + rise);
  for (const side of [f.c0 - over, f.c1 + over]) {
    const e0 = v3(f.point(e0x, side), y - drop),
      e1 = v3(f.point(e1x, side), y - drop);
    m.roof(e0, e1, ridge1, ridge0, colour, s, 7919 * (index + 1) + (side > mid ? 1 : 0));
  }
  for (const [hip, x, ridge] of [
    [hip0, e0x, ridge0],
    [hip1, e1x, ridge1]
  ] as const) {
    if (!hip) continue;
    const a = v3(f.point(x, f.c0 - over), y - drop),
      b = v3(f.point(x, f.c1 + over), y - drop);
    m.tri(a, b, ridge, [scaled(colour, 0.8), scaled(colour, 0.8), colour], new THREE.Vector3(0, 1, 0));
  }
  // The gables, in the wall's stone.
  for (const x of [hip0 ? NaN : f.a0, hip1 ? NaN : f.a1]) {
    if (Number.isNaN(x)) continue;
    const out = new THREE.Vector3(f.r[0], 0, -f.r[1]).multiplyScalar(x === f.a0 ? -1 : 1);
    const p0 = v3(f.point(x, f.c0), y),
      p1 = v3(f.point(x, f.c1), y),
      apex = v3(f.point(x, mid), y + rise);
    const c = scaled(m.stone, 0.92);
    m.tri(p0, p1, apex, [c, c, c], out);
  }
  return eave + rise;
}

/** A church: coursed walls, lancets between buttresses on the open sides, the west doorway and window, slate roof. */
function church(m: Mason, context: MonasteryContext, index: number) {
  const { plan, scale: s, elevation } = context;
  const building = plan.buildings[index];
  const f = frameOf(building);
  const height = 7.2 * s;
  ringWalls(m, context, index, elevation, elevation + height);
  gableRoof(m, context, index, height, m.sacredRoof);
  // The east end is the one the apse stands at; the west front faces away from it.
  const apse = plan.buildings.find(b => b.role === "apse");
  const toApse = apse ? centroid(apse.polygon) : f.point(f.a1 + 1, (f.c0 + f.c1) / 2);
  const eastAtA1 = toApse[0] * f.r[0] + toApse[1] * f.r[1] > (f.a0 + f.a1) / 2;
  const west = eastAtA1 ? f.a0 : f.a1,
    east = eastAtA1 ? f.a1 : f.a0,
    westward = eastAtA1 ? -1 : 1;
  const mid = (f.c0 + f.c1) / 2;
  const n: Point = [f.r[0] * westward, f.r[1] * westward];
  const u: Point = [-n[1], n[0]];
  const westMid = f.point(west, mid);
  if (m.crossPlan) {
    orthodoxChurch(m, context, index);
    return;
  }
  if (openAt(context, index, [westMid[0] + n[0] * s, westMid[1] + n[1] * s])) {
    m.place("portal", westMid, elevation, u, n, s);
    m.place("west-window", westMid, elevation + 5.6 * s, u, n, s * 0.85);
  }
  if (!apse) {
    const eastMid = f.point(east, mid);
    const ne: Point = [-n[0], -n[1]];
    if (openAt(context, index, [eastMid[0] + ne[0] * s, eastMid[1] + ne[1] * s]))
      m.place("west-window", eastMid, elevation + 2.6 * s, [-u[0], -u[1]], ne, s * 0.85);
  }
  // Bays of 4 units along the sides: a lancet in each, a buttress between, none where a range or the walk stands.
  const bays = Math.max(1, Math.floor((f.a1 - f.a0 - 1.5 * s) / (4 * s)));
  const bay = (f.a1 - f.a0) / bays;
  for (const [side, sign] of [
    [f.c0, -1],
    [f.c1, 1]
  ] as const) {
    const sn: Point = [f.v[0] * sign, f.v[1] * sign];
    const su: Point = [f.r[0] * sign, f.r[1] * sign];
    for (let k = 0; k <= bays; k++) {
      const x = f.a0 + bay * k;
      const p = f.point(x, side);
      if (k > 0 && k < bays && openAt(context, index, [p[0] + sn[0] * s, p[1] + sn[1] * s]))
        m.place("buttress", p, elevation, su, sn, s);
      if (k === bays) continue;
      const c = f.point(x + bay / 2, side);
      if (openAt(context, index, [c[0] + sn[0] * s, c[1] + sn[1] * s]))
        m.place("lancet", c, elevation + 3.4 * s, su, sn, s);
    }
  }
}

/**
 * An arm of an Orthodox cross-in-square church: round-headed windows in bays along its open sides and in its open
 * ends, no buttresses; the first arm's west end takes the round portal (the Church of the Intercession on the Nerl).
 */
function orthodoxChurch(m: Mason, context: MonasteryContext, index: number) {
  const { plan, scale: s, elevation } = context;
  const f = frameOf(plan.buildings[index]);
  const mid = (f.c0 + f.c1) / 2;
  const first = plan.buildings.findIndex(b => b.role === "church") === index;
  for (const [x, sign] of [
    [f.a0, -1],
    [f.a1, 1]
  ] as const) {
    const n: Point = [f.r[0] * sign, f.r[1] * sign];
    const u: Point = [-n[1], n[0]];
    const at = f.point(x, mid);
    if (!openAt(context, index, [at[0] + n[0] * s, at[1] + n[1] * s])) continue;
    if (first && sign < 0) {
      m.place(m.style.portal, at, elevation, u, n, s);
      m.place(m.style.window, at, elevation + 4.4 * s, u, n, s);
    } else m.place(m.style.window, at, elevation + m.style.sill * s, u, n, s);
  }
  const bays = Math.max(1, Math.floor((f.a1 - f.a0) / (3.4 * s)));
  const bay = (f.a1 - f.a0) / bays;
  for (const [side, sign] of [
    [f.c0, -1],
    [f.c1, 1]
  ] as const) {
    const sn: Point = [f.v[0] * sign, f.v[1] * sign];
    const su: Point = [f.r[0] * sign, f.r[1] * sign];
    for (let k = 0; k < bays; k++) {
      const c = f.point(f.a0 + bay * (k + 0.5), side);
      // Not where the crossing arm stands against the side.
      if (openAt(context, index, [c[0] + sn[0] * s, c[1] + sn[1] * s]))
        m.place(m.style.window, c, elevation + m.style.sill * s, su, sn, s);
    }
  }
}

/**
 * The dome over the crossing: the drum of twelve faces from inside the roofs up to the plan's crown (the church's
 * ridge and two units more), its windows in every other face, and the onion dome with its cross on top.
 */
function orthodoxDome(m: Mason, context: MonasteryContext, index: number) {
  const { plan, scale: s, elevation, churchHeight, churchTop } = context;
  const ring = plan.buildings[index].polygon;
  const c = centroid(ring);
  const radius = Math.max(...ring.map(p => len(sub(p, c))));
  const drum = radius * 0.75;
  const bottom = elevation + churchHeight + 0.2 * s,
    crown = elevation + churchTop + 2 * s;
  const u: Point = [Math.cos(context.azimuth), Math.sin(context.azimuth)],
    n: Point = [-u[1], u[0]];
  m.placeScaled("drum", c, bottom, u, n, [drum, (crown - bottom) / 2, drum]);
  // The crown of the house's faith: the onion and its cross, or a low dome, a khanqah's pointed dome, a stupa, tiered
  // roofs (plan D4, as the plan's own builders draw them).
  const crownScale = { onion: 0.75, "saucer-dome": 1.08, "islamic-dome": 1.02, stupa: 1.0, "tiered-roof": 1.1 }[
    m.style.crown
  ];
  const size = drum * crownScale;
  m.placeScaled(m.style.crown, c, crown + 0.1 * s, u, n, [size, size, size]);
}

/** The apse: walls round its half-polygon (not along the chord it shares with the church), lancets, a half-cone roof. */
function apse(m: Mason, context: MonasteryContext, index: number) {
  const { plan, scale: s, elevation } = context;
  const ring = plan.buildings[index].polygon;
  const church = plan.buildings.find(b => b.role === "church");
  // The chord: the edge whose middle lies on (or in) the church.
  let chord = 0,
    best = Infinity;
  const cc = church ? centroid(church.polygon) : centroid(ring);
  for (let i = 0; i < ring.length; i++) {
    const mid: Point = [
      (ring[i][0] + ring[(i + 1) % ring.length][0]) / 2,
      (ring[i][1] + ring[(i + 1) % ring.length][1]) / 2
    ];
    const d = len(sub(mid, cc));
    if (d < best) {
      best = d;
      chord = i;
    }
  }
  const height = 7.2 * s;
  ringWalls(m, context, index, elevation, elevation + height, chord);
  const a = ring[chord],
    b = ring[(chord + 1) % ring.length];
  const apex2: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const radius = Math.max(...ring.map(p => len(sub(p, apex2))));
  const top = elevation + height + Math.min(radius * PITCH, 4.5 * s);
  const apex = new THREE.Vector3(apex2[0], top, -apex2[1]);
  const over = 0.3 * s;
  const y = elevation + height - over * PITCH;
  const c = centroid(ring);
  const outward = (p: Point): Point => unit(sub(p, apex2).some(Number.isNaN) ? sub(p, c) : sub(p, apex2));
  for (let i = 0; i < ring.length; i++) {
    if (i === chord) continue;
    const p = ring[i],
      q = ring[(i + 1) % ring.length];
    const op = outward(p),
      oq = outward(q);
    const e0 = new THREE.Vector3(p[0] + op[0] * over, y, -(p[1] + op[1] * over)),
      e1 = new THREE.Vector3(q[0] + oq[0] * over, y, -(q[1] + oq[1] * over));
    const rows = m.high ? 4 : 1;
    for (let k = 0; k < rows; k++) {
      const t0 = k / rows,
        t1 = (k + 1) / rows;
      const tone = scaled(m.sacredRoof, 0.9 + 0.06 * (k % 2));
      m.quad(
        e0.clone().lerp(apex, t0),
        e1.clone().lerp(apex, t0),
        e1.clone().lerp(apex, t1),
        e0.clone().lerp(apex, t1),
        scaled(tone, 0.85),
        tone,
        new THREE.Vector3(0, 1, 0)
      );
    }
    // A lancet in each face of the apse that is long enough for one.
    const u = unit(sub(q, p));
    let n: Point = [u[1], -u[0]];
    const mid: Point = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    if ((mid[0] - c[0]) * n[0] + (mid[1] - c[1]) * n[1] < 0) n = [-n[0], -n[1]];
    if (len(sub(q, p)) > 1.6 * s && openAt(context, index, [mid[0] + n[0] * s, mid[1] + n[1] * s]))
      m.place("lancet", mid, elevation + 3.4 * s, [-n[1], n[0]], n, s);
  }
}

/** A stone tower: coursed walls, the belfry openings on every face and a low pyramid roof. */
function tower(m: Mason, context: MonasteryContext, index: number, height: number) {
  const { plan, scale: s, elevation } = context;
  const ring = plan.buildings[index].polygon;
  // Over the crossing the tower rises from the church's walls; a bell tower stands from the ground.
  const foot = plan.buildings[index].role === "crossing-tower" ? 7.2 * s : 0;
  ringWalls(m, context, index, elevation + foot, elevation + height, -1, false);
  const c = centroid(ring);
  const top = elevation + height;
  const over = 0.25 * s;
  const apex = new THREE.Vector3(c[0], top + Math.max(...ring.map(p => len(sub(p, c)))) * 0.75, -c[1]);
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i],
      q = ring[(i + 1) % ring.length];
    const op = unit(sub(p, c)),
      oq = unit(sub(q, c));
    const e0 = new THREE.Vector3(p[0] + op[0] * over, top - 0.15 * s, -(p[1] + op[1] * over)),
      e1 = new THREE.Vector3(q[0] + oq[0] * over, top - 0.15 * s, -(q[1] + oq[1] * over));
    m.tri(
      e0,
      e1,
      apex,
      [scaled(m.sacredRoof, 0.85), scaled(m.sacredRoof, 0.85), m.sacredRoof],
      new THREE.Vector3(0, 1, 0)
    );
    const u = unit(sub(q, p));
    let n: Point = [u[1], -u[0]];
    const mid: Point = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    if ((mid[0] - c[0]) * n[0] + (mid[1] - c[1]) * n[1] < 0) n = [-n[0], -n[1]];
    // An Orthodox belfry's openings are round-headed (the zvonnitsa's arches); a plain tower has its faith's windows.
    if (m.style.tower === "latin") m.place("belfry", mid, top - 3.6 * s, [-n[1], n[0]], n, s);
    else m.place(m.style.window, mid, top - 3.2 * s, [-n[1], n[0]], n, s);
  }
  // An Orthodox bell tower ends in a small onion over its tent roof.
  if (m.style.tower === "orthodox") {
    const r = Math.max(...ring.map(p => len(sub(p, c)))) * 0.22;
    m.placeScaled("onion", c, apex.y - 0.1 * s, [1, 0], [0, 1], [r, r, r]);
  }
}

/**
 * A minaret or a pagoda in place of a bell tower, on the tower's square: the minaret at the plan's unit (16 units to
 * its cap, as the plan's own), the pagoda as wide as the square and four storeys high.
 */
function standingTower(m: Mason, context: MonasteryContext, index: number) {
  const { plan, scale: s, elevation } = context;
  const ring = plan.buildings[index].polygon;
  const c = centroid(ring);
  const width = len(sub(ring[1], ring[0]));
  const u = unit(sub(ring[1], ring[0])),
    n: Point = [-u[1], u[0]];
  if (m.style.tower === "minaret") m.placeScaled("minaret", c, elevation, u, n, [width / 4, s, width / 4]);
  else m.placeScaled("pagoda", c, elevation, u, n, [width / 4, s * 0.9, width / 4]);
}

/** A friary's bellcote astride the nave's ridge, its face to the west. */
function bellcote(m: Mason, context: MonasteryContext, index: number) {
  const { plan, scale: s, elevation } = context;
  const ring = plan.buildings[index].polygon;
  const nave = plan.buildings.find(b => b.role === "church");
  const f = nave ? frameOf(nave) : frameOf(plan.buildings[index]);
  const ridge = elevation + 7.2 * s + ((f.c1 - f.c0) / 2) * PITCH;
  m.place("bellcote", centroid(ring), ridge, f.v, f.r, s);
}

/** A claustral range: coursed walls, two rows of small lancets and a door on its open sides, a tile roof. */
function range(m: Mason, context: MonasteryContext, index: number) {
  const { plan, scale: s, elevation } = context;
  const f = frameOf(plan.buildings[index]);
  const height = 5.4 * s;
  ringWalls(m, context, index, elevation, elevation + height);
  gableRoof(m, context, index, height, m.style.rangeRoof);
  const bays = Math.max(1, Math.floor((f.a1 - f.a0) / (3.5 * s)));
  const bay = (f.a1 - f.a0) / bays;
  for (const [side, sign] of [
    [f.c0, -1],
    [f.c1, 1]
  ] as const) {
    const sn: Point = [f.v[0] * sign, f.v[1] * sign];
    const su: Point = [f.r[0] * sign, f.r[1] * sign];
    let door = false;
    for (let k = 0; k < bays; k++) {
      const c = f.point(f.a0 + bay * (k + 0.5), side);
      if (!openAt(context, index, [c[0] + sn[0] * s, c[1] + sn[1] * s])) continue;
      // The middle bay of an open side takes the door, the others a window below.
      if (!door && k === Math.floor(bays / 2)) {
        m.place("range-door", c, elevation, su, sn, s);
        door = true;
      } else m.place(m.style.rangeWindow, c, elevation + 1.25 * s, su, sn, s * m.style.rangeScale);
      m.place(m.style.rangeWindow, c, elevation + 3.35 * s, su, sn, s * m.style.rangeScale);
    }
  }
}

/**
 * The gatehouse: its body on two piers over a passage through the walls of its first and third sides, under the
 * gate arch at both ends; the passage is lined and vaulted.
 */
function gatehouse(m: Mason, context: MonasteryContext, index: number) {
  const { plan, scale: s, elevation } = context;
  const ring = plan.buildings[index].polygon;
  const height = 5.4 * s;
  const c = centroid(ring);
  const width = len(sub(ring[1], ring[0]));
  const span = Math.min(3.0 * s, width * 0.65),
    k = span / (3.0 * s);
  // The arch part's opening: 3.0 wide springing at 2.0, its crown about 2.1 higher (k scales it to the span).
  const spring = 2.0 * s * k,
    crown = (2.0 + 2.12) * s * k;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    const u = unit(sub(b, a));
    let n: Point = [u[1], -u[0]];
    const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if ((mid[0] - c[0]) * n[0] + (mid[1] - c[1]) * n[1] < 0) n = [-n[0], -n[1]];
    const length = len(sub(b, a));
    const passage = i === 0 || i === 2;
    const holes = passage ? [[length / 2 - span / 2, length / 2 + span / 2, 0, crown]] : [];
    m.wall(a, b, elevation, elevation + height, n, s, 4241 * (i + 1), holes);
    if (!passage) continue;
    // The wall over the arch, between the opening's square head and its pointed intrados.
    const out = new THREE.Vector3(n[0], 0, -n[1]);
    const at = (t: number, y: number) => new THREE.Vector3(a[0] + u[0] * t, elevation + y, -(a[1] + u[1] * t));
    const arc: [number, number][] = [];
    const r = 0.75 * span,
      steps = 8;
    const end = Math.acos((r - span / 2) / r);
    for (let j = 0; j <= steps; j++) {
      const t = (end * j) / steps;
      arc.push([r - r * Math.cos(t), spring + r * Math.sin(t)]);
    }
    const s0 = length / 2 - span / 2;
    for (const mirror of [false, true]) {
      const corner = at(mirror ? s0 + span : s0, crown);
      for (let j = 0; j < steps; j++) {
        const [x0, y0] = arc[j],
          [x1, y1] = arc[j + 1];
        const p0 = at(mirror ? s0 + span - x0 : s0 + x0, y0),
          p1 = at(mirror ? s0 + span - x1 : s0 + x1, y1);
        m.tri(corner, p0, p1, [m.stone, m.stone, m.stone], out);
      }
    }
    m.place("gate-arch", mid, elevation, [-n[1], n[0]], n, s * k);
  }
  // The passage's sides and its pointed vault, from the first side to the third.
  const a0 = ring[0],
    a1 = ring[1],
    d0 = ring[3],
    d1 = ring[2];
  const u = unit(sub(a1, a0));
  const across = (p: Point, q: Point, t: number): Point => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const front = (x: number): Point => across(a0, a1, (width / 2 + x) / width);
  const back = (x: number): Point => across(d0, d1, (width / 2 + x) / width);
  const lining = scaled(m.stone, 0.7);
  for (const side of [-1, 1]) {
    const x = (side * span) / 2;
    const p = front(x),
      q = back(x);
    const inward = new THREE.Vector3(-side * u[0], 0, side * u[1]);
    m.quad(
      new THREE.Vector3(p[0], elevation, -p[1]),
      new THREE.Vector3(q[0], elevation, -q[1]),
      new THREE.Vector3(q[0], elevation + spring, -q[1]),
      new THREE.Vector3(p[0], elevation + spring, -p[1]),
      scaled(lining, 0.8),
      lining,
      inward
    );
  }
  const r = 0.75 * span,
    end = Math.acos((r - span / 2) / r),
    steps = 8;
  const vault: [number, number][] = [];
  for (let j = 0; j <= steps; j++) {
    const t = (end * j) / steps;
    vault.push([-span / 2 + r - r * Math.cos(t), spring + r * Math.sin(t)]);
  }
  const full = [
    ...vault,
    ...vault
      .slice(0, -1)
      .reverse()
      .map(([x, y]) => [-x, y] as [number, number])
  ];
  for (let j = 0; j + 1 < full.length; j++) {
    const [x0, y0] = full[j],
      [x1, y1] = full[j + 1];
    const p0 = front(x0),
      p1 = front(x1),
      q0 = back(x0),
      q1 = back(x1);
    m.quad(
      new THREE.Vector3(p0[0], elevation + y0, -p0[1]),
      new THREE.Vector3(p1[0], elevation + y1, -p1[1]),
      new THREE.Vector3(q1[0], elevation + y1, -q1[1]),
      new THREE.Vector3(q0[0], elevation + y0, -q0[1]),
      lining,
      lining,
      new THREE.Vector3(0, -1, 0)
    );
  }
  gableRoof(m, context, index, height, m.style.rangeRoof);
}

/** A building of a Latin religious house on Blender parts (see blenderMonasteryBuilds). */
export function createBlenderMonasteryBuilding(context: MonasteryContext, index: number, high: boolean) {
  const { plan, scale: s } = context;
  const building = plan.buildings[index];
  const m = masonFor(high, context);
  // A minaret or a pagoda stands in its own form in place of a bell tower.
  if (building.role === "bell-tower" && (m.style.tower === "minaret" || m.style.tower === "pagoda")) {
    standingTower(m, context, index);
    return m.finish(`monastery-${building.role}`);
  }
  if (building.role === "church") church(m, context, index);
  else if (building.role === "dome") orthodoxDome(m, context, index);
  else if (building.role === "apse") apse(m, context, index);
  else if (building.role === "crossing-tower" && plan.kind !== "abbey") bellcote(m, context, index);
  else if (building.role === "crossing-tower") tower(m, context, index, 14 * s);
  else if (building.role === "bell-tower") tower(m, context, index, 10 * s);
  else if (building.role === "gatehouse") gatehouse(m, context, index);
  else range(m, context, index);
  return m.finish(`monastery-${building.role}`);
}

/**
 * The cloister: the walk's floor, the arcade on its low wall round the garth (bays of about 1.6 units, a solid pier at
 * each corner) and the lean-to roof from the ranges (3.3 units) down to the arcade (2.8), the garth left open.
 */
export function createBlenderMonasteryCloister(context: MonasteryContext, high: boolean) {
  const { plan, scale: s, elevation } = context;
  const m = masonFor(high, context);
  if (plan.walk) {
    const { outer, garth } = plan.walk;
    const gc = centroid(garth);
    const up = new THREE.Vector3(0, 1, 0);
    const v3 = (p: Point, y: number) => new THREE.Vector3(p[0], y, -p[1]);
    for (let i = 0; i < garth.length; i++) {
      const j = (i + 1) % garth.length;
      // The walk's floor.
      const floor = elevation + 0.16 * s;
      m.quad(v3(outer[i], floor), v3(outer[j], floor), v3(garth[j], floor), v3(garth[i], floor), FLOOR, FLOOR, up);
      // The arcade, standing on the walk's side of the garth's edge.
      const a = garth[i],
        b = garth[j];
      const u = unit(sub(b, a));
      let n: Point = [u[1], -u[0]];
      const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if ((gc[0] - mid[0]) * n[0] + (gc[1] - mid[1]) * n[1] < 0) n = [-n[0], -n[1]];
      const back = 0.3 * s;
      const length = len(sub(b, a));
      const count = Math.max(1, Math.round(length / (1.6 * s)));
      const sx = length / (count * 1.6 * s);
      for (let k = 0; k < count; k++) {
        const t = (length * k) / count;
        const at: Point = [a[0] + u[0] * t - n[0] * back, a[1] + u[1] * t - n[1] * back];
        m.place("arcade-bay", at, floor - 0.12 * s, u, n, s, sx);
      }
      m.place("arcade-pier", [a[0] - n[0] * back, a[1] - n[1] * back], floor - 0.12 * s, u, n, s);
      // The lean-to roof, its foot a little past the arcade over the garth.
      const over = 0.3 * s;
      const lowA: Point = [a[0] + n[0] * over, a[1] + n[1] * over],
        lowB: Point = [b[0] + n[0] * over, b[1] + n[1] * over];
      const drop = ((over + back) / Math.max(0.1, len(sub(outer[i], a)))) * 0.5 * s;
      m.roof(
        v3(lowA, elevation + 2.8 * s - drop),
        v3(lowB, elevation + 2.8 * s - drop),
        v3(outer[j], elevation + 3.3 * s),
        v3(outer[i], elevation + 3.3 * s),
        TILE,
        s,
        613 * (i + 1)
      );
    }
  }
  return m.finish("monastery-cloister");
}

/** The precinct wall: coursed both faces, 0.5 units thick and 1.8 high, under its saddleback coping; open at the gate. */
export function createBlenderMonasteryWall(context: MonasteryContext, high: boolean) {
  const { plan, scale: s, elevation } = context;
  const m = masonFor(high, context);
  const thick = 0.25 * s,
    height = 1.8 * s;
  for (let i = 1; i < plan.wall.length; i++) {
    const a = plan.wall[i - 1],
      b = plan.wall[i];
    const length = len(sub(b, a));
    if (length < 1e-6) continue;
    const u = unit(sub(b, a));
    const n: Point = [u[1], -u[0]];
    const off = (p: Point, k: number): Point => [p[0] + n[0] * k, p[1] + n[1] * k];
    m.wall(off(a, thick), off(b, thick), elevation, elevation + height, n, s, 3301 * i);
    m.wall(off(b, -thick), off(a, -thick), elevation, elevation + height, [-n[0], -n[1]], s, 3301 * i + 7);
    m.place("coping", [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], elevation + height, u, n, s, length / s);
  }
  return m.finish("monastery-precinct-wall");
}
