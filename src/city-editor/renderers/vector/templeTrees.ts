import { japaneseTownPart } from "@/buildings/japanese/japaneseTownManifest";
import type { TreeSpecies } from "@/buildings/landscape/treeSpecies";
import { nearestOnPolyline, pointInPolygon, polygonArea } from "@/city-editor/generators/geom";
import { japaneseFacilityKind } from "@/city-editor/generators/japaneseFacilities";
import { makeRng } from "@/city-editor/generators/prng";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorLandscapeTree } from "@/city-editor/types/vector/landscape";
import type { JapaneseWorkshop } from "./japaneseHouses";
import type { VectorRenderSurface } from "./renderDataTypes";
import { rectDistance } from "./shrinePrecincts";
import { townTree } from "./townFlora";

/** Ground for each tree of a temple's precinct, and the most of one. Hypotheses, as the shares are. */
const TREE_GROUND_M2 = 80;
const MOST_TREES = 26;
const TRIES = 20;
/** How far a trunk keeps from the wall, from the eaves of a hall, and from the way in. */
const WALL_METERS = 2.2;
const EAVES_METERS = 3.6;
const WAY_METERS = 3;
const LEAST_RADIUS_METERS = 1.5;
/** Pines first, with the cherry, the zelkova and the ginkgo temples planted; no cedars, whose models read as firs. */
const KINDS: readonly (readonly [TreeSpecies, number])[] = [
  ["scots_pine", 0.5],
  ["edo_higan_cherry", 0.68],
  ["japanese_zelkova", 0.84],
  ["ginkgo", 1]
];
/** Small pieces a crown may overhang. */
const LOW_PIECES: ReadonlySet<string> = new Set(["jp.precinct-wall", "jp.lantern"]);

/** The trees within the walls of a town's temples, whose middle court stays open before the hall. */
export function templeTrees(
  doc: Pick<VectorCityDocument, "placements">,
  workshops: ReadonlyMap<string, JapaneseWorkshop> | undefined
): VectorLandscapeTree[] {
  return [...(workshops ?? [])].flatMap(([id, { model, precinct = [], ground: whole }]) => {
    const placement = doc.placements[id];
    if (!model || !japaneseFacilityKind(placement.modelId)?.includes("temple")) return [];
    const ground = whole ?? placement.site.outer,
      edge = [...ground, ground[0]],
      pieces = precinct.map(piece => piece.model),
      halls = [model, ...pieces.filter(p => !LOW_PIECES.has(p.part))],
      gate = pieces.find(p => p.part === "jp.gate"),
      way = gate && [gate.center, model.center],
      rng = makeRng(`${id}:precinct-trees`),
      xs = ground.map(p => p[0]),
      ys = ground.map(p => p[1]),
      [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)],
      count = Math.min(MOST_TREES, Math.round(Math.abs(polygonArea([...ground])) / TREE_GROUND_M2)),
      trees: VectorLandscapeTree[] = [];
    for (let k = 0; k < count * TRIES && trees.length < count; k++) {
      const point: Point = [rng.range(x0, x1), rng.range(y0, y1)],
        [size, kind, turn] = [rng(), rng(), rng()];
      if (!pointInPolygon(point, [...ground]) || (way && nearestOnPolyline(point, way).dist < WAY_METERS)) continue;
      const inside = nearestOnPolyline(point, edge).dist,
        hall = Math.min(...halls.map(h => rectDistance(point, h)));
      if (inside < WALL_METERS || hall < EAVES_METERS) continue;
      const radius = Math.min(1.8 + size * 1.8, inside, hall - 1.4);
      if (
        radius < LEAST_RADIUS_METERS ||
        trees.some(t => Math.hypot(t.point[0] - point[0], t.point[1] - point[1]) < (t.radiusMeters + radius) * 0.95)
      )
        continue;
      trees.push(
        townTree(`${id}~tree${trees.length}`, id, point, radius, KINDS.find(([, share]) => kind < share)![0], turn)
      );
    }
    return trees;
  });
}

/** The plans of temples' privies and of the halls beside a great temple's main one, which the 3D view draws from their
 * precincts' pieces. */
export function templeHallPlans(workshops: ReadonlyMap<string, JapaneseWorkshop> | undefined): VectorRenderSurface[] {
  return [...(workshops ?? [])].flatMap(([id, { precinct = [], ground }]) =>
    precinct
      .filter(({ model }) => isPlanned(model.part, !!ground))
      .map(({ model: { part, center, angle, scale } }, i) => {
        const [width, , depth] = japaneseTownPart(part)!.size,
          [c, s] = [Math.cos(angle), Math.sin(angle)],
          [w, d] = [(width * scale[0]) / 2, (depth * scale[2]) / 2];
        return {
          id: `${id}~hall${i}`,
          kind: "feature" as const,
          featureKind: "temple" as const,
          pieceRole: "precinct-hall",
          polygons: [
            {
              outer: [
                [-w, -d],
                [w, -d],
                [w, d],
                [-w, d]
              ].map(([x, y]): Point => [center[0] + x * c - y * s, center[1] + x * s + y * c]),
              holes: []
            }
          ],
          color: "#99816b",
          heightMeters: 0,
          elevationMeters: 0.06,
          hidden3d: true as const
        };
      })
  );
}
const HALL_KINDS: ReadonlySet<string> = new Set(["temple", "manor"]);
const PRIVY_KINDS: ReadonlySet<string> = new Set(["tosu", "privy"]);
/** Whether a plan shows a piece of a precinct: its privy, and a great temple's other halls. */
const isPlanned = (part: string, great: boolean): boolean => {
  const kind = japaneseTownPart(part)?.kind ?? "";
  return PRIVY_KINDS.has(kind) || (great && HALL_KINDS.has(kind));
};
