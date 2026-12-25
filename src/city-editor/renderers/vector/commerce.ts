import type { VectorCommerceWorks } from "@/city-editor/types/vector/commerce";
import type { VectorRenderSurface } from "./renderDataTypes";

const COLOR: Record<string, string> = {
  livestockPen: "#c9b98e",
  granary: "#c8a96b",
  warehouse: "#b9a585"
};
/** A granary or a covered market stands as a building; a pen is ground. */
const HEIGHT: Record<string, number> = { granary: 9, warehouse: 6 };

/** The cargo gate works of a town with approach commerce (P9f-2) and a port's quay warehouses (P9g-2) as ground or
 * massing. */
export function vectorCommerceSurfaces(works: VectorCommerceWorks): VectorRenderSurface[] {
  return [
    ...(works.warehouses ?? []).map(
      (w): VectorRenderSurface => ({
        id: w.id,
        kind: "feature",
        featureKind: "commerce",
        pieceRole: `warehouse-${w.layout}`,
        polygons: [{ outer: w.footprint, holes: [] }],
        color: "#b39a76",
        elevationMeters: 0,
        heightMeters: w.storeys * 3.6
      })
    ),
    ...works.yards.map(
      (y): VectorRenderSurface => ({
        id: y.id,
        kind: "feature",
        featureKind: "commerce",
        pieceRole: y.form,
        polygons: [{ outer: y.polygon, holes: [] }],
        color: COLOR[y.form] ?? "#b9a585",
        elevationMeters: HEIGHT[y.form] ? 0 : 0.03,
        heightMeters: HEIGHT[y.form] ?? 0
      })
    )
  ];
}
