import { expect, it } from "vitest";
import { nearestOnPolyline, pointInPolygon } from "@/city-editor/generators/geom";
import { PARISH_CHURCH_PREFIX } from "@/city-editor/generators/vector/generation/parishChurches";
import type { Point } from "@/city-editor/types/primitives";
import { churchyardTrees, monasteryTrees } from "./precinctTrees";
import type { TownFlora } from "./townFlora";

const box = (x: number, y: number): Point[] => [
  [-x, -y],
  [x, -y],
  [x, y],
  [-x, y]
];
const flora: TownFlora = {
  garden: () => "european_pear",
  orchard: () => "domestic_apple",
  churchyard: () => "sacred_yew",
  open: () => "european_beech"
};
const id = `${PARISH_CHURCH_PREFIX}0`;
const town = (seed: string): Parameters<typeof churchyardTrees>[0] & Parameters<typeof monasteryTrees>[0] =>
  ({
    recipe: { seed },
    placements: { church: { site: { outer: box(11, 5.3) } } },
    environment: {
      features: {
        [id]: { id, boundary: { outer: box(16, 13.3) }, entrance: [0, -13.3], placementIds: ["church"] },
        "feature:civic-church": { id: "feature:civic-church", boundary: { outer: box(40, 40) }, placementIds: [] }
      },
      monasteries: { house: { id: "house", trees: [{ at: [50, 50], radius: 1.7 }] } }
    }
  }) as never;

it("plants a parish churchyard, a yew first, clear of the church, the way to it and the street", () => {
  for (const seed of ["a", "b", "c", "d"]) {
    const trees = churchyardTrees(town(seed), flora),
      yard = box(16, 13.3),
      church = box(11, 5.3);
    expect(trees.length).toBeGreaterThan(2);
    expect(trees[0].species).toBe("sacred_yew");
    for (const { point, ownerId } of trees) {
      expect(ownerId).toBe(id);
      expect(pointInPolygon(point, yard) && !pointInPolygon(point, church)).toBe(true);
      expect(nearestOnPolyline(point, [...church, church[0]]).dist).toBeGreaterThan(2.7);
      expect(
        nearestOnPolyline(point, [
          [0, -13.3],
          [0, 0]
        ]).dist
      ).toBeGreaterThan(2.3);
    }
    expect(churchyardTrees(town(seed), flora)).toEqual(trees);
  }
});

it("stands a religious house's orchard trees where its plan sets them", () => {
  const [tree, ...rest] = monasteryTrees(town("a"), flora);
  expect(rest).toEqual([]);
  expect(tree).toMatchObject({ ownerId: "house", point: [50, 50], radiusMeters: 1.7, species: "domestic_apple" });
});
