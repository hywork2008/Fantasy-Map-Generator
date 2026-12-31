import {
  SHOW_CASTLES,
  type ShowCastle,
  showCastleHeight,
  showCastleModelId,
  showCastleOf,
  showCastlePlan
} from "@/buildings/fortresses/showCastles";
import { convexHull } from "@/city-editor/generators/geom";
import type { LandmarkAsset } from "@/city-editor/types/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPlacement } from "@/city-editor/types/vector/document";

/** Centimetres, with no negative zero (a saved document has none). */
const round = (value: number) => Math.round(value * 100) / 100 + 0;

/** A show castle standing at `position` with its front turned `facingDegrees` from south (counter-clockwise). */
export function showCastlePlacement(
  castle: ShowCastle,
  id: string,
  position: Point,
  facingDegrees: number,
  origin: VectorPlacement["origin"]
): VectorPlacement {
  const angle = (facingDegrees * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle),
    place = ([x, y]: Point): Point => [round(position[0] + x * c - y * s), round(position[1] + x * s + y * c)],
    footprint = showCastlePlan(castle).map(p => ({ outer: p.outer.map(place), holes: p.holes.map(h => h.map(place)) }));
  return {
    id,
    modelId: showCastleModelId(castle.id),
    position,
    facingDegrees,
    origin,
    editPolicy: "editable",
    site: { outer: convexHull(footprint.flatMap(p => p.outer)), holes: [] },
    accesses: [],
    display: {
      kind: "landmark",
      heightMeters: round(showCastleHeight(castle)),
      footprint,
      provenance: "massing",
      note: `${castle.name}. ${castle.built}.`
    }
  };
}

let assets: LandmarkAsset[] | undefined;

/** The show castles the landmark tool offers: all but those that stand in a river. */
export function showCastleAssets(): LandmarkAsset[] {
  assets ??= SHOW_CASTLES.filter(castle => !castle.overWater).map(castle => {
    const footprint = showCastlePlan(castle),
      xs = footprint.flatMap(p => p.outer.map(q => q[0])),
      ys = footprint.flatMap(p => p.outer.map(q => q[1])),
      ring = (points: Point[]) => `M${points.map(([x, y]) => `${x} ${y}`).join("L")}Z`;
    return {
      id: showCastleModelId(castle.id),
      revision: "1",
      name: `${castle.name} Castle`,
      historicalPhase: castle.built,
      referenceSizeMeters: [round(Math.max(...xs) - Math.min(...xs)), round(Math.max(...ys) - Math.min(...ys))],
      dimensionSource: "LiDAR survey footprint and heights (reference castles); details interpretive",
      footprint,
      minimumSite: [{ outer: convexHull(footprint.flatMap(p => p.outer)), holes: [] }],
      entrances: [
        { id: "gate", point: [castle.gate[0], -castle.gate[1]], outward: [0, -1], widthMeters: 4, required: true }
      ],
      renderSvg: `<svg><path d="${footprint.map(p => [p.outer, ...p.holes].map(ring).join("")).join("")}" fill="#b9ad97" fill-rule="evenodd" stroke="#5d5548" stroke-width="0.6"/></svg>`,
      provenanceId: "fmg:show-castles"
    };
  });
  return assets;
}

/** The model id a placed landmark asset takes: a show castle's own, or the asset's. */
export const landmarkModelId = (asset: Pick<LandmarkAsset, "id" | "bvModel">) =>
  asset.bvModel?.id ?? (showCastleOf(asset.id) ? asset.id : `landmark:${asset.id}`);
