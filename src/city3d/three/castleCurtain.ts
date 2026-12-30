import * as THREE from "three";
import type { KitGate, KitPoint, KitWall } from "@/buildings/fortresses/castleKit";
import type { CastleCurtain, CastlePartPlacement } from "./castlePlacement";
import { type CurtainPath, type CurtainProfile, curtainGeometry, LATE_MEDIEVAL_CURTAIN } from "./townWallCurtain";

/** A castle's stone curtains, swept like the town walls' (townWallCurtain.ts) along the castle kit's wall lines. */

/** Metres of the wall that run on inside a gatehouse's piers. */
const GATE_EMBED_METERS = 1;
const POSTERN_DOOR_METERS = 2.4;
/** The footing under a wall stands this far out from its faces; the battered foot hides its top. */
const SKIRT_OUT_METERS = 0.35;
const MAX_MITRE = 1.6;
const LOOP = { pitch: 7.5, firstRow: 4.6, secondRow: 8.6, clearance: 1.6 };

/** Outer works no thicker than a man's reach have a plain parapet, flush with the wall. */
const THIN_WALL: CurtainProfile = {
  ...LATE_MEDIEVAL_CURTAIN,
  talus: 0.3,
  talusHeight: 1.2,
  overhang: 0,
  corbelDrop: 0,
  corbelWidth: 0,
  parapetThickness: 0.45
};
const PLAIN: CurtainProfile = { ...THIN_WALL, talus: 0, talusHeight: 0 };

export interface CastleCurtainGeometry {
  geometries: THREE.BufferGeometry[];
  /** Arrow loops set along the walls' field faces. */
  loops: CastlePartPlacement[];
  /** Posterns' doors: a box in the wall's thickness, by its centre, size and direction. */
  doors: { matrix: THREE.Matrix4; size: [number, number, number] }[];
}

const direction = (a: KitPoint, b: KitPoint): KitPoint => {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
};

/** The direction a wall of another height goes on in from `end`, away from it: the corner is mitred between the two. */
function neighbour(end: KitPoint, own: KitWall, walls: readonly KitWall[]): KitPoint | undefined {
  for (const wall of walls) {
    if (wall === own || wall.closed || wall.line.length < 2) continue;
    const { line } = wall,
      n = line.length;
    if (Math.hypot(line[0][0] - end[0], line[0][1] - end[1]) < 0.2) return direction(line[0], line[1]);
    if (Math.hypot(line[n - 1][0] - end[0], line[n - 1][1] - end[1]) < 0.2) return direction(line[n - 1], line[n - 2]);
  }
  return undefined;
}

