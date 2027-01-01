import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { TOWN_MOAT_ID } from "@/city-editor/generators/vector/generation/townMoatIds";
import { offsetSimpleRing, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { bandBeside, SOGAMAE_BANK_METERS, sogamaeStretches } from "@/city-editor/generators/vector/sogamaeGround";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorRenderSurface } from "./renderDataTypes";

/** The bank stands between these distances inside the moat's edge, this high: a hypothesis, as the sources give the
 * moats alone (docs/plan/ce-meshless-japanese-plot-patterns.md §5.2). */
const BANK_METERS = { from: 0.4, to: 3, height: 1.2 };

/** The earth bank along the inside of a Japanese village's moat, open where its lanes leave. */
export function villageMoatBank(doc: VectorCityDocument): VectorRenderSurface[] {
  const moat = doc.paths[TOWN_MOAT_ID];
  if (doc.urban?.settings.plotFabric !== "jp-moated-village" || !moat) return [];
  const line = samplePath(moat).map(s => s.point),
    ring = line.slice(0, -1),
    half = Math.max(moat.width.leftMeters, moat.width.rightMeters),
    outer = offsetSimpleRing(ring, -half - BANK_METERS.from),
    inner = offsetSimpleRing(ring, -half - BANK_METERS.to);
  if (!outer || !inner) return [];
  const polygons = regionBoolean(
    [{ outer, holes: [] }],
    [
      { outer: inner, holes: [] },
      ...Object.values(doc.paths)
        .filter(p => p.role === "road")
        .map(pathSurface)
    ],
    "difference",
    false
  );
  return polygons.length
    ? [
        {
          id: `${TOWN_MOAT_ID}~bank`,
          kind: "feature",
          featureKind: "burgage",
          pieceRole: "moat-bank",
          polygons,
          color: "#8f9365",
          heightMeters: BANK_METERS.height,
          elevationMeters: 0.02
        }
      ]
    : [];
}

/** The bank along the inside of a town's sogamae, and the posts of a wicket gate (kido) either side of each road that
 * leaves through it (docs/plan/ce-meshless-japanese-plot-patterns.md §5.8). */
const KIDO_POST_METERS = 0.9;
const KIDO_HEIGHT_METERS = 3.4;

export function sogamaeBank(doc: VectorCityDocument): VectorRenderSurface[] {
  const lines = sogamaeStretches(doc).map(({ id, line, halfWidth: half }) => ({ id, line, half }));
  if (!lines.length) return [];
  const roads = Object.values(doc.paths).filter(p => p.role === "road"),
    surfaces: VectorRenderSurface[] = [],
    piece = (id: string, polygons: VectorPolygon[], color: string, heightMeters: number) => {
      if (polygons.length)
        surfaces.push({
          id,
          kind: "feature",
          featureKind: "burgage",
          pieceRole: "moat-bank",
          polygons,
          color,
          heightMeters,
          elevationMeters: 0.02
        });
    };
  const waters = allVectorWater(doc),
    cut = [...waters, ...roads.map(pathSurface)];
  for (const { id, line, half } of lines)
    piece(
      `${id}~bank`,
      regionBoolean(
        // The town lies on the line's left.
        [{ outer: bandBeside(line, half + SOGAMAE_BANK_METERS.from, half + SOGAMAE_BANK_METERS.to), holes: [] }],
        cut,
        "difference",
        false
      ),
      "#8f9365",
      SOGAMAE_BANK_METERS.height
    );
  // A road leaves between the ends of two stretches: a post stands on either side of it, in the bank's line.
  const ends = lines.flatMap(({ line, half }) =>
    [[...line].reverse(), line].map((l, i) => ({ l, half, last: i === 1 }))
  );
  for (const road of roads.filter(r => !r.id.startsWith("auto-street:"))) {
    const points = samplePath(road).map(s => s.point),
      reach = Math.max(road.width.leftMeters, road.width.rightMeters);
    ends.forEach(({ l, half, last }, i) => {
      const end = l.at(-1)!,
        near = nearestOnPolyline(end, points);
      if (near.dist > reach + half + KIDO_REACH_METERS) return;
      const [a, b] = [l.at(-2)!, end],
        n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
        side = last ? 1 : -1,
        inward: Point = [(-(b[1] - a[1]) / n) * side, ((b[0] - a[0]) / n) * side],
        away = near.dist || 1,
        out = reach + KIDO_POST_METERS,
        at: Point = [
          near.point[0] + ((end[0] - near.point[0]) / away) * out + inward[0] * (half + 2.2),
          near.point[1] + ((end[1] - near.point[1]) / away) * out + inward[1] * (half + 2.2)
        ],
        h = KIDO_POST_METERS / 2;
      piece(
        `sogamae-kido:${road.id}:${i}`,
        [
          {
            outer: [
              [at[0] - h, at[1] - h],
              [at[0] + h, at[1] - h],
              [at[0] + h, at[1] + h],
              [at[0] - h, at[1] + h]
            ],
            holes: []
          }
        ],
        "#6b5138",
        KIDO_HEIGHT_METERS
      );
    });
  }
  return surfaces;
}
const KIDO_REACH_METERS = 8;
