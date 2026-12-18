// A natural rock mass (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §6): a level summit inside its brow,
// falling to the ground by the face of each edge. It is composed with the other parts by `max`, so its summit stays
// level and its cliffs stay sharp whatever the lattices under it do.

import type { Point } from "@/city-editor/types/primitives";
import type { VectorReliefRockMassPart, VectorRockFace } from "@/city-editor/types/vector/relief";

/** Perimeter length (m) over which the faces of two runs of the brow blend into each other. */
const FACE_BLEND_METERS = 10;
/** Wavelength (m) of the brow's recession along the perimeter. */
const BROW_WAVELENGTH_METERS = 14;
/** Wavelength (m) of the faces' roughness, along the perimeter and outward. */
const FACE_WAVELENGTH_METERS = 9;
/** Slope of the ledge below each rock band of a banded cliff (`bandMeters`). */
const LEDGE_DEGREES = 20;
/** Width of a banded cliff's ledge where its face does not say. */
const LEDGE_RUN_METERS = 8;
/** Wavelength (m) along the perimeter over which a banded cliff's pitches and ledges change their size. */
const BAND_WAVELENGTH_METERS = 45;
/** A cut through rock over an access way has sides at 1:1. */
const CUT_SIDE_GRADE = 1;
const DEG = Math.PI / 180;

interface Ring {
  points: Point[];
  level: number;
  /** Whether the part's rounded crown falls past this ring's brow (the summit's only). */
  crowned: boolean;
  /** Cumulative perimeter length at each vertex; `cum[n]` is the whole perimeter. */
  cum: number[];
  /** Face index of each edge. */
  faceOf: number[];
  /** Perimeter positions where the face changes: from `before` to `after`. */
  changes: { at: number; before: number; after: number }[];
  box: [number, number, number, number];
}

interface Access {
  line: Point[];
  /** Level at the line's first point. */
  start: number;
  cum: number[];
  half: number;
  grade: number;
  /** Fall of the fill beside the way per metre out. */
  side: number;
  box: [number, number, number, number];
}

interface Compiled {
  summit: number;
  /** The farthest the faces reach: `reachPerMeter * drop + reachFixed`. */
  reachPerMeter: number;
  reachFixed: number;
  rings: Ring[];
  faces: VectorRockFace[];
  access: Access[];
  crown?: { drop: number; run: number; cliffRun: number };
  brow: number;
  face: number;
  seed: number;
}

const COMPILED = new WeakMap<VectorReliefRockMassPart, Compiled>();

function box(points: readonly Point[]): [number, number, number, number] {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return [minX, minY, maxX, maxY];
}

function boxDistance(b: [number, number, number, number], p: Point): number {
  const dx = Math.max(b[0] - p[0], 0, p[0] - b[2]),
    dy = Math.max(b[1] - p[1], 0, p[1] - b[3]);
  return Math.hypot(dx, dy);
}

