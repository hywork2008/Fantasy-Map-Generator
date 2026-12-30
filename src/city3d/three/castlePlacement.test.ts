import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { CastleKitInput, KitPoint } from "@/buildings/fortresses/castleKit";
import { fortFacilityPart } from "@/buildings/fortresses/fortFacilityManifest";
import { castleCurtainGeometry } from "./castleCurtain";
import { type CastlePartPlacement, placeCastle } from "./castlePlacement";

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

  it("leaves a timber castle to the kit", () => {
    const input = castle({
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
    });
    const { parts, curtains, rest } = placeCastle(input);
    expect(parts).toEqual([]);
    expect(curtains).toEqual([]);
    expect([rest.walls, rest.gates, rest.towers]).toEqual([input.walls, input.gates, input.towers]);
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
    const { geometries, loops } = castleCurtainGeometry(
      [{ wall: { ...wall, skirtMeters: 6 }, inside: [0, 0], gates: [gate] }],
      [],
      2
    );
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
    const { geometries, doors } = castleCurtainGeometry(
      [{ wall, inside: [0, 0], gates: [{ ...gate, widthMeters: 2, postern: true }] }],
      [],
      2
    );
    expect(doors).toHaveLength(1);
    expect(at(geometries, p => Math.abs(p.x) < 0.9 && p.y < 2.3 && p.z < -28)).toBe(false);
    expect(at(geometries, p => Math.abs(p.x) <= 1 && p.y > 7.9 && p.z < -28)).toBe(true);
  });
});
