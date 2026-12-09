import type { CastleKitInput, KitBuilding, KitPoint } from "@/buildings/fortresses/castleKit";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { STOCKADE_FEATURE_ID } from "./tradingPostCompound";

/** The castle kit's building for each of the court's buildings (`tradingPostCompound.ts`). */
const KIT_BUILDINGS: Record<string, KitBuilding["kind"]> = {
  factor: "residence",
  store: "service",
  bunkhouse: "barracks",
  smithy: "service",
  cooperage: "service"
};
const PALISADE_THICKNESS_METERS = 0.6;
const PALISADE_HEIGHT_METERS = 4;
const GATE_WIDTH_METERS = 5;

const centroid = (ring: Point[]): Point => [
  ring.reduce((n, p) => n + p[0], 0) / ring.length,
  ring.reduce((n, p) => n + p[1], 0) / ring.length
];

/**
 * A trading post's palisaded court as the castle kit's parts, for the 3D view
 * (docs/plan/ce-meshless-burg-group-generation.md §5.2.4, G5): a timber palisade (`KitWall` timber) with its gate on
 * the road, watch towers (`KitTower` watch) at its corners and the court's buildings, laid out again from its feature's
 * named pieces. Undefined for a document without one. `baseMeters` is the level of its court.
 */
export function vectorStockadeAssembly(
  doc: VectorCityDocument
): { input: CastleKitInput; baseMeters: number } | undefined {
  const feature = doc.environment?.features[STOCKADE_FEATURE_ID];
  if (feature?.kind !== "stockade") return undefined;
  const ground = ([x, y]: Point): KitPoint => [x, -y],
    boundary = feature.boundary.outer,
    line = offsetRing(boundary, -PALISADE_THICKNESS_METERS / 2),
    part = (id: string) => id.split(":").at(-1) ?? "",
    pieces = feature.pieces.filter(p => p.role === "structure"),
    // The gate stands where the palisade's front meets the way in.
    nearest = boundary.map((a, i) => {
      const b = boundary[(i + 1) % boundary.length],
        t = Math.max(
          0,
          Math.min(
            1,
            ((feature.entrance[0] - a[0]) * (b[0] - a[0]) + (feature.entrance[1] - a[1]) * (b[1] - a[1])) /
              ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1)
          )
        ),
        at: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      return { a, b, at, d: Math.hypot(at[0] - feature.entrance[0], at[1] - feature.entrance[1]) };
    }),
    front = nearest.reduce((x, y) => (y.d < x.d ? y : x)),
    [ga, gb] = [ground(front.a), ground(front.b)];
  const terrain = vectorTerrain(doc),
    range = terrain.relief ? terrain.groundRange(boundary) : undefined;
  return {
    baseMeters: range ? (range.low + range.high) / 2 : 0,
    input: {
      id: "stockade",
      inside: ground(centroid(boundary)),
      walls: [
        {
          line: line.map(ground),
          closed: true,
          thicknessMeters: PALISADE_THICKNESS_METERS,
          heightMeters: PALISADE_HEIGHT_METERS,
          material: "timber"
        }
      ],
      towers: pieces
        .filter(p => part(p.id) === "blockhouse")
        .map(p => ({
          kind: "watch" as const,
          at: ground(centroid(p.polygon.outer)),
          radiusMeters:
            Math.hypot(p.polygon.outer[1][0] - p.polygon.outer[0][0], p.polygon.outer[1][1] - p.polygon.outer[0][1]) /
            2,
          heightMeters: p.heightMeters
        })),
      bastions: [],
      buildings: pieces
        .filter(p => KIT_BUILDINGS[part(p.id)])
        .map(p => ({
          kind: KIT_BUILDINGS[part(p.id)],
          outline: p.polygon.outer.map(ground),
          heightMeters: p.heightMeters,
          roof: "gable" as const
        })),
      gates: [
        {
          at: ground(front.at),
          wallAngle: Math.atan2(gb[1] - ga[1], gb[0] - ga[0]),
          widthMeters: GATE_WIDTH_METERS,
          wallHeightMeters: PALISADE_HEIGHT_METERS,
          wallThicknessMeters: PALISADE_THICKNESS_METERS,
          material: "timber"
        }
      ],
      outworks: []
    }
  };
}
