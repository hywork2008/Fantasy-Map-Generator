import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { TreeSpecies } from "@/buildings/landscape/trees";
import { type ForestDensity, standTree, trunkTest } from "@/city-editor/generators/forestStand";
import { treeSeason } from "@/city3d/treeSeason";
import { createForestFloor } from "./forestFloor";
import { forestFloorLook, forestFloorPlain } from "./forestFloorLook";
import { EDGE_REACH, type FloorItem, floorItems, forestEdgeMap } from "./forestFloorPlan";

const square = (low: number, high: number): [number, number][] => [
  [low, low],
  [high, low],
  [high, high],
  [low, high]
];
const WOOD: TreeSpecies[] = ["european_beech", "european_beech", "pedunculate_oak", "garden_parkland"];
const at = (month: number, latitude = 45) => treeSeason(undefined, "descriptor", { latitude, month });

describe("the look of the forest floor", () => {
  it("takes the crowns' colours of the month: green in July, copper in November, bare in January", () => {
    const [july, november, january] = [7, 11, 1].map(month => forestFloorLook(WOOD, at(month)));
    expect(july.crowns.every(({ state, colour }) => state === "leaf" && colour[1] > colour[0])).toBe(true);
    const beech = november.crowns.find(({ species }) => species === "european_beech")!;
    expect([beech.state, beech.share]).toEqual(["autumn", 0.5]);
    expect(beech.colour[0]).toBeGreaterThan(beech.colour[1] * 1.5);
    expect(november.autumn).toBe(1);
    expect(january.bare).toBe(1);
    const plain = forestFloorPlain(november)!;
    expect(plain.r).toBeGreaterThan(plain.g);
  });

  it("follows the climate, not the calendar: in the south the leaves turn half a year later", () => {
    expect(forestFloorLook(WOOD, at(11, -45)).autumn).toBe(0);
    expect(forestFloorLook(WOOD, at(5, -45)).autumn).toBe(1);
  });

  it("lays needles under conifers all year, little under trees of dry country, and has no colour without trees", () => {
    const spruce = forestFloorLook(["norway_spruce"], at(1));
    expect(spruce.ground.needles).toBe(1);
    expect(spruce.crowns[0].state).toBe("leaf");
    expect(forestFloorLook(["saxaul"], at(7)).ground.dry).toBe(1);
    expect(forestFloorPlain(forestFloorLook([], at(7)))).toBeUndefined();
  });
});

describe("where the forest floor lies", () => {
  const center: [number, number] = [500, -300],
    move = (ring: [number, number][]) => ring.map(([x, y]): [number, number] => [x + center[0], y + center[1]]),
    map = forestEdgeMap([{ outer: move(square(-80, 80)), holes: [move(square(-20, 20)).reverse()] }], center, 256),
    inside = (x: number, y: number) => map.at(center[0] + x, center[1] + y);

  it("gives the metres to the nearest edge, negative outside and in clearings", () => {
    expect(inside(50, 1)).toBeCloseTo(EDGE_REACH, 0);
    expect(Math.abs(inside(74, 1) - 6)).toBeLessThan(1.5);
    expect(Math.abs(inside(86, 1) + 6)).toBeLessThan(1.5);
    expect(Math.abs(inside(1, 14) + 6)).toBeLessThan(1.5);
    expect(inside(500, 0)).toBe(-EDGE_REACH);
  });

  it("keeps what lies on it inside the wood, the same every time, with more plants the more light comes in", () => {
    const look = forestFloorLook(WOOD, at(7)),
      all = (density: ForestDensity) => {
        const items: FloorItem[] = [];
        for (let ix = 12; ix < 19; ix++)
          for (let iy = -13; iy < -6; iy++) items.push(...floorItems(7, ix, iy, map.at, density, look));
        return items;
      },
      dense = all("dense"),
      sparse = all("sparse"),
      count = (items: FloorItem[], kind: RegExp) => items.filter(({ piece }) => kind.test(piece)).length;
    expect(all("dense")).toEqual(dense);
    for (const { x, y, size } of [...dense, ...sparse]) expect(map.at(x, y)).toBeGreaterThan(size);
    expect(count(sparse, /fern|shrub|grass/)).toBeGreaterThan(count(dense, /fern|shrub|grass/));
    expect(count(dense, /rock/)).toBeGreaterThan(count(sparse, /rock/));
  });

  it("takes away only what would stand in a trunk", () => {
    const look = forestFloorLook(WOOD, at(7)),
      deep = () => EDGE_REACH,
      lay = (trunk?: ReturnType<typeof trunkTest>) =>
        [0, 1, 2, 3].flatMap(ix => [0, 1, 2, 3].flatMap(iy => floorItems(7, ix, iy, deep, "standard", look, trunk))),
      all = lay(),
      kept = lay(trunkTest("wood", "standard"));
    expect(kept.length).toBeLessThan(all.length);
    expect(all).toEqual(expect.arrayContaining(kept));
    for (const { x, y, size, piece } of kept) {
      if (!piece.startsWith("rock")) continue;
      for (let gx = Math.floor(x / 8) - 1; gx <= Math.floor(x / 8) + 1; gx++)
        for (let gy = Math.floor(y / 8) - 1; gy <= Math.floor(y / 8) + 1; gy++) {
          const tree = standTree("wood", "standard", gx, gy);
          if (tree) expect(Math.hypot(tree.point[0] - x, tree.point[1] - y)).toBeGreaterThan(size / 2);
        }
    }
  });
});

it("leaves the ground as it is while no renderer can draw its pictures", () => {
  const floor = createForestFloor({
      regions: [{ outer: square(-40, 40), holes: [] }],
      density: "standard",
      species: WOOD,
      season: at(7),
      seed: "plain",
      center: [0, 0],
      extentMeters: 128
    }),
    material = new THREE.MeshLambertMaterial(),
    ground = new THREE.Mesh(new THREE.PlaneGeometry(), material);
  floor.cover([ground], true);
  expect(floor.update(new THREE.PerspectiveCamera())).toEqual({ changed: false, pending: false });
  expect(floor.drawn).toBe(false);
  expect(ground.material).toBe(material);
  floor.dispose();
  ground.geometry.dispose();
  material.dispose();
});
