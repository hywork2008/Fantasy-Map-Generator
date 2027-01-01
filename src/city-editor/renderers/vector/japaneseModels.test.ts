import { describe, expect, it } from "vitest";
import { japaneseTownPart } from "@/buildings/japanese/japaneseTownManifest";
import { pointInPolygon } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPlacement } from "@/city-editor/types/vector/document";
import { type JapaneseModel, japaneseFacilityModels, japaneseHouseModel } from "./japaneseModels";
import { shrinePrecincts } from "./shrinePrecincts";

/** A rectangle round `center`, its width along `angle`, and the middle of the side it faces. */
function lot([x, y]: Point, width: number, depth: number, angle: number) {
  const u: Point = [Math.cos(angle), Math.sin(angle)],
    at = (s: number, t: number): Point => [x + u[0] * s - u[1] * t, y + u[1] * s + u[0] * t];
  return {
    ring: [at(-width / 2, -depth / 2), at(width / 2, -depth / 2), at(width / 2, depth / 2), at(-width / 2, depth / 2)],
    door: at(0, depth / 2),
    front: [-u[1], u[0]] as Point,
    at
  };
}
/** Where a model's front (+z) points in the plan. */
const facing = ({ angle }: JapaneseModel): Point => [Math.sin(angle), -Math.cos(angle)];
const size = ({ part, scale }: JapaneseModel) => japaneseTownPart(part)!.size.map((v, i) => v * scale[i]);

