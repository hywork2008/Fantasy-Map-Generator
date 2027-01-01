import { nearestOnPolyline, pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { japaneseHeadTemple } from "@/city-editor/generators/japaneseFacilities";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { distance, nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorBlock } from "@/city-editor/types/vector/generation";
import type { TownPatch } from "./townPatches";

/** Blocks nearest the centre of which the temple takes the squarest whole one. */
const CHOICES = 6;

/**
 * The temple a temple town grew round, on a whole block by its centre (docs/plan/ce-meshless-japanese-plot-patterns.md
 * §5.6): Tondabayashi's Koshoji. Without a whole block free of roads the town has none. Mutates the document.
 */
export function raiseHeadTemple(
  doc: VectorCityDocument,
  patches: readonly TownPatch[],
  blocks: readonly VectorBlock[]
): void {
  const hub = doc.site!.center,
    temple = japaneseHeadTemple(),
    [width, depth] = temple.site,
    ground = patches
      .map(patch => ({
        patch,
        block: blocks
          .filter(b => pointInPolygon(polygonCentroid(b.outer), patch.ring))
          .sort((a, b) => b.areaMeters2 - a.areaMeters2)[0]
      }))
      .filter(({ block }) => block && !block.holes.length && block.outer.length <= 8)
      .map(({ patch, block }) => {
        // The block's long side is the street the temple faces.
        const [a, b] = patch.ring
            .map((p, i): [Point, Point] => [p, patch.ring[(i + 1) % patch.ring.length]])
            .sort((x, y) => distance(y[0], y[1]) - distance(x[0], x[1]))[0],
          length = distance(a, b),
          u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
        return { block, u, centre: polygonCentroid(block.outer) };
      })
      .sort((a, b) => distance(a.centre, hub) - distance(b.centre, hub));
  const box = (c: Point, u: Point, w: number, d: number): Point[] =>
    [
      [-w, -d],
      [w, -d],
      [w, d],
      [-w, d]
    ].map(([x, y]): Point => [c[0] + (u[0] * x - u[1] * y) / 2, c[1] + (u[1] * x + u[0] * y) / 2]);
  const found = ground
      .slice(0, CHOICES * 3)
      .find(({ block, u, centre }) => box(centre, u, width, depth).every(p => pointInPolygon(p, block.outer))),
    road = Object.values(doc.paths).find(p => p.role === "road");
  if (!found || !road) return;
  const { block, u, centre } = found,
    near = Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => {
        const anchor = nearestRoadAnchor(p, centre);
        return { anchor, at: evaluateAnchor(p, anchor) };
      })
      .sort((a, b) => distance(a.at, centre) - distance(b.at, centre))[0],
    boundary = { outer: block.outer, holes: [] as Point[][] },
    entrance = nearestOnPolyline(near.at, [...block.outer, block.outer[0]]).point,
    side = (near.at[0] - centre[0]) * -u[1] + (near.at[1] - centre[1]) * u[0] >= 0 ? 1 : -1,
    hall = { outer: box(centre, u, ...temple.size), holes: [] as Point[][] },
    featureId = "feature:civic-church",
    id = "civic:church";
  doc.environment ??= { features: {}, hidden: [] };
  doc.environment.features[featureId] = {
    id: featureId,
    kind: "temple",
    boundary,
    access: near.anchor,
    entrance,
    connector: [entrance, near.at],
    pathIds: [],
    placementIds: [id],
    pieces: [],
    settings: { density: 0, heightMeters: 8, activity: "closed", culture: "timber", moatWidthMeters: 0 },
    editPolicy: "editable"
  };
  doc.placements[id] = {
    id,
    modelId: temple.id,
    position: centre,
    // Its front, +Y at 0 degrees, toward the street.
    facingDegrees: ((((Math.atan2(u[1], u[0]) * 180) / Math.PI + (side > 0 ? 0 : 180)) % 360) + 360) % 360,
    origin: "manual",
    editPolicy: "editable",
    site: hall,
    accesses: [near.anchor],
    appearance: { quality: "low" },
    display: {
      kind: "landmark",
      footprint: [hall],
      provenance: "copied",
      note: "The temple a Japanese temple town grew round; excluded from residential capacity.",
      dwellings: 0
    }
  };
}
