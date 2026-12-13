import { shrinkPolygon } from "@/city-editor/generators/geom";
import type { FortGateWorks } from "@/city-editor/generators/vector/generation/castleAssembly";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorRenderSurface } from "./renderData";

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

/** Whether `ring` is one of `outlines`, vertex for vertex (a style outwork saved among the castle's pieces). */
export function isLegacyOutworkPiece(ring: readonly Point[], outlines: readonly Point[][]): boolean {
  return outlines.some(
    outline =>
      outline.length === ring.length && ring.every(p => outline.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.05))
  );
}
