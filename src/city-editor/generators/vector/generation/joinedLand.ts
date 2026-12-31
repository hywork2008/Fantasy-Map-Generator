import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { regionBoolean, type VectorPolygon } from "@/city-editor/generators/vector/geometry/regions";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";

const PINCH_METERS = 0.02;
/** Half the side of the square laid over a corner where the town's outline meets itself, try by try. */
const JOIN_HALF_METERS = [0.6, 1, 1.6, 2.4] as const;

/** Land whose outline meets itself at a corner two blocks share is joined there, over a square metre or so: a site
 * keeps simple outlines. A square can meet another edge in its turn, so it is tried again, a little wider. */
export function joinedLand(land: VectorPolygon[]): VectorPolygon[] {
  /** Whether a corner of a hole lies on the outline round it: blocks of a grid meet so, corner to corner. */
  const meetsOutline = (p: VectorPolygon, q: Point) =>
      nearestOnPolyline(q, [...p.outer, p.outer[0]]).dist < PINCH_METERS,
    simple = (p: VectorPolygon) =>
      [p.outer, ...p.holes].every(r => simpleContour(r, true)) && !p.holes.some(h => h.some(q => meetsOutline(p, q)));
  let joined = land;
  for (const half of JOIN_HALF_METERS) {
    if (joined.every(simple)) return joined;
    const touching = joined.flatMap(p => p.holes.flatMap(h => h.filter(q => meetsOutline(p, q)))),
      pinched = joined
        .flatMap(p => [p.outer, ...p.holes])
        .flatMap(r =>
          r.filter((p, i) =>
            r.some((q, j) => {
              const b = r[(j + 1) % r.length];
              return j !== i && (j + 1) % r.length !== i && nearestOnPolyline(p, [q, b]).dist < PINCH_METERS;
            })
          )
        );
    joined = regionBoolean(
      [
        ...joined,
        ...[...pinched, ...touching].map(([x, y]) => ({
          outer: [
            [x - half, y - half],
            [x + half, y - half],
            [x + half, y + half],
            [x - half, y + half]
          ] as Point[],
          holes: []
        }))
      ],
      [],
      "union"
    );
  }
  // A gap between the blocks that still meets itself is taken into the town.
  return joined.map(p => ({
    outer: p.outer,
    holes: p.holes.filter(h => simpleContour(h, true) && !h.some(q => meetsOutline(p, q)))
  }));
}
