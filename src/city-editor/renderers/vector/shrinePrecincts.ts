import { japaneseTownPart } from "@/buildings/japanese/japaneseTownManifest";
import type { TreeSpecies } from "@/buildings/landscape/treeSpecies";
import { nearestOnPolyline, pointInPolygon, polygonArea } from "@/city-editor/generators/geom";
import { japaneseFacilityKind } from "@/city-editor/generators/japaneseFacilities";
import { makeRng } from "@/city-editor/generators/prng";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorLandscapeTree } from "@/city-editor/types/vector/landscape";
import type { JapaneseWorkshop } from "./japaneseHouses";
import { isShrine, type JapaneseModel } from "./japaneseModels";

/** A shrine as the map draws it (docs/plan/ce-meshless-japanese-shrines.md): what stands in its ground, and its grove. */
export interface ShrinePrecinct {
  id: string;
  ground: readonly Point[];
  sanctuary: JapaneseModel;
  pieces: readonly JapaneseModel[];
  trees: VectorLandscapeTree[];
}

/** Ground for each tree, the most trees of one grove, and how far apart they stand. */
const TREE_GROUND_M2 = 34;
const MOST_TREES = 30;
const APART_METERS = 4;
/** How far a trunk keeps from the edge, and its crown may reach over it. */
const EDGE_METERS = 1.4;
const OVERHANG_METERS = 1.2;
const HALL_CLEAR_METERS = 2.2;
/** Half the width of the way from the torii to the halls. */
const WAY_METERS = 2.6;
/**
 * Pines above all: the groves of the sixteenth-century screens of Kyoto have them, and the evergreen broadleaved grove
 * is a later growth (Ogura). No cedars: the conical ones modelled read as firs from afar. The shares are hypotheses.
 */
const GROVE: readonly (readonly [TreeSpecies, number])[] = [
  ["scots_pine", 0.62],
  ["japanese_zelkova", 0.82],
  ["oriental_evergreen", 1]
];

/** From a point to the ground a model stands on. */
export const rectDistance = (p: Point, { part, center, angle, scale }: JapaneseModel): number => {
  const [width, , depth] = japaneseTownPart(part)!.size,
    dx = p[0] - center[0],
    dy = p[1] - center[1],
    // The model's x runs along (cos, sin) in the plan, its front along (sin, -cos).
    s = Math.abs(dx * Math.cos(angle) + dy * Math.sin(angle)) - (width * scale[0]) / 2,
    t = Math.abs(dx * Math.sin(angle) - dy * Math.cos(angle)) - (depth * scale[2]) / 2;
  return Math.hypot(Math.max(0, s), Math.max(0, t));
};

/** The trees round a shrine's halls, clear of its way in. */
function grove(
  id: string,
  ground: readonly Point[],
  sanctuary: JapaneseModel,
  pieces: readonly JapaneseModel[]
): VectorLandscapeTree[] {
  const rng = makeRng(`${id}:grove`),
    edge = [...ground, ground[0]],
    halls = [sanctuary, ...pieces.filter(p => p.part === "jp.worship-hall")],
    torii = pieces.find(p => p.part === "jp.torii"),
    way = torii && [torii.center, sanctuary.center],
    xs = ground.map(p => p[0]),
    ys = ground.map(p => p[1]),
    [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)],
    count = Math.min(MOST_TREES, Math.round(Math.abs(polygonArea([...ground])) / TREE_GROUND_M2)),
    trees: VectorLandscapeTree[] = [];
  for (let k = 0; k < count * 12 && trees.length < count; k++) {
    const point: Point = [x0 + (x1 - x0) * rng(), y0 + (y1 - y0) * rng()],
      [size, kind, turn] = [rng(), rng(), rng()];
    if (!pointInPolygon(point, [...ground])) continue;
    const inside = nearestOnPolyline(point, edge).dist,
      radiusMeters = Math.min(2 + size * 1.8, inside + OVERHANG_METERS);
    if (
      inside < EDGE_METERS ||
      halls.some(hall => rectDistance(point, hall) < HALL_CLEAR_METERS) ||
      (way && nearestOnPolyline(point, way).dist < WAY_METERS) ||
      trees.some(t => Math.hypot(t.point[0] - point[0], t.point[1] - point[1]) < APART_METERS)
    )
      continue;
    trees.push({
      id: `${id}~grove${k}`,
      ownerId: id,
      point,
      radiusMeters,
      heightMeters: 6 + size * 6,
      angleRadians: turn * Math.PI * 2,
      species: GROVE.find(([, share]) => kind < share)![0]
    });
  }
  return trees;
}

/** The shrines of a town whose buildings take the Japanese models. */
export function shrinePrecincts(
  doc: Pick<VectorCityDocument, "placements">,
  workshops: ReadonlyMap<string, JapaneseWorkshop> | undefined
): ShrinePrecinct[] {
  return [...(workshops ?? [])].flatMap(([id, { model, precinct = [] }]) => {
    const placement = doc.placements[id];
    if (!model || !isShrine(japaneseFacilityKind(placement.modelId))) return [];
    const ground = placement.site.outer,
      pieces = precinct.map(piece => piece.model);
    return [{ id, ground, sanctuary: model, pieces, trees: grove(id, ground, model, pieces) }];
  });
}
