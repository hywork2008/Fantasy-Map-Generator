import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { CastleKitInput, KitPoint } from "@/buildings/fortresses/castleKit";
import { fortFacilityPart } from "@/buildings/fortresses/fortFacilityManifest";
import { pointInRing } from "@/buildings/geometry";
import { addBastion } from "./castleBastions";
import { castleCurtainGeometry } from "./castleCurtain";
import { type CastlePartPlacement, placeCastle } from "./castlePlacement";
import { addCastleBridge, CastleSolids } from "./castleSolids";

const castle = (input: Partial<CastleKitInput>): CastleKitInput => ({
  id: "test",
  inside: [0, 0],
  walls: [],
  towers: [],
  bastions: [],
  buildings: [],
  gates: [],
  outworks: [],
  ...input
});
const bounds = ({ part, matrix }: CastlePartPlacement) => {
  const { min, max } = fortFacilityPart(part)!.bounds;
  return new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)).applyMatrix4(matrix);
};
const front = ({ matrix }: CastlePartPlacement) => new THREE.Vector3(0, 0, 1).transformDirection(matrix);
const square = (half: number): KitPoint[] => [
  [-half, -half],
  [half, -half],
  [half, half],
  [-half, half]
];

describe("a castle's Blender-built parts", () => {
  it.each([7, 9, 14, 18, 21.3])("stacks a %s m tower without a gap from below its skirt to its walk", height => {
    const { parts, rest } = placeCastle(
        castle({
          towers: [{ kind: "drum", at: [30, 0], radiusMeters: 5, heightMeters: height, baseMeters: 3, skirtMeters: 14 }]
        })
      ),
      boxes = parts.map(bounds).sort((a, b) => a.min.y - b.min.y);
    expect(rest.towers).toEqual([]);
    expect(boxes[0].min.y).toBeLessThanOrEqual(3 - 14 + 1e-6);
    let reached = boxes[0].max.y;
    for (const box of boxes) {
      expect(box.min.y).toBeLessThanOrEqual(reached + 1e-6);
      reached = Math.max(reached, box.max.y);
    }
    const head = parts.at(-1)!;
    expect(new THREE.Vector3().setFromMatrixPosition(head.matrix).y).toBeCloseTo(3 + height);
    expect(front(head).x).toBeCloseTo(1);
  });

  it("gives an artillery tower its gun platform", () => {
    const { parts } = placeCastle(castle({ towers: [{ kind: "gun", at: [30, 0], radiusMeters: 6, heightMeters: 9 }] }));
    expect(parts.at(-1)!.part).toBe("fort.drum-tower.head-gun");
  });

  it("raises a gatehouse over its wall, its front to the field", () => {
    const { parts } = placeCastle(
      castle({
        walls: [{ line: square(30), closed: true, thicknessMeters: 2.9, heightMeters: 12, material: "stone" }],
        gates: [
          {
            at: [0, -30],
            wallAngle: 0,
            widthMeters: 4.5,
            wallHeightMeters: 12,
            wallThicknessMeters: 2.9,
            material: "stone"
          }
        ]
      })
    );
    expect(parts.map(p => p.part)).toEqual([
      "fort.gatehouse.passage",
      "fort.gatehouse.storey",
      "fort.gatehouse.storey",
      "fort.gatehouse.storey",
      "fort.gatehouse.head"
    ]);
    for (const part of parts) expect(front(part).z).toBeCloseTo(-1);
    expect(parts.at(-1)!.matrix.elements[13]).toBeCloseTo(16);
  });

  it("sets a building on its outline facing its door side, and a curtain range bay by bay", () => {
    const { parts, footings, rest } = placeCastle(
      castle({
        buildings: [
          {
            kind: "barracks",
            fortFacilityId: "fort.curtain-barracks.module",
            outline: [
              [-12, 10],
              [12, 10],
              [12, 16],
              [-12, 16]
            ],
            heightMeters: 11.5,
            roof: "lean-to",
            skirtMeters: 5
          },
          { kind: "keep", outline: square(8), heightMeters: 24, roof: "battlements" }
        ]
      })
    );
    expect(parts.map(p => p.part)).toEqual(Array(3).fill("fort.curtain-barracks.module-3"));
    expect(parts.map(p => Math.round(p.matrix.elements[12])).sort((a, b) => a - b)).toEqual([-8, 0, 8]);
    for (const part of parts) expect(front(part).z).toBeCloseTo(1);
    expect(footings).toHaveLength(1);
    // A keep of no catalogue size stays the kit's.
    expect(rest.buildings).toHaveLength(1);
  });

  it("turns a style's buildings to the court, and shrinks them whole", () => {
    const { parts } = placeCastle(
      castle({
        buildings: [
          {
            kind: "hall",
            modelPart: "castle.great-hall",
            // 0.7 of the hall's plan, its first side toward the curtain or the court alike.
            outline: [
              [-8.4, 26.15],
              [8.4, 26.15],
              [8.4, 33.85],
              [-8.4, 33.85]
            ],
            heightMeters: 12,
            roof: "gable"
          },
          {
            kind: "service",
            modelPart: "fort.curtain-barracks.module",
            outline: [
              [-9, -40],
              [9, -40],
              [9, -34],
              [-9, -34]
            ],
            heightMeters: 7,
            roof: "lean-to",
            highSide: [0, -42]
          }
        ]
      })
    );
    expect(parts.map(p => p.part)).toEqual(["castle.great-hall", ...Array(2).fill("fort.curtain-barracks.module")]);
    expect(front(parts[0]).z).toBeCloseTo(-1);
    expect(
      new THREE.Vector3()
        .setFromMatrixScale(parts[0].matrix)
        .toArray()
        .map(v => Math.round(v * 100))
    ).toEqual([70, 70, 70]);
    for (const part of parts.slice(1)) expect(front(part).z).toBeCloseTo(1);
  });

  it("draws a timber castle in the town walls' timber works", () => {
    const { parts, curtains, rest } = placeCastle(
      castle({
        walls: [{ line: square(20), closed: true, thicknessMeters: 0.6, heightMeters: 4, material: "timber" }],
        gates: [
          {
            at: [0, -20],
            wallAngle: 0,
            widthMeters: 4,
            wallHeightMeters: 4,
            wallThicknessMeters: 0.6,
            material: "timber"
          }
        ],
        towers: [{ kind: "watch", at: [20, 20], radiusMeters: 2, heightMeters: 10 }]
      })
    );
    expect(parts.map(p => p.part)).toEqual(["timber-towered.gate-tower", "timber-towered.watchtower"]);
    expect(front(parts[0]).z).toBeCloseTo(-1);
    expect(curtains).toHaveLength(1);
    expect([rest.walls, rest.gates, rest.towers]).toEqual([[], [], []]);
  });
});

