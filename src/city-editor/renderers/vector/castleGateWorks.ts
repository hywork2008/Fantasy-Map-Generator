import { shrinkPolygon } from "@/city-editor/generators/geom";
import type { FortGateWorks } from "@/city-editor/generators/vector/generation/castleAssembly";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import type { CastleGateCourt } from "@/city-editor/generators/vector/generation/castleMasugata";
import type { CastleOutpostWorks } from "@/city-editor/generators/vector/generation/castleOutpostWorks";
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

/** Whether `ring` is one of `outlines`, vertex for vertex (a style outwork saved among the castle's pieces). */
export function isLegacyOutworkPiece(ring: readonly Point[], outlines: readonly Point[][]): boolean {
  return outlines.some(
    outline =>
      outline.length === ring.length && ring.every(p => outline.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.05))
  );
}
