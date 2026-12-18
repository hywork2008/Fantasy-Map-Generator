// A natural rock mass (docs/plan/ce-meshless-fort-steep-stronghold-relief.md §6): a level summit inside its brow,
// falling to the ground by the face of each edge. It is composed with the other parts by `max`, so its summit stays
// level and its cliffs stay sharp whatever the lattices under it do.

import type { Point } from "@/city-editor/types/primitives";
import type { VectorReliefRockMassPart, VectorRockFace } from "@/city-editor/types/vector/relief";

/** Perimeter length (m) over which the faces of two runs of the brow blend into each other at the brow. */
const FACE_BLEND_METERS = 10;
/**
 * Growth of that blend with the distance out from the brow, as a share of the distance. Faces that part at a change of
 * run fall apart further out; blended over a fixed width they would leave a sheer wall along the normal there.
 */
const FACE_BLEND_PER_METER = 0.5;
/** Largest share of the perimeter the blend window may take, so a small run still shows its own face near it. */
const FACE_BLEND_MAX_SHARE = 0.35;
/** A spur's rounded crest widens by this share of the distance down it. */
const SPUR_WIDEN_PER_METER = 0.1;
/** Wavelength (m) of the undulation along a spur's crest. */
const SPUR_WAVELENGTH_METERS = 40;
/** A spur's flanks ease out over this share of the spur's height over the ground (at least the minimum). */
const SPUR_EASE_PER_METER = 1.5;
const SPUR_EASE_MIN_METERS = 30;
/** Wavelength (m) of the gullies along a spur's flanks, and their depth as a share of the flank's fall. */
const SPUR_GULLY_WAVELENGTH_METERS = 55;
const SPUR_GULLY_SHARE = 0.18;
/** Behind its first point a spur's crest falls this many times its grade, rounded over this far either side. */
const SPUR_BEHIND_STRETCH = 3;
const SPUR_BEHIND_ROUND_METERS = 30;
/** Plan warp of a spur: how far a point is moved at most, and over what wavelength the move changes. */
const SPUR_WARP_METERS = 36;
const SPUR_WARP_WAVELENGTH_METERS = 180;
/** Power of the mean two spurs' heights over the ground are joined by where they meet. */
const SPUR_JOIN_POWER = 6;
/** Under this height over the ground a spur's flanks soften in proportion, down to the given share of their slope. */
const SPUR_FULL_FLANK_METERS = 40;
const SPUR_LOW_FLANK_SHARE = 0.2;
/** Bound on how far out a spur is looked for, per metre it stands over the ground. */
const SPUR_MAX_REACH_PER_METER = 20;
const SPUR_MAX_LOW_REACH_METERS = 2000;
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
  /**
   * The point the ring is star-shaped about, and its vertices' bearings from it, rising counter-clockwise; absent when
   * the ring is not star-shaped about its centroid.
   */
  star?: { center: Point; bearings: number[] };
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

interface Spur {
  line: Point[];
  start: number;
  cum: number[];
  /** Half the rounded crest at the spur's first point. */
  half: number;
  grade: number;
  /** Fall of the flanks per metre out. */
  flank: number;
  /** How far out the spur may stand over the ground, per metre it starts over it, and beyond that. */
  reachPerMeter: number;
  reachFixed: number;
  /** Bound of the ground the spur may stand over: its line's box grown by the widest crest. */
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
  spurs: Spur[];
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
  return { points, level, crowned, cum, faceOf, changes, box: box(points), star: starOf(points) };
}

/** The ring's vertices' bearings from its vertices' mean, unwrapped to rise; undefined unless each step turns ccw. */
function starOf(points: readonly Point[]): Ring["star"] {
  const n = points.length;
  if (n < 3) return undefined;
  const center: Point = [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n],
    bearings: number[] = [];
  let prev = 0;
  for (let i = 0; i < n; i++) {
    let b = Math.atan2(points[i][1] - center[1], points[i][0] - center[0]);
    if (i) {
      while (b <= prev) b += 2 * Math.PI;
      if (b - prev >= Math.PI) return undefined;
    }
    bearings.push(b);
    prev = b;
  }
  return bearings[n - 1] - bearings[0] < 2 * Math.PI ? { center, bearings } : undefined;
}

