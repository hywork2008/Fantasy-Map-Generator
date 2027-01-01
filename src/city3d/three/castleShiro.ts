import * as THREE from "three";
import type { KitGate, KitPoint } from "@/buildings/fortresses/castleKit";
import type { CastleCurtain, CastlePartPlacement, StoneBase } from "./castlePlacement";
import {
  type CastleSolids,
  DRY_STONE,
  EARTH,
  EARTH_TINT,
  PANTILES,
  TILE_METERS,
  TIMBER,
  WHITEWASH
} from "./castleSolids";
import { type Span, type WallPath, without } from "./castleWallPath";

/**
 * A Japanese castle's walls: a dry-stone rampart whose face curves out to its foot (ishigaki), and along its outer edge
 * a plastered wall under a tiled coping (dobei), pierced for bows and guns. assets-src/fort-facilities/shiro.py builds
 * the keep's own base to the same curve.
 */

/** How far a rampart's foot stands out from its head, as a share of its height, and the curve between. */
const BATTER = { share: 0.36, most: 2.6, power: 1.7, courses: 5 };
/** The town side is a steeper bank. */
const INNER_BATTER_METERS = 0.35;
const WALL = { thickness: 0.32, height: 1.75, edge: 0.3, eave: 0.52, roofRise: 0.42, propEvery: 3 };
const LOOPHOLES = { every: 1.9, sill: 0.62, parts: ["square", "slot", "triangle", "slot"] };
/** Metres of the rampart that run on inside a gate's abutments. */
const GATE_EMBED_METERS = 1.4;
/** Beside a light gate's posts the rampart simply ends. */
const LIGHT_GATE_POST_METERS = 0.55;
/** A gate court's walls stand steeper, to keep its ground wide. */
const COURT_SPREAD = 0.45;
const POSTERN_DOOR_METERS = 2.2;
const POST_TINT = [0.42, 0.35, 0.29] as const;
/** A low bank of beaten earth, and the boards along it. */
const BANK_EARTH = EARTH;
/** Its wall is of bare clay under a board coping. */
const CLAY_TINT = [0.8, 0.66, 0.47] as const;
const BANK_TINT = [0.43, 0.4, 0.27] as const;
const BOARDS = { width: 0.28, height: 1.75, postEvery: 1.9 };

const outward = (height: number, share: number, spread = 1) =>
  Math.min(BATTER.most, height * BATTER.share) * spread * (1 - share) ** BATTER.power;

type Row = readonly [offset: number, y: number];

