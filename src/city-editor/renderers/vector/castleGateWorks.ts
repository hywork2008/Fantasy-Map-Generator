import { shrinkPolygon } from "@/city-editor/generators/geom";
import type { FortGateWorks } from "@/city-editor/generators/vector/generation/castleAssembly";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import type { CastleGateCourt } from "@/city-editor/generators/vector/generation/castleMasugata";
import type { CastleOutpostWorks } from "@/city-editor/generators/vector/generation/castleOutpostWorks";
import type { HillCastleLayout } from "@/city-editor/generators/vector/generation/hillCastleWorks";
import { regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorRenderSurface } from "./renderDataTypes";

/** The thickness of an outwork's wall in the plan view. */
const OUTWORK_WALL_METERS = 1.6;
const STONE = "#b8ae96",
  TIMBER = "#7a5f43",
  WALL = "#7f796f",
  COURT = "#cfc3a8";

/** A rectangle `halfWidth` either side of `a`–`b`, reaching `extend` beyond each end. */
function strip(a: Point, b: Point, halfWidth: number, extend = 0): Point[] {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
    u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length],
    n: Point = [-u[1], u[0]],
    a0: Point = [a[0] - u[0] * extend, a[1] - u[1] * extend],
    b0: Point = [b[0] + u[0] * extend, b[1] + u[1] * extend];
  return [
    [a0[0] + n[0] * halfWidth, a0[1] + n[1] * halfWidth],
    [b0[0] + n[0] * halfWidth, b0[1] + n[1] * halfWidth],
    [b0[0] - n[0] * halfWidth, b0[1] - n[1] * halfWidth],
    [a0[0] - n[0] * halfWidth, a0[1] - n[1] * halfWidth]
  ];
}

const surface = (id: string, polygons: VectorPolygon[], color: string, heightMeters: number, pieceRole: string) =>
  ({
    id,
    kind: "feature",
    polygons,
    color,
    heightMeters,
    elevationMeters: 0.07,
    featureKind: "castle",
    pieceRole,
    // The castle kit raises them in 3D.
    hidden3d: true
  }) satisfies VectorRenderSurface;

/**
 * The works before a castle's gate in the plan view (docs/plan/ce-meshless-fort-approach-consistency.md §9): the same
 * `resolveFortGateWorks` the castle kit raises in 3D. An outwork is its court walled round, open at its passages; a
 * bridge is its deck, stone or timber.
 */
export function castleGateWorkSurfaces(works: FortGateWorks): VectorRenderSurface[] {
  const out: VectorRenderSurface[] = [];
  for (const [i, span] of works.bridges.entries())
    out.push(
      surface(
        `${CASTLE_FEATURE_ID}:gate-bridge:${i}`,
        [{ outer: strip(span.from, span.to, span.widthMeters / 2), holes: [] }],
        span.material === "timber" ? TIMBER : STONE,
        0.5,
        span.kind
      )
    );
  for (const [i, work] of works.outworks.entries()) {
    const outer = { outer: work.outline, holes: [] },
      court = shrinkPolygon(
        work.outline,
        work.outline.map(() => OUTWORK_WALL_METERS)
      );
    out.push(surface(`${CASTLE_FEATURE_ID}:gate-work:${i}:court`, [outer], COURT, 0.06, "gate-work-court"));
    const [inner, outerPassage] = work.passages,
      axis: Point = outerPassage ? [outerPassage[0] - inner[0], outerPassage[1] - inner[1]] : [0, 1],
      openings = work.passages.map(p => {
        const length = Math.hypot(axis[0], axis[1]) || 1,
          u: Point = [axis[0] / length, axis[1] / length];
        return {
          outer: strip(
            [p[0] - u[0] * OUTWORK_WALL_METERS * 1.5, p[1] - u[1] * OUTWORK_WALL_METERS * 1.5],
            [p[0] + u[0] * OUTWORK_WALL_METERS * 1.5, p[1] + u[1] * OUTWORK_WALL_METERS * 1.5],
            work.widthMeters / 2
          ),
          holes: []
        };
      });
    const walls = regionBoolean(
      regionBoolean([outer], court.length ? [{ outer: court, holes: [] }] : [], "difference"),
      openings,
      "difference"
    );
    if (walls.length)
      out.push(
        surface(`${CASTLE_FEATURE_ID}:gate-work:${i}:wall`, walls, WALL, work.kind === "ravelin" ? 3.5 : 6, "gate-work")
      );
  }
  return out;
}

