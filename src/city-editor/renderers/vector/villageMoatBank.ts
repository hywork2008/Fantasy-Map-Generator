import { TOWN_MOAT_ID } from "@/city-editor/generators/vector/generation/townMoatIds";
import { offsetSimpleRing, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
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