describe("a castle's swept curtains", () => {
  const at = (geometries: THREE.BufferGeometry[], test: (p: THREE.Vector3) => boolean) =>
    geometries.some(g => {
      const p = g.getAttribute("position");
      return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i)).some(test);
    });
  const wall = { line: square(30), closed: true, thicknessMeters: 2.9, heightMeters: 8, material: "stone" as const };
  const gate = {
    at: [0, -30] as KitPoint,
    wallAngle: 0,
    widthMeters: 4.5,
    wallHeightMeters: 8,
    wallThicknessMeters: 2.9,
    material: "stone" as const
  };

  it("keeps the gate's passage open and carries the masonry down to the skirt", () => {
    const { solids, loops } = castleCurtainGeometry(
      [{ wall: { ...wall, skirtMeters: 6 }, inside: [0, 0], gates: [gate] }],
      []
    );
    const geometries = [...solids.byMaterial.values()].flat();
    expect(at(geometries, p => Math.abs(p.x) < 2.2 && p.y > 0.1 && p.z < -28)).toBe(false);
    expect(at(geometries, p => p.y < -5.9)).toBe(true);
    // Merlons stand on the field side.
    expect(at(geometries, p => p.y > 9.5 && Math.max(Math.abs(p.x), Math.abs(p.z)) > 31)).toBe(true);
    expect(at(geometries, p => p.y > 9.5 && Math.max(Math.abs(p.x), Math.abs(p.z)) < 30)).toBe(false);
    for (const loop of loops) {
      const p = new THREE.Vector3().setFromMatrixPosition(loop.matrix);
      expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeCloseTo(31.45);
    }
  });

  it("closes the wall again over a postern", () => {
    const { solids } = castleCurtainGeometry(
      [{ wall, inside: [0, 0], gates: [{ ...gate, widthMeters: 2, postern: true }] }],
      []
    );
    const geometries = [...solids.byMaterial.values()].flat();
    expect(at(solids.byMaterial.get("timber")!, p => Math.abs(p.x) <= 1.01 && p.y < 2.5)).toBe(true);
    expect(at(solids.byMaterial.get("masonry")!, p => Math.abs(p.x) < 0.9 && p.y < 2.3 && p.z < -28)).toBe(false);
    expect(at(geometries, p => Math.abs(p.x) <= 1 && p.y > 7.9 && p.z < -28)).toBe(true);
  });
});