describe("the Japanese models' places (docs/plan/ce-japanese-town-models.md)", () => {
  it.each([0, 1.1, -2.4])("stands a town house on its lot, its front to the street (turn %s)", angle => {
    const { ring, door, front } = lot([20, -35], 4.5, 7.4, angle);
    // Whichever way round the ring is given.
    for (const outline of [ring, [...ring].reverse()]) {
      const model = japaneseHouseModel("jp-castle-town", {
        id: "a",
        ring: outline,
        door,
        dwellings: 1,
        partyWalls: false
      })!;
      expect(japaneseTownPart(model.part)!.kind).toBe("town-house");
      expect(model.center[0]).toBeCloseTo(20);
      expect(model.center[1]).toBeCloseTo(-35);
      expect(facing(model)[0]).toBeCloseTo(front[0]);
      expect(facing(model)[1]).toBeCloseTo(front[1]);
      const [width, , depth] = size(model);
      expect(width).toBeCloseTo(4.5);
      expect(depth).toBeCloseTo(7.4);
    }
  });

  it("takes the kind of house from the pattern, the size and who lives there", () => {
    const kind = (fabric: Parameters<typeof japaneseHouseModel>[0], w: number, d: number, dwellings = 1, row = false) =>
      japaneseTownPart(
        japaneseHouseModel(fabric, { id: "a", ...lot([0, 0], w, d, 0.3), dwellings, partyWalls: row })!.part
      )!.kind;
    expect(kind("jp-strip-town", 7, 9, 1, true)).toBe("row-house");
    expect(kind("jp-castle-town", 8, 13)).toBe("manor");
    expect(kind("jp-castle-town", 4, 6, 0)).toBe("town-shed");
    expect(kind("jp-clustered-village", 8, 4.5)).toBe("farmhouse");
    expect(kind("jp-clustered-village", 12, 7)).toBe("headman-house");
    expect(kind("jp-moated-village", 4, 3, 0)).toBe("farm-shed");
    expect(kind("jp-road-town", 6, 10)).toBe("town-house");
    expect(kind("jp-strip-town", 4.2, 10.8, 4)).toBe("long-house");
  });

  it("turns a farmhouse's long side to its yard, and leaves an odd shape to its massing", () => {
    const { ring, door } = lot([0, 0], 4.4, 8.6, 0),
      model = japaneseHouseModel("jp-clustered-village", { id: "a", ring, door, dwellings: 1, partyWalls: false })!;
    expect(Math.abs(facing(model)[0])).toBeCloseTo(1);
    expect(size(model)[0]).toBeCloseTo(8.6);
    const notched: Point[] = [
      [0, 0],
      [8, 0],
      [8, 3],
      [4, 3],
      [4, 8],
      [0, 8]
    ];
    expect(
      japaneseHouseModel("jp-strip-town", { id: "b", ring: notched, door: [2, 8], dwellings: 1, partyWalls: false })
    ).toBeUndefined();
  });

  it("walls a temple's precinct within its site, with a gate on the way in", () => {
    const site = lot([0, 0], 36, 38, 0.5),
      hall = lot(site.at(0, -6), 11.4, 11.4, 0.5),
      placement = {
        id: "urban:population-facility:hall:temple:0",
        modelId: "jp-facility:temple",
        position: [0, 0],
        facingDegrees: (0.5 * 180) / Math.PI,
        site: { outer: site.ring, holes: [] },
        building: { entrances: [{ point: hall.door, connector: [hall.door, site.at(1, 21)] }] }
      } as unknown as VectorPlacement,
      { building, precinct } = japaneseFacilityModels(placement, [hall.ring])!;
    expect(building.part).toBe("jp.temple");
    const of = (part: string) => precinct.filter(piece => piece.part === part),
      [gate] = of("jp.gate");
    expect(of("jp.precinct-wall").length).toBeGreaterThan(50);
    expect(of("jp.belfry")).toHaveLength(1);
    expect(precinct.every(piece => pointInPolygon(piece.center, site.ring))).toBe(true);
    const ahead =
      (gate.center[0] - building.center[0]) * site.front[0] + (gate.center[1] - building.center[1]) * site.front[1];
    expect(ahead).toBeGreaterThan(11);
    expect(facing(gate)[0]).toBeCloseTo(site.front[0]);
    // The hall fills a site of its own size: no precinct to lay.
    const bare = { ...placement, site: { outer: hall.ring, holes: [] } } as VectorPlacement;
    expect(japaneseFacilityModels(bare, [hall.ring])!.precinct).toEqual([]);
  });

  it("stands a pagoda beside its temple's hall, and the belfry across the way in (ce-meshless-japanese-pagodas.md)", () => {
    const site = lot([0, 0], 29, 34, 0.5),
      hall = lot(site.at(-5.7, -3.2), 11.4, 9.5, 0.5),
      tower = lot(site.at(7.45, -3.2), 8.1, 8.1, 0.5),
      placement = {
        id: "urban:population-facility:hall:temple:five-storied",
        modelId: "jp-facility:five-storied-temple",
        position: [0, 0],
        facingDegrees: (0.5 * 180) / Math.PI,
        site: { outer: site.ring, holes: [] },
        building: { entrances: [{ point: hall.door, connector: [hall.door, site.at(-5.7, 19)] }] }
      } as unknown as VectorPlacement,
      { building, precinct } = japaneseFacilityModels(placement, [hall.ring, tower.ring])!,
      of = (part: string) => precinct.filter(piece => piece.part === part),
      [pagoda] = of("jp.pagoda.five"),
      [belfry] = of("jp.belfry"),
      [gate] = of("jp.gate"),
      across = ({ center }: JapaneseModel) => center[0] * Math.cos(0.5) + center[1] * Math.sin(0.5);
    expect(building.part).toBe("jp.town-temple");
    expect(across(pagoda)).toBeCloseTo(7.45);
    expect(pagoda.angle).toBe(building.angle);
    expect(gate).toBeDefined();
    if (belfry) expect(across(belfry)).toBeLessThan(0);
  });

  it("gives a guardian shrine its torii, worship hall and a grove clear of them (ce-meshless-japanese-shrines.md)", () => {
    const shrineOn = (ring: Point[]) => {
      const site = lot([0, 0], 26, 40, 0.5),
        hall = lot(site.at(0, -8), 7.2, 6.6, 0.5),
        placement = {
          id: "urban:population-facility:hall:shrine:main",
          modelId: "jp-facility:main-shrine",
          position: [0, 0],
          facingDegrees: (0.5 * 180) / Math.PI,
          site: { outer: ring, holes: [] },
          building: { entrances: [{ point: hall.door, connector: [hall.door, site.at(0, 21)] }] }
        } as unknown as VectorPlacement,
        models = japaneseFacilityModels(placement, [hall.ring])!;
      return shrinePrecincts(
        { placements: { [placement.id]: placement } },
        new Map([
          [
            placement.id,
            {
              massing: {} as never,
              model: models.building,
              precinct: models.precinct.map(model => ({ model, elevationMeters: 0 }))
            }
          ]
        ])
      )[0];
    };
    const site = lot([0, 0], 26, 40, 0.5),
      whole = shrineOn(site.ring),
      // A bite out of a front corner leaves no rectangle to fence.
      bitten = shrineOn([site.ring[0], site.ring[1], site.at(13, -10), site.at(9, 20), site.ring[3]]);
    const count = (shrine: typeof whole, part: string) => shrine.pieces.filter(piece => piece.part === part).length;
    expect(whole.sanctuary.part).toBe("jp.main-shrine");
    expect(count(whole, "jp.shrine-fence")).toBeGreaterThan(40);
    expect(count(bitten, "jp.shrine-fence")).toBe(0);
    for (const shrine of [whole, bitten]) {
      expect(count(shrine, "jp.torii")).toBe(1);
      expect(count(shrine, "jp.worship-hall")).toBe(1);
      expect(shrine.trees.length).toBeGreaterThan(8);
      const halls = [shrine.sanctuary, ...shrine.pieces.filter(p => p.part === "jp.worship-hall")].map(
        ({ part, center }) => ({ center, half: Math.min(...[0, 2].map(i => japaneseTownPart(part)!.size[i])) / 2 })
      );
      for (const { point } of shrine.trees) {
        expect(pointInPolygon(point, [...shrine.ground])).toBe(true);
        for (const { center, half } of halls)
          expect(Math.hypot(point[0] - center[0], point[1] - center[1])).toBeGreaterThan(half + 2);
      }
    }
  });
});