/**
 * Perimeter position and edge where the ray from the ring's star centre through `p` leaves the ring. Unlike the nearest
 * point it moves smoothly with `p` everywhere outside, so the faces, bands and roughness read by it part along no line
 * where the nearest point would jump between two arms of a bent brow.
 */
function rayOnRing(r: Ring, star: NonNullable<Ring["star"]>, p: Point): { at: number; edge: number } {
  const { center, bearings } = star,
    n = bearings.length,
    first = bearings[0];
  let b = Math.atan2(p[1] - center[1], p[0] - center[0]);
  while (b < first) b += 2 * Math.PI;
  while (b >= first + 2 * Math.PI) b -= 2 * Math.PI;
  let lo = 0,
    hi = n;
  // The last edge closes the ring from the last vertex back to the first, a turn past it.
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (bearings[mid] <= b) lo = mid;
    else hi = mid;
  }
  const a = r.points[lo],
    q = r.points[(lo + 1) % n],
    dx = Math.cos(b),
    dy = Math.sin(b),
    ex = q[0] - a[0],
    ey = q[1] - a[1],
    denom = dx * ey - dy * ex,
    t = denom ? Math.max(0, Math.min(1, ((a[0] - center[0]) * dy - (a[1] - center[1]) * dx) / denom)) : 0;
  return { at: r.cum[lo] + t * (r.cum[lo + 1] - r.cum[lo]), edge: lo };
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
    spurs: (part.spurs ?? []).map(s => {
      const cum = cumulative(s.line, false),
        half = s.crestWidthMeters / 2,
        b = box(s.line),
        grow = half + SPUR_WIDEN_PER_METER * cum[cum.length - 1],
        flank = Math.tan(Math.min(80, Math.max(10, s.flankDegrees)) * DEG),
        // Eased flanks reach out as an exponential of the fall they take, the gullies lessening it.
        ease = (k: number) => Math.exp(k / (flank * (1 - SPUR_GULLY_SHARE))) - 1,
        reachPerMeter = Math.min(
          SPUR_MAX_REACH_PER_METER,
          Math.max(100 / s.gradePercent, SPUR_EASE_PER_METER * ease(1 / SPUR_EASE_PER_METER))
        );
      return {
        line: s.line,
        start: Math.min(part.summitMeters, s.startMeters),
        cum,
        half,
        grade: s.gradePercent / 100,
        flank,
        reachPerMeter,
        // A low spur's softened flanks over the least easing reach out furthest of all.
        reachFixed:
          SPUR_WARP_METERS +
          Math.min(
            SPUR_MAX_LOW_REACH_METERS,
            SPUR_EASE_MIN_METERS * ease(SPUR_FULL_FLANK_METERS / SPUR_EASE_MIN_METERS)
          ),
        box: [b[0] - grow, b[1] - grow, b[2] + grow, b[3] + grow] as [number, number, number, number]
      };
    }),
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

/**
 * The faces whose runs share the blend window round perimeter position `at`, `e` metres out, with their shares; none
 * when one face fills it. The window is `FACE_BLEND_METERS` wide at the brow and widens with `e`, so the faces either
 * side of a change part as two slopes meeting in a spur or a hollow rather than along a wall. Its half-width is taken
 * across the normal at `e` and brought back to the perimeter by the ring's mean radius.
 */