describe("a castle's bastions and bridges", () => {
  const heights = (geometries: THREE.BufferGeometry[]) => {
    const box = new THREE.Box3();
    for (const g of geometries)
      box.union(new THREE.Box3().setFromBufferAttribute(g.getAttribute("position") as THREE.BufferAttribute));
    return box;
  };

  it("raises a bastion's scarp round its plan, its guns on the terreplein looking out", () => {
    const solids = new CastleSolids(),
      parts: CastlePartPlacement[] = [],
      outline: KitPoint[] = [
        [0, 30],
        [16, 14],
        [9, 0],
        [-9, 0],
        [-16, 14]
      ];
    addBastion(solids, parts, { outline, heightMeters: 6, skirtMeters: 2 });
    const box = heights([...solids.byMaterial.values()].flat());
    expect(box.min.y).toBeCloseTo(-2);
    expect(box.max.y).toBeGreaterThan(7);
    expect(box.max.z).toBeLessThan(32.5);
    const guns = parts.filter(p => p.part === "castle.cannon");
    expect(guns.length).toBeGreaterThanOrEqual(4);
    for (const gun of guns) {
      const p = new THREE.Vector3().setFromMatrixPosition(gun.matrix);
      expect(pointInRing([p.x, p.z], outline as [number, number][])).toBe(true);
      expect(front(gun).dot(new THREE.Vector3(p.x, 0, p.z - 12))).toBeGreaterThan(0);
    }
  });

  it.each(["ramp", "stair", "viaduct", "stone-arch"] as const)("builds a %s from its foot to its head", kind => {
    const solids = new CastleSolids();
    addCastleBridge(solids, {
      kind,
      material: "stone",
      from: [0, 0],
      fromMeters: 0,
      to: [20, 0],
      toMeters: 5,
      widthMeters: 4,
      pierFloorMeters: -8
    });
    const geometries = [...solids.byMaterial.values()].flat(),
      box = heights(geometries);
    expect(box.max.y).toBeLessThan(6.5);
    expect(box.max.y).toBeGreaterThan(5);
    expect(box.min.y).toBeCloseTo(kind === "ramp" || kind === "stair" ? -0.5 : -8);
    for (const g of geometries) expect(Array.from(g.getAttribute("position").array).every(Number.isFinite)).toBe(true);
  });
});