/** A cross-section swept between two stations of the wall's line, facing out all round; its rows run round it. */
function sweep(
  solids: CastleSolids,
  material: string,
  line: WallPath,
  marks: readonly number[],
  rows: readonly Row[],
  tint: readonly [number, number, number] = [0.95, 0.95, 0.95]
): void {
  const positions: number[] = [],
    normals: number[] = [],
    uvs: number[] = [],
    colors: number[] = [],
    indices: number[] = [],
    middle: Row = [
      rows.reduce((sum, r) => sum + r[0], 0) / rows.length,
      rows.reduce((sum, r) => sum + r[1], 0) / rows.length
    ],
    stations = marks.map(s => ({ s, ...line.at(s) })),
    point = (st: (typeof stations)[number], [d, y]: Row) => new THREE.Vector3(st.x + st.nx * d, y, st.z + st.nz * d),
    quad = (corners: readonly THREE.Vector3[], uv: readonly (readonly [number, number])[], away: THREE.Vector3) => {
      const normal = new THREE.Vector3()
        .subVectors(corners[2], corners[0])
        .cross(new THREE.Vector3().subVectors(corners[3], corners[1]))
        .normalize();
      const turned = normal.dot(away) < 0,
        start = positions.length / 3;
      if (turned) normal.negate();
      corners.forEach((p, i) => {
        positions.push(p.x, p.y, p.z);
        normals.push(normal.x, normal.y, normal.z);
        uvs.push(uv[i][0] / TILE_METERS, uv[i][1] / TILE_METERS);
        colors.push(...tint);
      });
      indices.push(...(turned ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]).map(i => start + i));
    };
  let around = 0;
  rows.forEach((row, r) => {
    const next = rows[(r + 1) % rows.length],
      run = Math.hypot(next[0] - row[0], next[1] - row[1]);
    if (run < 1e-4) return;
    // Out of the section: across this side of it, away from its middle.
    let across: Row = [next[1] - row[1], row[0] - next[0]];
    if (across[0] * ((row[0] + next[0]) / 2 - middle[0]) + across[1] * ((row[1] + next[1]) / 2 - middle[1]) < 0)
      across = [-across[0], -across[1]];
    for (let i = 0; i < stations.length - 1; i++) {
      const a = stations[i],
        b = stations[i + 1],
        facing = new THREE.Vector3((a.nx + b.nx) * across[0], 2 * across[1], (a.nz + b.nz) * across[0]);
      quad(
        [point(a, row), point(b, row), point(b, next), point(a, next)],
        [
          [a.s, around],
          [b.s, around],
          [b.s, around + run],
          [a.s, around + run]
        ],
        facing
      );
    }
    around += run;
  });
  // The ends, fanned from the section's middle.
  for (const [station, other] of [
    [stations[0], stations[1]],
    [stations[stations.length - 1], stations[stations.length - 2]]
  ]) {
    const away = new THREE.Vector3(station.x - other.x, 0, station.z - other.z).normalize();
    rows.forEach((row, r) => {
      const next = rows[(r + 1) % rows.length],
        start = positions.length / 3,
        corners = [middle, row, next],
        [p, q, t] = corners.map(c => point(station, c)),
        turned = new THREE.Vector3().subVectors(q, p).cross(new THREE.Vector3().subVectors(t, p)).dot(away) < 0;
      [p, q, t].forEach((c, k) => {
        positions.push(c.x, c.y, c.z);
        normals.push(away.x, 0, away.z);
        uvs.push(corners[k][0] / TILE_METERS, corners[k][1] / TILE_METERS);
        colors.push(...tint);
      });
      indices.push(...(turned ? [start, start + 2, start + 1] : [start, start + 1, start + 2]));
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  solids.add(material, geometry);
}

export function addShiroWall(
  solids: CastleSolids,
  loops: CastlePartPlacement[],
  line: WallPath,
  { wall, gates, facesIn }: CastleCurtain,
  towers: readonly { at: KitPoint; radiusMeters: number }[]
): void {
  const base = wall.baseMeters ?? 0,
    height = wall.heightMeters,
    top = base + height,
    half = wall.thicknessMeters / 2,
    body = wall.bank ? BANK_EARTH : DRY_STONE,
    bodyTint = wall.bank ? BANK_TINT : undefined,
    spread = facesIn ? COURT_SPREAD : 1,
    skirtOf = (i: number) => wall.segmentSkirtMeters?.[i] ?? wall.skirtMeters ?? 0,
    opened = gates
      .filter(g => Math.abs((g.baseMeters ?? 0) - base) < 0.5)
      .map(gate => ({ gate, ...line.nearest(gate.at) }))
      .filter(({ off }) => off < wall.thicknessMeters),
    gaps = opened.map(({ gate, s }): Span => {
      const reach = gate.widthMeters / 2 + (gate.postern ? 0 : gate.light ? LIGHT_GATE_POST_METERS : GATE_EMBED_METERS);
      return [s - reach, s + reach];
    }),
    runs = without([[0, line.total]], gaps),
    /** A run cut at the wall's corners, where its skirt may change. */
    stretches = ([a, b]: Span): { span: Span; skirt: number }[] =>
      line.cum.slice(1).flatMap((end, i) => {
        const span: Span = [Math.max(a, line.cum[i]), Math.min(b, end)];
        return span[1] - span[0] > 0.05 ? [{ span, skirt: skirtOf(i) }] : [];
      }),
    rampart = (skirt: number, from = 0): Row[] => {
      const outer = Array.from({ length: BATTER.courses + 1 }, (_, k): Row => {
        const share = from + ((1 - from) * k) / BATTER.courses;
        return [half + outward(height, share, spread), base + height * share];
      });
      return [
        ...(from ? [] : [[-half - INNER_BATTER_METERS, base - skirt] as Row]),
        ...(from ? [] : [[outer[0][0] + 0.2, base - skirt - 0.05] as Row]),
        ...outer,
        [-half, top],
        [-half - INNER_BATTER_METERS * (1 - from), base + height * from]
      ];
    };
  for (const run of runs)
    for (const { span, skirt } of stretches(run)) {
      sweep(solids, body, line, span, rampart(skirt), bodyTint);
      sweep(
        solids,
        EARTH,
        line,
        span,
        [
          [-half + 0.1, top - 0.1],
          [half - 0.1, top - 0.1],
          [half - 0.1, top + 0.03],
          [-half + 0.1, top + 0.03]
        ],
        EARTH_TINT
      );
    }
  for (const { gate, s } of opened) if (gate.postern) postern(gate, s);
  const bare = (wall.walkOpenings ?? [])
      .map(o => ({ ...line.nearest(o.at), reach: o.widthMeters / 2 }))
      .filter(({ off }) => off < wall.thicknessMeters)
      .map(({ s, reach }): Span => [s - reach, s + reach]),
    // A postern leaves the plastered wall over it whole.
    walled = without(
      without(
        [[0, line.total]],
        gaps.filter((_, i) => !opened[i].gate.postern)
      ),
      bare
    ),
    outer = half - WALL.edge,
    inner = outer - WALL.thickness,
    middle = (outer + inner) / 2,
    head = top + WALL.height;
  if (wall.boards) {
    for (const run of walled) boardFence(run);
    return;
  }
  for (const run of walled) {
    for (const { span } of stretches(run)) {
      sweep(
        solids,
        body,
        line,
        span,
        [
          [inner - 0.05, top],
          [outer + 0.05, top],
          [outer + 0.05, top + 0.22],
          [inner - 0.05, top + 0.22]
        ],
        bodyTint
      );
      sweep(
        solids,
        wall.bank ? EARTH : WHITEWASH,
        line,
        span,
        [
          [inner, top + 0.2],
          [outer, top + 0.2],
          [outer, head],
          [inner, head]
        ],
        wall.bank ? CLAY_TINT : undefined
      );
      sweep(
        solids,
        wall.bank ? TIMBER : PANTILES,
        line,
        span,
        [
          [middle - WALL.eave, head - 0.12],
          [middle - WALL.eave, head - 0.02],
          [middle, head + WALL.roofRise],
          [middle + WALL.eave, head - 0.02],
          [middle + WALL.eave, head - 0.12],
          [middle, head + 0.05]
        ],
        wall.bank ? POST_TINT : undefined
      );
      sweep(
        solids,
        wall.bank ? TIMBER : PANTILES,
        line,
        span,
        [
          [middle - 0.12, head + WALL.roofRise - 0.1],
          [middle + 0.12, head + WALL.roofRise - 0.1],
          [middle + 0.1, head + WALL.roofRise + 0.14],
          [middle - 0.1, head + WALL.roofRise + 0.14]
        ],
        wall.bank ? POST_TINT : undefined
      );
    }
    furnish(run);
  }

  /** Upright boards between posts, two rails behind them (itabei): the outer wards' fence of a timber-built castle. */
  function boardFence([a, b]: Span) {
    const block = (s0: number, s1: number, low: number, high: number, d0: number, d1: number, tone: number) => {
        const at = (s: number, d: number): KitPoint => {
          const p = line.at(s),
            out = line.outward((s0 + s1) / 2);
          return [p.x + out[0] * d, p.z + out[1] * d];
        };
        solids.prism(TIMBER, [at(s0, d0), at(s1, d0), at(s1, d1), at(s0, d1)], low, high, [
          POST_TINT[0] * tone,
          POST_TINT[1] * tone,
          POST_TINT[2] * tone
        ]);
      },
      face = half - WALL.edge;
    for (const { span } of stretches([a, b])) {
      const count = Math.max(1, Math.round((span[1] - span[0]) / BOARDS.width));
      for (let k = 0; k < count; k++) {
        const s0 = span[0] + ((span[1] - span[0]) * k) / count,
          s1 = span[0] + ((span[1] - span[0]) * (k + 1)) / count,
          // No two boards weather alike.
          vary = Math.sin((s0 + k) * 12.9898) * 0.5;
        block(
          s0 + 0.015,
          s1 - 0.015,
          top - 0.05,
          top + BOARDS.height + vary * 0.08,
          face - 0.05,
          face,
          1.2 + vary * 0.24
        );
      }
      const posts = Math.max(1, Math.round((span[1] - span[0]) / BOARDS.postEvery));
      for (let k = 0; k <= posts; k++) {
        const s = Math.max(span[0] + 0.08, Math.min(span[1] - 0.08, span[0] + ((span[1] - span[0]) * k) / posts));
        block(s - 0.07, s + 0.07, top - 0.5, top + BOARDS.height + 0.12, face - 0.26, face - 0.12, 0.9);
      }
      for (const y of [0.45, 1.35]) block(span[0], span[1], top + y, top + y + 0.1, face - 0.13, face - 0.05, 0.95);
    }
  }

  /** Loopholes on the field side, and the posts that prop the wall from the walk. */
  function furnish([a, b]: Span) {
    const clear = (x: number, z: number) =>
        towers.every(t => Math.hypot(t.at[0] - x, t.at[1] - z) > t.radiusMeters * 1.45),
      count = Math.floor((b - a) / LOOPHOLES.every);
    for (let k = 0; k < count; k++) {
      const s = a + ((b - a) * (k + 0.5)) / count,
        p = line.at(s),
        out = line.outward(s);
      if (!clear(p.x, p.z)) continue;
      loops.push({
        part: `shiro.loophole-${LOOPHOLES.parts[k % LOOPHOLES.parts.length]}`,
        matrix: new THREE.Matrix4()
          .makeRotationY(Math.atan2(out[0], out[1]))
          .setPosition(p.x + out[0] * outer, top + LOOPHOLES.sill, p.z + out[1] * outer)
      });
    }
    const props = Math.floor((b - a) / WALL.propEvery);
    for (let k = 0; k < props; k++) {
      const s = a + ((b - a) * (k + 0.5)) / props,
        p = line.at(s),
        out = line.outward(s),
        at = (along: number, d: number): KitPoint => [
          p.x + out[1] * along + out[0] * d,
          p.z - out[0] * along + out[1] * d
        ];
      if (!clear(p.x, p.z)) continue;
      const foot = inner - 0.75;
      solids.prism(
        TIMBER,
        [at(-0.07, foot - 0.07), at(0.07, foot - 0.07), at(0.07, foot + 0.07), at(-0.07, foot + 0.07)],
        top - 0.1,
        top + 1.45,
        POST_TINT
      );
      solids.prism(
        TIMBER,
        [at(-0.05, foot), at(0.05, foot), at(0.05, inner + 0.05), at(-0.05, inner + 0.05)],
        top + 1.15,
        top + 1.29,
        POST_TINT
      );
    }
  }

  /** A low door through the rampart's thickness (uzumi-mon), framed in timber, the stones carried on its lintel. */
  function postern(gate: KitGate, s: number) {
    const w = gate.widthMeters / 2,
      share = POSTERN_DOOR_METERS / height,
      p = line.at(s),
      out = line.outward(s),
      block = (a: number, b: number, low: number, high: number, c: number, d: number, tone: number) =>
        solids.prism(
          TIMBER,
          [
            [a, c],
            [b, c],
            [b, d],
            [a, d]
          ].map(([q, o]): KitPoint => [p.x + out[1] * q + out[0] * o, p.z - out[0] * q + out[1] * o]),
          base + low,
          base + high,
          [POST_TINT[0] * tone, POST_TINT[1] * tone, POST_TINT[2] * tone]
        );
    if (share < 1) sweep(solids, DRY_STONE, line, [s - w, s + w], rampart(0, share));
    const face = half + outward(height, share, spread);
    block(-w, w, 0.02, POSTERN_DOOR_METERS - 0.25, half - 0.5, half - 0.38, 0.9);
    block(-w - 0.1, w + 0.1, POSTERN_DOOR_METERS - 0.28, POSTERN_DOOR_METERS + 0.02, -half, face + 0.06, 1);
    for (const [a, b] of [
      [-w - 0.02, -w + 0.2],
      [w - 0.2, w + 0.02]
    ])
      block(a, b, -0.2, POSTERN_DOOR_METERS - 0.25, half - 0.6, half - 0.3, 1);
  }
}

/** A corner turret's base: the rampart's own curve round a square plan. */
export function addStoneBase(solids: CastleSolids, b: StoneBase): void {
  const ring = (y: number, out: number) => {
      const r = b.halfMeters + out,
        [fx, fz] = b.front;
      return [
        [-r, -r],
        [r, -r],
        [r, r],
        [-r, r]
      ].map(([s, d]) => new THREE.Vector3(b.at[0] + fz * s + fx * d, y, b.at[1] - fx * s + fz * d));
    },
    rows = [
      { y: b.baseMeters - b.skirtMeters - 0.05, out: outward(b.heightMeters, 0) + 0.2 },
      ...Array.from({ length: BATTER.courses + 1 }, (_, k) => ({
        y: b.baseMeters + (b.heightMeters * k) / BATTER.courses,
        out: outward(b.heightMeters, k / BATTER.courses)
      }))
    ];
  for (let k = 0; k < rows.length - 1; k++)
    solids.hull(DRY_STONE, ring(rows[k].y, rows[k].out), ring(rows[k + 1].y, rows[k + 1].out), [0.95, 0.95, 0.95]);
}