function faceWeights(r: Ring, at: number, e: number, perimeter: number): [number, number][] | undefined {
  if (!r.changes.length) return undefined;
  const radius = perimeter / (2 * Math.PI),
    half = Math.min(
      perimeter * FACE_BLEND_MAX_SHARE,
      ((FACE_BLEND_METERS + FACE_BLEND_PER_METER * Math.max(0, e)) * radius) / (radius + Math.max(0, e))
    );
  const near = (pos: number) => {
    let off = pos - at;
    if (off > perimeter / 2) off -= perimeter;
    if (off < -perimeter / 2) off += perimeter;
    return Math.abs(off) < half;
  };
  if (!r.changes.some(change => near(change.at))) return undefined;
  // Share of the window [at - half, at + half] each run of one face covers, the perimeter wrapping.
  const lo = at - half,
    hi = at + half,
    shares = new Map<number, number>(),
    n = r.changes.length;
  for (let k = 0; k < n; k++) {
    const from = r.changes[k].at;
    let to = r.changes[(k + 1) % n].at;
    if (to <= from) to += perimeter;
    let cover = 0;
    for (const shift of [-perimeter, 0, perimeter])
      cover += Math.max(0, Math.min(hi, to + shift) - Math.max(lo, from + shift));
    if (cover > 0) shares.set(r.changes[k].after, (shares.get(r.changes[k].after) ?? 0) + cover / (2 * half));
  }
  const out = [...shares];
  // Two faces ease into each other; more share the window by plain cover.
  if (out.length === 2) {
    const w = fade(out[1][1]);
    out[0][1] = 1 - w;
    out[1][1] = w;
  }
  return out;
}