describe("a Japanese castle", () => {
  const input = castle({
    works: "shiro",
    walls: [
      { line: square(30), closed: true, thicknessMeters: 2.9, heightMeters: 5, material: "stone", skirtMeters: 2 }
    ],
    gates: [
      { at: [0, -30], wallAngle: 0, widthMeters: 4.5, wallHeightMeters: 5, wallThicknessMeters: 2.9, material: "stone" }
    ],
    towers: [{ kind: "square", at: [30, 30], radiusMeters: 4.4, heightMeters: 14, skirtMeters: 3 }]
  });

  it("stands its turret and gate gallery on the wall's head", () => {
    const { parts, stoneBases } = placeCastle(input),
      foot = (id: string) => parts.find(p => p.part === id)!.matrix.elements[13];
    expect(parts.map(p => p.part)).toEqual(["shiro.gate-passage", "shiro.gate-yagura", "shiro.corner-yagura"]);
    expect(foot("shiro.gate-yagura")).toBeCloseTo(5);
    expect(foot("shiro.corner-yagura")).toBeCloseTo(5);
    expect(stoneBases).toMatchObject([{ baseMeters: 0, heightMeters: 5, skirtMeters: 3 }]);
    // Square to the walls, with its front to the field.
    const n = front(parts[2]);
    expect(Math.max(n.x, n.z)).toBeCloseTo(1);
  });

  it("sweeps a rampart that spreads to its foot, under a tiled wall open at the gate", () => {
    const { solids, loops } = castleCurtainGeometry(placeCastle(input).curtains, input.towers),
      reach = (material: string) => {
        const box = new THREE.Box3();
        for (const g of solids.byMaterial.get(material)!)
          box.union(new THREE.Box3().setFromBufferAttribute(g.getAttribute("position") as THREE.BufferAttribute));
        return box;
      },
      stone = reach("ishigaki"),
      tiles = reach("kawara");
    expect(stone.min.y).toBeCloseTo(-2.05);
    expect(stone.max.x).toBeGreaterThan(30 + 1.45 + 1.7);
    expect(tiles.max.y).toBeGreaterThan(7);
    expect(tiles.max.x).toBeLessThan(32);
    for (const material of ["ishigaki", "shikkui", "kawara"])
      for (const g of solids.byMaterial.get(material)!) {
        const p = g.getAttribute("position");
        for (let i = 0; i < p.count; i++) {
          expect(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))).toBe(true);
          // It ends inside the gate's abutments, which start 2.7 m from the middle of the road.
          if (p.getZ(i) < -27) expect(Math.abs(p.getX(i))).toBeGreaterThan(2.7);
        }
      }
    expect(loops.length).toBeGreaterThan(80);
  });

  it("lets a gate court's light gate take the place of the turret gate, which stands within", () => {
    const { parts, curtains } = placeCastle({
      ...input,
      gateCourt: {
        centre: [3, -23],
        walls: [
          {
            line: [
              [-6, -30],
              [-6, -16.6],
              [11, -16.6],
              [11, -30]
            ],
            closed: false,
            thicknessMeters: 2.9,
            heightMeters: 5,
            material: "stone"
          }
        ],
        gates: [
          { ...input.gates[0], front: [0, -1], light: true },
          { ...input.gates[0], at: [11, -23], front: [-1, 0] }
        ]
      }
    });
    expect(parts.map(p => p.part).slice(0, 3)).toEqual(["shiro.koraimon", "shiro.gate-passage", "shiro.gate-yagura"]);
    expect(front(parts[0]).z).toBeCloseTo(-1);
    expect(front(parts[1]).x).toBeCloseTo(-1);
    // Its walls' loopholes look in on the court.
    const { loops } = castleCurtainGeometry(curtains.slice(1), []);
    expect(loops.length).toBeGreaterThan(5);
    for (const loop of loops) {
      const p = new THREE.Vector3().setFromMatrixPosition(loop.matrix);
      expect(front(loop).dot(new THREE.Vector3(3 - p.x, 0, -23 - p.z))).toBeGreaterThan(0);
    }
  });

  it("fills a barrack's plan with row houses, and turns a keep's door from its neighbours", () => {
    const rect = (x: number, z: number, w: number, d: number): KitPoint[] => [
        [x - w / 2, z - d / 2],
        [x + w / 2, z - d / 2],
        [x + w / 2, z + d / 2],
        [x - w / 2, z + d / 2]
      ],
      { parts } = placeCastle(
        castle({
          works: "shiro",
          buildings: [
            {
              kind: "barracks",
              fortFacilityId: "fort.barracks.large",
              modelPart: "shiro.nagaya",
              outline: rect(0, 60, 30, 11),
              heightMeters: 13.5,
              roof: "gable"
            },
            {
              kind: "keep",
              modelPart: "shiro.tenshu",
              outline: rect(0, -30, 16, 16),
              heightMeters: 24,
              roof: "battlements"
            },
            { kind: "service", modelPart: "shiro.kura", outline: rect(0, -17, 6, 4.5), heightMeters: 9, roof: "gable" }
          ]
        })
      );
    expect(parts.filter(p => p.part === "shiro.nagaya")).toHaveLength(4);
    // The storehouse stands on the side toward the castle's middle.
    expect(front(parts.find(p => p.part === "shiro.tenshu")!).z).toBeLessThan(0.5);
  });
});