function cumulative(points: readonly Point[], closed: boolean): number[] {
  const cum = [0];
  const n = closed ? points.length : points.length - 1;
  for (let i = 0; i < n; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return cum;
}

function ring(points: Point[], level: number, faceOf: number[], crowned = false): Ring {
  const n = points.length;
  const cum = cumulative(points, true);
  const changes: Ring["changes"] = [];
  for (let i = 0; i < n; i++) {
    const before = faceOf[(i - 1 + n) % n];
    if (before !== faceOf[i]) changes.push({ at: cum[i], before, after: faceOf[i] });
  }
  return { points, level, crowned, cum, faceOf, changes, box: box(points) };
}

function compile(part: VectorReliefRockMassPart): Compiled {
  let c = COMPILED.get(part);
  if (c) return c;
  const terraces = part.terraces ?? [],
    faces: VectorRockFace[] = [
      part.defaultFace,
      ...part.faces.map(f => f.face),
      ...terraces.map(t => t.face ?? part.defaultFace)
    ];
  const n = part.brow.length;
  const faceOf = new Array<number>(n).fill(0);
  part.faces.forEach((run, k) => {
    const count = run.from <= run.to ? run.to - run.from + 1 : n - run.from + run.to + 1;
    for (let j = 0; j < count; j++) faceOf[(run.from + j) % n] = k + 1;
  });
  let reachPerMeter = 0,
    reachFixed = 0;
  for (const f of faces) {
    if (f.kind === "cliff") {
      reachPerMeter = Math.max(reachPerMeter, 1 / Math.tan(Math.min(89, Math.max(30, f.batterDegrees)) * DEG));
      reachFixed = Math.max(reachFixed, Math.max(1, f.talusRunMeters) + bandedLedgeReach(f));
    } else if (f.kind === "steep")
      reachPerMeter = Math.max(reachPerMeter, 1 / Math.tan(Math.min(89, Math.max(5, f.slopeDegrees)) * DEG));
    else reachFixed = Math.max(reachFixed, Math.max(1, f.runMeters));
  }
  const crown =
    part.crown && part.crown.dropMeters > 0 && part.crown.runMeters > 0
      ? {
          drop: part.crown.dropMeters,
          run: part.crown.runMeters,
          cliffRun: Math.min(part.crown.runMeters, part.crown.cliffRunMeters ?? part.crown.runMeters)
        }
      : undefined;
  c = {
    summit: part.summitMeters,
    reachPerMeter,
    reachFixed: reachFixed + (crown?.run ?? 0),
    rings: [
      ring(part.brow, part.summitMeters, faceOf, crown !== undefined),
      ...terraces.map((t, k) =>
        ring(t.brow, t.levelMeters, new Array<number>(t.brow.length).fill(t.face ? part.faces.length + 1 + k : 0))
      )
    ],
    faces,
    access: (part.access ?? []).map(a => ({
      line: a.line,
      start: Math.min(part.summitMeters, a.startMeters ?? part.summitMeters),
      cum: cumulative(a.line, false),
      half: a.widthMeters / 2,
      grade: a.gradePercent / 100,
      side: Math.tan(Math.min(80, Math.max(10, a.sideDegrees ?? 45)) * DEG),
      box: box(a.line)
    })),
    crown,
    brow: Math.max(0, part.roughness?.browMeters ?? 0),
    face: Math.max(0, part.roughness?.faceMeters ?? 0),
    seed: part.roughness?.seed ?? 0
  };
  COMPILED.set(part, c);
  return c;
}

function hash(i: number, j: number, seed: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (((h ^ (h >>> 16)) >>> 0) / 4294967295) * 2 - 1;
}

const fade = (t: number) => t * t * (3 - 2 * t);

/** Value noise in [-1, 1] along a closed perimeter of `cells` cells. */
function cyclicNoise(t: number, cells: number, seed: number): number {
  const i = Math.floor(t),
    f = fade(t - i),
    a = hash(((i % cells) + cells) % cells, 0, seed),
    b = hash((((i + 1) % cells) + cells) % cells, 0, seed);
  return a + (b - a) * f;
}

/** Value noise in [-1, 1] over (perimeter cell, outward cell), cyclic in the first. */
function cyclicNoise2(t: number, u: number, cells: number, seed: number): number {
  const i = Math.floor(t),
    j = Math.floor(u),
    fi = fade(t - i),
    fj = fade(u - j),
    i0 = ((i % cells) + cells) % cells,
    i1 = (i0 + 1) % cells,
    a = hash(i0, j, seed),
    b = hash(i1, j, seed),
    c = hash(i0, j + 1, seed),
    d = hash(i1, j + 1, seed);
  return a + (b - a) * fi + (c - a + (a - b - c + d) * fi) * fj;
}

/** How far below the brow the face has fallen `e` metres out, on a total drop `drop` to the ground. */
function faceDrop(face: VectorRockFace, e: number, drop: number, vary?: { band: number; ledge: number }): number {
  if (face.kind === "cliff") {
    const tan = Math.tan(Math.min(89, Math.max(30, face.batterDegrees)) * DEG),
      share = Math.min(0.9, Math.max(0, face.talusDropShare)),
      cliffDrop = drop * (1 - share),
      band = face.bandMeters !== undefined && face.bandMeters >= 2 ? face.bandMeters * (vary?.band ?? 1) : undefined;
    let cliffRun = cliffDrop / tan;
    if (band !== undefined && cliffDrop > band) {
      // Rock bands `band` high, each followed by a ledge: the pitch and the ledge repeat down to the cliff's foot.
      const ledgeRun = Math.max(0.5, (face.ledgeRunMeters ?? LEDGE_RUN_METERS) * (vary?.ledge ?? 1)),
        ledgeTan = Math.tan(LEDGE_DEGREES * DEG),
        pitchRun = band / tan,
        periodRun = pitchRun + ledgeRun,
        periodDrop = band + ledgeRun * ledgeTan,
        inPeriod = (r: number) => (r <= pitchRun ? r * tan : band + (r - pitchRun) * ledgeTan),
        full = Math.floor(cliffDrop / periodDrop),
        rest = cliffDrop - full * periodDrop;
      cliffRun = full * periodRun + (rest <= band ? rest / tan : pitchRun + (rest - band) / ledgeTan);
      if (e <= cliffRun) {
        const k = Math.floor(e / periodRun);
        return Math.min(cliffDrop, k * periodDrop + inPeriod(e - k * periodRun));
      }
    } else if (e <= cliffRun) return e * tan;
    const t = (e - cliffRun) / Math.max(1, face.talusRunMeters);
    return t >= 1 ? drop : cliffDrop + drop * share * (1 - (1 - t) * (1 - t));
  }
  if (face.kind === "steep") return Math.min(drop, e * Math.tan(Math.min(89, Math.max(5, face.slopeDegrees)) * DEG));
  return drop * fade(Math.min(1, e / Math.max(1, face.runMeters)));
}

/** The most a banded cliff's ledges add to its reach: enough ledges for a 400 m fall. */
function bandedLedgeReach(face: Extract<VectorRockFace, { kind: "cliff" }>): number {
  if (face.bandMeters === undefined || face.bandMeters < 2) return 0;
  return Math.ceil(400 / (face.bandMeters * 0.6)) * 1.5 * Math.max(1, face.ledgeRunMeters ?? LEDGE_RUN_METERS);
}

/** Signed distance to a closed ring (negative inside) and the perimeter position of its nearest point. */
function nearestOnRing(r: Ring, p: Point): { signed: number; at: number; edge: number } {
  const pts = r.points,
    n = pts.length,
    px = p[0],
    py = p[1];
  let best = Infinity,
    bestT = 0,
    edge = 0,
    inside = false;
  for (let i = 0; i < n; i++) {
    const a = pts[i],
      b = pts[i + 1 === n ? 0 : i + 1],
      ax = a[0],
      ay = a[1],
      dx = b[0] - ax,
      dy = b[1] - ay;
    if (ay > py !== b[1] > py && px < (dx * (py - ay)) / dy + ax) inside = !inside;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const ex = px - ax - dx * t,
      ey = py - ay - dy * t,
      d2 = ex * ex + ey * ey;
    if (d2 < best) {
      best = d2;
      edge = i;
      bestT = t;
    }
  }
  const d = Math.sqrt(best);
  return { signed: inside ? -d : d, at: r.cum[edge] + bestT * (r.cum[edge + 1] - r.cum[edge]), edge };
}

function ringHeight(c: Compiled, r: Ring, ground: number, p: Point): number {
  const drop = r.level - ground;
  if (drop <= 0) return -Infinity;
  if (boxDistance(r.box, p) > c.reachPerMeter * drop + c.reachFixed + c.face) return -Infinity;
  const { signed, at, edge } = nearestOnRing(r, p),
    perimeter = r.cum[r.cum.length - 1],
    browCells = Math.max(3, Math.round(perimeter / BROW_WAVELENGTH_METERS)),
    recede = c.brow ? (c.brow * (cyclicNoise((at / perimeter) * browCells, browCells, c.seed) + 1)) / 2 : 0,
    e = signed + recede;
  if (e <= 0) return r.level;
  // Banded cliffs' pitches and ledges grow and shrink along the perimeter: ledges tilt and pinch out, not rings.
  const bandCells = Math.max(3, Math.round(perimeter / BAND_WAVELENGTH_METERS)),
    vary = {
      band: 0.6 + 0.8 * ((cyclicNoise((at / perimeter) * bandCells, bandCells, c.seed + 31) + 1) / 2),
      ledge: 0.25 + 1.25 * ((cyclicNoise((at / perimeter) * bandCells, bandCells, c.seed + 37) + 1) / 2)
    };
  const roughen = (fallen: number, faceTotal: number) => {
    if (!c.face || fallen >= faceTotal) return fallen;
    const share = fallen / faceTotal,
      cells = Math.max(3, Math.round(perimeter / FACE_WAVELENGTH_METERS)),
      wobble = cyclicNoise2((at / perimeter) * cells, e / FACE_WAVELENGTH_METERS, cells, c.seed + 17);
    // Zero at the brow and at the foot, so the summit stays level and the face meets the ground.
    return fallen + c.face * wobble * 4 * share * (1 - share);
  };
  /** The faces either side of a change of face within FACE_BLEND_METERS, and the share of the second. */
  let blend: { before: number; after: number; w: number } | undefined;
  for (const change of r.changes) {
    let off = at - change.at;
    if (off > perimeter / 2) off -= perimeter;
    if (off < -perimeter / 2) off += perimeter;
    if (Math.abs(off) >= FACE_BLEND_METERS) continue;
    blend = {
      before: change.before,
      after: change.after,
      w: fade((off + FACE_BLEND_METERS) / (2 * FACE_BLEND_METERS))
    };
    break;
  }
  const crown = r.crowned ? c.crown : undefined;
  if (!crown || crown.cliffRun === crown.run) {
    // One crown all round (stepped §9.1): the ground eases off the brow, steepening, before the faces fall from its
    // foot, and the faces either side of a change blend below it.
    let crownDrop = 0,
      out = e;
    if (crown) {
      const cd = Math.min(crown.drop, drop * 0.5);
      if (e <= crown.run) return r.level - cd * (e / crown.run) ** 2;
      crownDrop = cd;
      out = e - crown.run;
    }
    const faceTotal = drop - crownDrop,
      fall = (face: VectorRockFace) => faceDrop(face, out, faceTotal, vary),
      fallen = blend
        ? fall(c.faces[blend.before]) * (1 - blend.w) + fall(c.faces[blend.after]) * blend.w
        : fall(c.faces[r.faceOf[edge]]);
    return r.level - crownDrop - Math.min(faceTotal, Math.max(0, roughen(fallen, faceTotal)));
  }
  // A crown narrowed past cliffs (castle scarp §6.1): each face's crown and fall, blended as wholes.
  const fallOf = (face: VectorRockFace): number => {
    const run = face.kind === "cliff" ? crown.cliffRun : crown.run,
      cd = Math.min(crown.drop, drop * 0.5) * (run / crown.run);
    if (e <= run) return cd * (e / run) ** 2;
    const faceTotal = drop - cd,
      fallen = roughen(faceDrop(face, e - run, faceTotal, vary), faceTotal);
    return cd + Math.min(faceTotal, Math.max(0, fallen));
  };
  return (
    r.level -
    (blend
      ? fallOf(c.faces[blend.before]) * (1 - blend.w) + fallOf(c.faces[blend.after]) * blend.w
      : fallOf(c.faces[r.faceOf[edge]]))
  );
}

/**
 * Where a way up passes: its own level along the line, the distance off its side or past its ends, and whether the
 * point lies behind its first point (where the way comes out of the summit or a terrace, not out of the ground).
 */
function accessReach(a: Access, p: Point): { level: number; off: number; behind: boolean } {
  let best = Infinity,
    along = 0,
    behind = false;
  for (let i = 0; i + 1 < a.line.length; i++) {
    const s = a.line[i],
      t = a.line[i + 1],
      dx = t[0] - s[0],
      dy = t[1] - s[1],
      len2 = dx * dx + dy * dy,
      raw = len2 ? ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / len2 : 0,
      k = Math.max(0, Math.min(1, raw)),
      d = Math.hypot(p[0] - s[0] - dx * k, p[1] - s[1] - dy * k);
    if (d < best) {
      best = d;
      along = a.cum[i] + k * (a.cum[i + 1] - a.cum[i]);
      behind = i === 0 && raw < 0;
    }
  }
  return { level: a.start - along * a.grade, off: Math.max(0, best - a.half), behind };
}

/** The ground at `point` with the rock mass: the higher of `ground` and the mass. */
export function rockMassHeight(part: VectorReliefRockMassPart, ground: number, point: Point): number {
  const c = compile(part);
  let rock = -Infinity,
    fill = -Infinity,
    cut = Infinity;
  for (const r of c.rings) rock = Math.max(rock, ringHeight(c, r, ground, point));
  for (const a of c.access) {
    // Past this the way neither stands over the ground nor runs under any rock.
    const reach = Math.max(a.start, c.summit) - ground;
    if (reach <= 0 || boxDistance(a.box, point) > a.half + reach / Math.min(a.side, CUT_SIDE_GRADE)) continue;
    const { level, off, behind } = accessReach(a, point);
    // A way up fills the faces beside it, its flanks at `side`, where it would stand higher than they do, never above
    // the summit, and is cut through rock that would stand over it (the faces' roughness) with sides at 1:1. Behind
    // its first point it fills nothing: a cone there would bury the cliffs around the summit it leaves.
    if (!behind) fill = Math.max(fill, level - off * a.side);
    cut = Math.min(cut, level + off * CUT_SIDE_GRADE);
  }
  return Math.max(ground, Math.min(rock, cut), fill);
}
