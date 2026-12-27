import { pointInPolygon } from "@/city-editor/generators/geom";
import { isRiverBridge } from "@/city-editor/generators/vector/geometry/network";
import { regionContains } from "@/city-editor/generators/vector/geometry/regions";
import { sampledWidth, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { RiverShores } from "@/city3d/three/shoreMap";
import type { RoadRibbon } from "@/utils/roadSurface";
import { drawnBridge } from "./bridgeSpan";
import type { DrawnTerrain } from "./finishedGround";
import type { VectorRenderSurface } from "./renderDataTypes";
import { bankStyle, planRiverBanks } from "./riverBankPlan";

/** On level ground the water lies this far under the land (`WATER_Y`). */
const FLAT_WATER_METERS = 1;

export const isFort = (doc: VectorCityDocument) => doc.context.settlementGroup === "fort";

/** The banks of the drawn rivers, by what stands beside them. */
export function vectorRiverShores({
  doc,
  terrain,
  groundAt,
  roads,
  surfaces,
  frame
}: {
  doc: VectorCityDocument;
  terrain: DrawnTerrain;
  groundAt: (p: Point) => number;
  roads: readonly RoadRibbon[];
  surfaces: readonly VectorRenderSurface[];
  frame: VectorPolygon;
}): RiverShores | undefined {
  const paths = Object.values(doc.paths).filter(p => p.role === "river");
  if (!paths.length) return undefined;
  const waters = vectorWaterSurfaces(doc),
    others = [...waters].map(([id, polygon]) => ({ id, contains: regionContains(polygon) })),
    harbor = doc.environment?.harbor,
    quays = harbor ? [...harbor.spaces, ...harbor.piers].map(s => s.polygon.outer) : [],
    walls = Object.values(doc.paths).filter(p => p.role === "wall"),
    runs = planRiverBanks({
      rivers: paths.map(path => {
        const samples = samplePath(path);
        return {
          id: path.id,
          centerline: samples.map(s => s.point),
          halfWidths: sampledWidth(path, samples).map(w => (w.left + w.right) / 2)
        };
      }),
      fort: isFort(doc),
      waterLevelAt: p => (terrain.hasRelief ? (terrain.waterAt(p) ?? groundAt(p)) : -FLAT_WATER_METERS),
      groundAt: p => (terrain.hasRelief ? groundAt(p) : 0),
      roads: roads.map(r => ({ line: r.centerline as readonly Point[], half: r.widthMeters / 2 })),
      buildings: [
        ...surfaces.flatMap(s => (s.kind === "building" ? s.polygons.map(p => p.outer) : [])),
        ...walls.map(w => samplePath(w).map(s => s.point))
      ],
      bridges: Object.values(doc.connections.bridges)
        .filter(isRiverBridge)
        .map(b => {
          const { from, to } = drawnBridge(doc, b, waters),
            { leftMeters, rightMeters } = doc.paths[b.roadPathId].width;
          return { from, to, half: Math.max(leftMeters, rightMeters) };
        }),
      excluded: (p, riverId) =>
        !pointInPolygon(p, frame.outer) ||
        others.some(w => w.id !== riverId && w.contains(p)) ||
        (terrain.hasRelief ? terrain.nearQuay(p) : quays.some(q => pointInPolygon(p, q)))
    });
  return runs.length ? { runs, style: bankStyle(doc.context.historicalPeriod) } : undefined;
}