const RAMPART = "#706d66",
  TILES = "#363a40";
/** A gate's roof in the plan view, along its wall and across it. */
const COURT_GATE_ROOFS = { koraimon: [5.4, 2.6], yagura: [11.6, 5.4], side: [4, 2.2] } as const;

/** The court inside a Japanese castle's gate in the plan view: its ground, its walls and its gates' roofs. */
export function castleGateCourtSurfaces(court: CastleGateCourt, wallMeters: number): VectorRenderSurface[] {
  const id = `${CASTLE_FEATURE_ID}:gate-court`;
  return [
    surface(`${id}:ground`, [{ outer: court.outline, holes: [] }], COURT, 0.06, "gate-work-court"),
    ...court.walls.flatMap((line, i) =>
      line
        .slice(1)
        .map((p, k) =>
          surface(
            `${id}:wall:${i}:${k}`,
            [{ outer: strip(line[k], p, wallMeters / 2, wallMeters / 2), holes: [] }],
            RAMPART,
            5,
            "gate-work"
          )
        )
    ),
    ...court.gates.map(({ kind, at, front }, i) => {
      const [along, across] = COURT_GATE_ROOFS[kind],
        half: Point = [(-front[1] * along) / 2, (front[0] * along) / 2];
      return surface(
        `${id}:gate:${i}`,
        [
          {
            outer: strip([at[0] - half[0], at[1] - half[1]], [at[0] + half[0], at[1] + half[1]], across / 2),
            holes: []
          }
        ],
        TILES,
        6,
        "gate-work"
      );
    })
  ];
}

/** The curtain's colour, as `vectorRenderData` draws the outer one's path. */
const CURTAIN = "#655b53",
  GATEHOUSE = "#7f766d";
/** A gatehouse on the inner curtain: along the wall, across it, and its passage. */
const INNER_GATE = { along: 10.2, across: 6.4, passage: 4.5 };

/**
 * The curtain round the inner ward in the plan view, open at its gate between the gatehouse's piers (a Japanese
 * castle's turret gate shows its roof). The outer curtain is a path of the document; this one is the plan's alone.
 */
export function castleInnerCurtainSurfaces(
  { ring, gate }: { ring: readonly Point[]; gate?: Point },
  wallMeters: number,
  shiro: boolean
): VectorRenderSurface[] {
  const id = `${CASTLE_FEATURE_ID}:inner-curtain`,
    sides = ring.map((a, i): [Point, Point] => [a, ring[(i + 1) % ring.length]]),
    band = regionBoolean(
      sides
        .filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-6)
        .map(([a, b]) => ({ outer: strip(a, b, wallMeters / 2, wallMeters / 2), holes: [] })),
      [],
      "union"
    );
  if (!gate) return [surface(id, band, CURTAIN, 8, "inner-curtain")];
  const side = sides.reduce((best, s) => (offLine(gate, s) < offLine(gate, best) ? s : best)),
    length = Math.hypot(side[1][0] - side[0][0], side[1][1] - side[0][1]) || 1,
    u: Point = [(side[1][0] - side[0][0]) / length, (side[1][1] - side[0][1]) / length],
    along = (from: number, to: number, across: number): VectorPolygon => ({
      outer: strip(
        [gate[0] + u[0] * from, gate[1] + u[1] * from],
        [gate[0] + u[0] * to, gate[1] + u[1] * to],
        across / 2
      ),
      holes: []
    }),
    half = INNER_GATE.along / 2,
    open = INNER_GATE.passage / 2,
    walls = regionBoolean(band, [along(-open, open, INNER_GATE.across)], "difference"),
    [roofAlong, roofAcross] = COURT_GATE_ROOFS.yagura;
  return [
    surface(id, walls, CURTAIN, 8, "inner-curtain"),
    shiro
      ? surface(`${id}:gate`, [along(-roofAlong / 2, roofAlong / 2, roofAcross)], TILES, 9, "gate-work")
      : surface(
          `${id}:gate`,
          [along(-half, -open, INNER_GATE.across), along(open, half, INNER_GATE.across)],
          GATEHOUSE,
          12,
          "gate-work"
        )
  ];
}