function ringHeight(c: Compiled, r: Ring, ground: number, p: Point): number {
  const drop = r.level - ground;
  if (drop <= 0) return -Infinity;
  if (boxDistance(r.box, p) > c.reachPerMeter * drop + c.reachFixed + c.face) return -Infinity;
  const nearest = nearestOnRing(r, p),
    signed = nearest.signed,
    { at, edge } = r.star ? rayOnRing(r, r.star, p) : nearest,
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
  const blend = faceWeights(r, at, e, perimeter);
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
        ? blend.reduce((sum, [face, w]) => sum + fall(c.faces[face]) * w, 0)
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
    (blend ? blend.reduce((sum, [face, w]) => sum + fallOf(c.faces[face]) * w, 0) : fallOf(c.faces[r.faceOf[edge]]))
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

/**
 * A spur's crest and flanks at `point`: the crest falls from its start at its grade, rounded across a width that grows
 * down the spur; past the rounding the flanks fall at `flank` and ease out toward their foot, so the spur spreads into
 * the valley as a mountain's ridge does rather than standing as a pyramid. Behind its first point the crest runs on,
 * falling faster (`SPUR_BEHIND_STRETCH`), as the apron of the summit's cliffs. The plan is warped and the flanks
 * scored by gullies, so neither the crest nor the foot runs straight. Nothing where it stands no higher than the
 * ground.
 */
function spurHeight(c: Compiled, s: Spur, ground: number, point: Point): number {
  const reach = s.start - ground;
  if (reach <= 0 || boxDistance(s.box, point) > reach * s.reachPerMeter + s.reachFixed) return -Infinity;
  const wx = point[0] / SPUR_WARP_WAVELENGTH_METERS,
    wy = point[1] / SPUR_WARP_WAVELENGTH_METERS,
    px = point[0] + SPUR_WARP_METERS * lerpNoise2(wx, wy, c.seed + 61),
    py = point[1] + SPUR_WARP_METERS * lerpNoise2(wx + 17.3, wy - 9.1, c.seed + 67);
  // Each leg of the crest stands on its own and the highest is taken: the nearest leg's distance down the spur would
  // jump across the inside of a bend, and the crest's level with it.
  let height = -Infinity;
  for (let i = 0; i + 1 < s.line.length; i++) {
    const a = s.line[i],
      b = s.line[i + 1],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      len2 = dx * dx + dy * dy,
      len = Math.sqrt(len2),
      raw = len2 ? ((px - a[0]) * dx + (py - a[1]) * dy) / len2 : 0,
      k = Math.max(0, Math.min(1, raw)),
      first = i === 0 && len > 0,
      // On the first leg the crest runs on behind its first point too, falling `SPUR_BEHIND_STRETCH` times as fast,
      // and the two falls round into each other over `SPUR_BEHIND_ROUND_METERS` either side of it.
      u = first ? raw * len : 0,
      off =
        first && raw < 0
          ? Math.abs((px - a[0]) * dy - (py - a[1]) * dx) / len
          : Math.hypot(px - a[0] - dx * k, py - a[1] - dy * k),
      along = s.cum[i] + k * (s.cum[i + 1] - s.cum[i]),
      fall = first && u < SPUR_BEHIND_ROUND_METERS ? behindFall(u) : along,
      t = along / SPUR_WAVELENGTH_METERS,
      cell = Math.floor(t),
      wave = c.face ? c.face * Math.min(1, along / SPUR_WAVELENGTH_METERS) * lerpNoise(t - cell, cell, c.seed + 53) : 0,
      crest = Math.min(s.start, s.start - fall * s.grade + wave),
      relief = crest - ground;
    if (relief <= 0) continue;
    // A low spur is a broad swell, not a dike: its flanks soften as it sinks toward the ground, so it meets the ground
    // at a gentle slope and leaves no crease there.
    const round = s.half + SPUR_WIDEN_PER_METER * along,
      ease = Math.max(SPUR_EASE_MIN_METERS, relief * SPUR_EASE_PER_METER),
      flank = s.flank * Math.max(SPUR_LOW_FLANK_SHARE, Math.min(1, relief / SPUR_FULL_FLANK_METERS)),
      side =
        off <= round
          ? (flank * off * off) / (2 * round)
          : flank * (round / 2 + ease * Math.log(1 + (off - round) / ease)),
      // Gullies run down the flanks: the noise changes along the spur faster than across it.
      gully = lerpNoise2(along / SPUR_GULLY_WAVELENGTH_METERS, off / (SPUR_GULLY_WAVELENGTH_METERS * 3), c.seed + 59);
    height = Math.max(height, crest - side * (1 + SPUR_GULLY_SHARE * gully));
  }
  return height > ground ? height : -Infinity;
}

/**
 * How far down the crest has fallen, in metres of the spur's own grade, at `u` along the first leg: `u` ahead of the
 * first point, `SPUR_BEHIND_STRETCH` times `-u` behind it, rounded within `SPUR_BEHIND_ROUND_METERS` of it.
 */
function behindFall(u: number): number {
  const w = SPUR_BEHIND_ROUND_METERS,
    m = SPUR_BEHIND_STRETCH;
  if (u >= w) return u;
  if (u <= -w) return -m * u;
  return -m * u + ((1 + m) * (u + w) ** 2) / (4 * w);
}

/** Value noise in [-1, 1] over two coordinates. */
function lerpNoise2(u: number, v: number, seed: number): number {
  const i = Math.floor(u),
    j = Math.floor(v),
    fi = fade(u - i),
    fj = fade(v - j),
    a = hash(i, j, seed),
    b = hash(i + 1, j, seed),
    cc = hash(i, j + 1, seed),
    d = hash(i + 1, j + 1, seed);
  return a + (b - a) * fi + (cc - a + (a - b - cc + d) * fi) * fj;
}

/** Value noise in [-1, 1] at cell `i` and fraction `f`. */
function lerpNoise(f: number, i: number, seed: number): number {
  const a = hash(i, 0, seed),
    b = hash(i + 1, 0, seed);
  return a + (b - a) * fade(f);
}

/** The ground at `point` with the rock mass: the higher of `ground` and the mass. */
export function rockMassHeight(part: VectorReliefRockMassPart, ground: number, point: Point): number {
  const c = compile(part);
  let rock = -Infinity,
    fill = -Infinity,
    cut = Infinity;
  for (const r of c.rings) rock = Math.max(rock, ringHeight(c, r, ground, point));
  // Spurs meeting below the summit join in a rounded saddle, not a crease: their heights over the ground are joined by
  // a power mean, which leaves one spur alone where the other is not.
  if (c.spurs.length) {
    let join = 0;
    for (const s of c.spurs) {
      const over = spurHeight(c, s, ground, point) - ground;
      if (over > 0) join += over ** SPUR_JOIN_POWER;
    }
    if (join > 0) rock = Math.max(rock, ground + join ** (1 / SPUR_JOIN_POWER));
  }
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