/** The wall's line by length, with its mitred outward offsets. */
function wallPath({ wall, inside }: CastleCurtain, walls: readonly KitWall[]) {
  const points = wall.line.filter((p, i, all) => !i || Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) > 1e-3);
  if (wall.closed) points.push(points[0]);
  if (points.length < 2) return undefined;
  const cum = [0];
  for (let i = 1; i < points.length; i++)
    cum.push(cum[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const n = points.length,
    dirs = points.slice(1).map((p, i) => direction(points[i], p));
  let vote = 0;
  dirs.forEach(([ux, uz], i) => {
    const mx = (points[i][0] + points[i + 1][0]) / 2 - inside[0],
      mz = (points[i][1] + points[i + 1][1]) / 2 - inside[1];
    vote += Math.sign(-uz * mx + ux * mz) * (cum[i + 1] - cum[i]);
  });
  const side = vote < 0 ? -1 : 1,
    before = wall.closed ? dirs[n - 2] : neighbour(points[0], wall, walls)?.map(v => -v),
    after = wall.closed ? dirs[0] : neighbour(points[n - 1], wall, walls),
    offsets = points.map((_, i): KitPoint => {
      const a = i ? dirs[i - 1] : (before ?? dirs[0]),
        b = i < n - 1 ? dirs[i] : (after ?? dirs[n - 2]),
        x = -(a[1] + b[1]),
        z = a[0] + b[0],
        length = Math.hypot(x, z);
      if (length < 0.2) return [-b[1] * side, b[0] * side];
      const mitre = Math.min(MAX_MITRE, 2 / length) / length;
      return [x * mitre * side, z * mitre * side];
    });
  const segment = (s: number) => {
    let i = 0;
    while (i < n - 2 && cum[i + 1] < s) i++;
    return i;
  };
  return {
    cum,
    total: cum[n - 1],
    segment,
    at(s: number) {
      const i = segment(s),
        t = (s - cum[i]) / (cum[i + 1] - cum[i]),
        mix = (a: number, b: number) => a + (b - a) * t;
      return {
        x: mix(points[i][0], points[i + 1][0]),
        z: mix(points[i][1], points[i + 1][1]),
        nx: mix(offsets[i][0], offsets[i + 1][0]),
        nz: mix(offsets[i][1], offsets[i + 1][1])
      };
    },
    /** The square-on outward direction at `s`. */
    outward(s: number): KitPoint {
      const [ux, uz] = dirs[segment(s)];
      return [-uz * side, ux * side];
    },
    /** Line length nearest `p`, and how far off the line it lies. */
    nearest(p: KitPoint) {
      let best = { s: 0, off: Infinity };
      for (let i = 0; i < n - 1; i++) {
        const [ux, uz] = dirs[i],
          dx = p[0] - points[i][0],
          dz = p[1] - points[i][1],
          s = Math.max(0, Math.min(cum[i + 1] - cum[i], dx * ux + dz * uz)),
          off = Math.hypot(dx - ux * s, dz - uz * s);
        if (off < best.off) best = { s: cum[i] + s, off };
      }
      return best;
    }
  };
}

type Span = [number, number];

/** What is left of `spans` without `gaps`. */
function without(spans: readonly Span[], gaps: readonly Span[]): Span[] {
  let left = [...spans];
  for (const [g0, g1] of gaps)
    left = left.flatMap(([a, b]): Span[] =>
      g1 <= a || g0 >= b
        ? [[a, b]]
        : (
            [
              [a, g0],
              [g1, b]
            ] as Span[]
          ).filter(([p, q]) => q - p > 0.05)
    );
  return left;
}

export function castleCurtainGeometry(
  curtains: readonly CastleCurtain[],
  towers: readonly { at: KitPoint; radiusMeters: number }[],
  tileMeters: number
): CastleCurtainGeometry {
  const out: CastleCurtainGeometry = { geometries: [], loops: [], doors: [] },
    walls = curtains.map(c => c.wall);
  for (const curtain of curtains) {
    const { wall } = curtain,
      line = wallPath(curtain, walls);
    if (!line) continue;
    const base = wall.baseMeters ?? 0,
      top = base + wall.heightMeters,
      half = wall.thicknessMeters / 2,
      profile = wall.thicknessMeters < 2 ? THIN_WALL : LATE_MEDIEVAL_CURTAIN,
      sweep = ([a, b]: Span, foot: number, head: number, width: number, shape: CurtainProfile, parapet: boolean) => {
        const path: CurtainPath = {
          total: b - a,
          breaks: line.cum.map(s => s - a),
          at: s => ({ ...line.at(a + s), base: foot, top: head })
        };
        out.geometries.push(curtainGeometry(path, width, shape, tileMeters, parapet));
      };
    // The masonry under each stretch, as deep as its ground falls away.
    for (let i = 0; i < line.cum.length - 1; i++) {
      const skirt = wall.segmentSkirtMeters?.[i] ?? wall.skirtMeters ?? 0;
      if (skirt > 0)
        sweep([line.cum[i], line.cum[i + 1]], base - skirt, base + 0.05, half + SKIRT_OUT_METERS, PLAIN, false);
    }
    const opened = curtain.gates
        .filter(g => Math.abs((g.baseMeters ?? 0) - base) < 0.5)
        .map(gate => ({ gate, ...line.nearest(gate.at) }))
        .filter(({ off }) => off < wall.thicknessMeters),
      gaps = opened.map(({ gate, s }): Span => {
        const reach = gate.widthMeters / 2 + (gate.postern ? 0 : GATE_EMBED_METERS);
        return [s - reach, s + reach];
      }),
      bare = (wall.walkOpenings ?? [])
        .map(o => ({ ...line.nearest(o.at), reach: o.widthMeters / 2 }))
        .filter(({ off }) => off < wall.thicknessMeters)
        .map(({ s, reach }): Span => [s - reach, s + reach]),
      runs = without([[0, line.total]], gaps),
      crested = without(runs, bare);
    for (const run of crested) sweep(run, base, top, half, profile, true);
    for (const run of without(runs, crested)) sweep(run, base, top, half, profile, false);
    for (const { gate, s } of opened) if (gate.postern) postern(gate, s);
    for (const [a, b] of crested) loops(a, b);

    /** The wall closed again over a low door set in its thickness. */
    function postern(gate: KitGate, s: number) {
      const w = gate.widthMeters / 2,
        p = line!.at(s),
        [nx, nz] = line!.outward(s);
      sweep([s - w, s + w], base + POSTERN_DOOR_METERS, top, half, { ...profile, talus: 0, talusHeight: 0 }, true);
      out.doors.push({
        matrix: new THREE.Matrix4()
          .makeRotationY(Math.atan2(nx, nz))
          .setPosition(p.x, base + POSTERN_DOOR_METERS / 2, p.z),
        size: [gate.widthMeters, POSTERN_DOOR_METERS, 0.2]
      });
    }

    function loops(a: number, b: number) {
      if (wall.heightMeters < 6) return;
      const count = Math.floor((b - a) / LOOP.pitch);
      for (let k = 0; k < count; k++) {
        const s = a + ((b - a) * (k + 0.5)) / count,
          p = line!.at(s),
          front = line!.outward(s);
        if (towers.some(t => Math.hypot(t.at[0] - p.x, t.at[1] - p.z) < t.radiusMeters + LOOP.clearance)) continue;
        const row = wall.heightMeters >= 11 && k % 2 ? LOOP.secondRow : LOOP.firstRow;
        out.loops.push({
          part: "fort.curtain-loop",
          matrix: new THREE.Matrix4()
            .makeRotationY(Math.atan2(front[0], front[1]))
            .setPosition(p.x + front[0] * half, base + row, p.z + front[1] * half)
        });
      }
    }
  }
  return out;
}