function offLine(p: Point, [a, b]: readonly [Point, Point]): number {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
}

/** A gate's tower in the plan view: its passage and a pier either side, as the kit's (`gatePart`). */
const OUTPOST_GATE_PIER_METERS = 2.2;
const GUARDHOUSE = "#a99d86";

/** A regular polygon of `sides` round `c`. */
function circle(c: Point, radius: number, sides = 12): Point[] {
  return Array.from({ length: sides }, (_, k): Point => {
    const a = (k / sides) * Math.PI * 2;
    return [c[0] + Math.cos(a) * radius, c[1] + Math.sin(a) * radius];
  });
}

/**
 * The scattered castle's outposts in the plan view (docs/plan/ce-meshless-fort-scattered-castle.md §7.2): drawn as the
 * main castle's works are, from the same works the kit raises in 3D. A ward's court, the walls (`wallThicknessMeters`
 * thick), each gate's tower across its passage, a watch tower and a guardhouse.
 */
export function castleOutpostSurfaces(
  outposts: readonly CastleOutpostWorks[],
  wallThicknessMeters: number
): VectorRenderSurface[] {
  const out: VectorRenderSurface[] = [],
    half = wallThicknessMeters / 2;
  for (const o of outposts) {
    if (o.court) out.push(surface(`${o.id}:court`, [{ outer: o.court, holes: [] }], COURT, 0.06, "outpost-court"));
    const stretches: VectorPolygon[] = o.walls.flatMap(w =>
      w.line.flatMap((a, i) => {
        const b = w.line[(i + 1) % w.line.length];
        if ((!w.closed && i === w.line.length - 1) || Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) return [];
        return [{ outer: strip(a, b, half, half), holes: [] }];
      })
    );
    const walls = stretches.length ? regionBoolean(stretches, [], "union") : [];
    if (walls.length) out.push(surface(`${o.id}:wall`, walls, WALL, 6, "outpost-wall"));
    for (const [i, g] of o.gates.entries()) {
      const reach = g.widthMeters / 2 + OUTPOST_GATE_PIER_METERS,
        a: Point = [g.at[0] - g.along[0] * reach, g.at[1] - g.along[1] * reach],
        b: Point = [g.at[0] + g.along[0] * reach, g.at[1] + g.along[1] * reach];
      out.push(surface(`${o.id}:gate:${i}`, [{ outer: strip(a, b, half + 1.5), holes: [] }], WALL, 8, "outpost-gate"));
    }
    for (const [i, t] of o.towers.entries())
      out.push(
        surface(
          `${o.id}:tower:${i}`,
          [{ outer: circle(t.at, t.radiusMeters), holes: [] }],
          WALL,
          t.heightMeters,
          "outpost-tower"
        )
      );
    for (const [i, house] of o.buildings.entries())
      out.push(
        surface(`${o.id}:guardhouse:${i}`, [{ outer: house, holes: [] }], GUARDHOUSE, 4.5, "outpost-guardhouse")
      );
  }
  return out;
}

