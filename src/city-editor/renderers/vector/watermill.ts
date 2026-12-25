import { corridor } from "@/city-editor/generators/parcelGeometry";
import type { VectorWatermill } from "@/city-editor/types/vector/watermill";
import type { VectorRenderSurface } from "./renderDataTypes";

/** Watermills (P9g-4) as the mesh editor draws them in plan: the millhouse, its wheel in the race and its weir. */
export function vectorWatermillSurfaces(mills: readonly VectorWatermill[]): VectorRenderSurface[] {
  return mills.flatMap(m => {
    const w = m.wheel,
      along: [number, number] = [Math.cos(w.angleRad), Math.sin(w.angleRad)],
      wheel = corridor(
        [w.center[0] - along[0] * w.radius, w.center[1] - along[1] * w.radius],
        [w.center[0] + along[0] * w.radius, w.center[1] + along[1] * w.radius],
        w.width
      );
    const surface = (
      id: string,
      pieceRole: string,
      outer: VectorRenderSurface["polygons"][number]["outer"],
      color: string,
      elevationMeters: number,
      heightMeters: number
    ): VectorRenderSurface => ({
      id,
      kind: "feature",
      featureKind: "watermill",
      pieceRole,
      polygons: [{ outer, holes: [] }],
      color,
      elevationMeters,
      heightMeters
    });
    return [
      surface(m.id, "millhouse", m.millhousePolygon, "#b9a585", 0, 7),
      surface(`${m.id}:wheel`, "mill-wheel", wheel, "#6b5236", 0, w.radius * 2),
      ...(m.weir
        ? [
            surface(
              `${m.id}:weir`,
              "mill-weir",
              corridor(m.weir.points[0], m.weir.points[1], m.weir.crestWidth),
              "#a59c8a",
              0.05,
              0
            )
          ]
        : [])
    ];
  });
}