const FENCES = { wall: "#8f8674", boards: "#7a6248", stone: RAMPART };
const SCARP = "#8d8663";

/**
 * A Japanese hill castle in the plan view (docs/plan/ce-meshless-japanese-hill-castles.md §5.4): each ward's floor over
 * its scarp, its fences, the gates' roofs, the steps and bridges between the wards and the ditches across the ridge.
 */
export function hillCastleSurfaces(
  hill: HillCastleLayout,
  ditches: readonly { line: readonly Point[]; widthMeters: number }[]
): { under: VectorRenderSurface[]; over: VectorRenderSurface[] } {
  const id = `${CASTLE_FEATURE_ID}:hill`,
    under: VectorRenderSurface[] = [],
    over: VectorRenderSurface[] = [],
    band = (line: readonly Point[], half: number) =>
      regionBoolean(
        line.slice(1).flatMap((b, i) => {
          const a = line[i];
          return Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6
            ? []
            : [{ outer: strip(a, b, half, half * 0.5), holes: [] }];
        }),
        [],
        "union"
      );
  for (const [i, ditch] of ditches.entries()) {
    under.push(surface(`${id}:ditch:${i}`, band(ditch.line, ditch.widthMeters / 2), DITCH_BANK, 0, "hill-ditch"));
    under.push(
      surface(`${id}:ditch:${i}:floor`, band(ditch.line, ditch.widthMeters / 6), DITCH_FLOOR, 0.05, "hill-ditch")
    );
  }
  const wards = [...hill.wards].sort((a, b) => a.tier.levelMeters - b.tier.levelMeters);
  for (const { tier } of wards) {
    const closed = [...tier.outline, tier.outline[0]];
    under.push(
      surface(`${id}:scarp:${tier.n}`, band(closed, HILL_SCARP_METERS), hill.stone ? RAMPART : SCARP, 0, "hill-scarp")
    );
  }
  for (const { tier } of wards)
    under.push(surface(`${id}:ward:${tier.n}`, [{ outer: tier.outline, holes: [] }], COURT, 0, "hill-ward"));
  for (const [i, path] of hill.paths.entries())
    over.push(
      surface(
        `${id}:path:${i}`,
        [{ outer: strip(path.from, path.to, 1.2, 0.6), holes: [] }],
        path.bridged ? TIMBER : "#b7a57d",
        0.5,
        "hill-path"
      )
    );
  for (const { tier, fences } of hill.wards)
    for (const [i, line] of fences.entries())
      over.push(
        surface(
          `${id}:fence:${tier.n}:${i}`,
          band(line, hill.stone ? 0.8 : 0.45),
          hill.stone ? FENCES.stone : tier.n === 0 ? FENCES.wall : FENCES.boards,
          2,
          "hill-fence"
        )
      );
  for (const [i, { at, front, outer }] of hill.gates.entries()) {
    const [along, across] =
        outer && hill.stone ? COURT_GATE_ROOFS.yagura : COURT_GATE_ROOFS[outer ? "koraimon" : "side"],
      half: Point = [(-front[1] * along) / 2, (front[0] * along) / 2];
    over.push(
      surface(
        `${id}:gate:${i}`,
        [
          {
            outer: strip([at[0] - half[0], at[1] - half[1]], [at[0] + half[0], at[1] + half[1]], across / 2),
            holes: []
          }
        ],
        hill.stone ? TILES : TIMBER,
        4,
        "gate-work"
      )
    );
  }
  return { under, over };
}
const HILL_SCARP_METERS = 3.4;
const DITCH_BANK = "#8f8a68",
  DITCH_FLOOR = "#5f5a44";

/** Whether `ring` is one of `outlines`, vertex for vertex (a style outwork saved among the castle's pieces). */
export function isLegacyOutworkPiece(ring: readonly Point[], outlines: readonly Point[][]): boolean {
  return outlines.some(
    outline =>
      outline.length === ring.length && ring.every(p => outline.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.05))
  );
}
