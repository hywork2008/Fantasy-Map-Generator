import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildFortressPlanOnRing } from "@/city-editor/generators/castleLayoutBuilder";
import { CASTLE_STYLE_PROFILES } from "@/city-editor/generators/castlePatterns";
import { castleAssemblyInput } from "@/city-editor/generators/vector/generation/castleAssembly";
import { fitVectorCastlePlan } from "@/city-editor/generators/vector/generation/castleCourt";
import { createCastleAssembly, createCastlePart, parapetRuns } from "./castleKit";
import { CASTLE_KIT_PARTS, CASTLE_KIT_SAMPLES } from "./castleKitSamples";

const bounds = (group: THREE.Object3D) => new THREE.Box3().setFromObject(group, true);

describe("castle kit (castle overhaul C5)", () => {
  it("draws every part alone with finite geometry", () => {
    for (const [, , , part] of CASTLE_KIT_PARTS) {
      const model = createCastlePart(part),
        box = bounds(model.group);
      expect(model.pickables.length).toBeGreaterThan(0);
      for (const v of [box.min, box.max]) expect([v.x, v.y, v.z].every(Number.isFinite)).toBe(true);
      model.dispose();
    }
  });

  it("assembles each sample castle from the meshless planner within its precinct", () => {
    for (const sample of CASTLE_KIT_SAMPLES) {
      const half = sample.side / 2,
        ring: [number, number][] = [
          [-half, -half],
          [half, -half],
          [half, half],
          [-half, half]
        ],
        gate: [number, number] = [0, -half],
        styled = buildFortressPlanOnRing(ring, gate, CASTLE_STYLE_PROFILES[sample.style]),
        plan = fitVectorCastlePlan(styled, ring, gate, { wallWidthMeters: 4.2, artillery: sample.artillery }),
        input = castleAssemblyInput(plan, ring, gate, {
          id: sample.id,
          toGround: ([x, y]) => [x, -y]
        }),
        model = createCastleAssembly(input),
        box = bounds(model.group);
      expect(input.walls.length).toBeGreaterThan(0);
      // Only a motte-and-bailey is a timber castle; the town's own wall material does not change a stone castle.
      expect(input.walls[0].material).toBe(sample.style === "motte-bailey" ? "timber" : "stone");
      // Bastions and outworks reach past the curtain, but not past a precinct twice its size.
      expect(Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z)).toBeLessThan(sample.side);
      // A concentric castle's inner curtain has its own gate besides the outer one.
      expect(input.gates).toHaveLength(sample.style === "concentric" ? 2 : 1);
      if (sample.style === "bastion-citadel") {
        expect(input.bastions).toHaveLength(4);
        // A bastioned rampart is as low as its bastions: a gun platform, not a tall curtain.
        expect(input.walls[0].heightMeters).toBeLessThanOrEqual(6);
        expect(input.bastions.every(b => b.heightMeters <= 6)).toBe(true);
      }
      model.dispose();
    }
  });

  it("leaves the parapet out where a town wall's walk joins the curtain", () => {
    const wall = { thicknessMeters: 2.9, walkOpenings: [{ at: [10, 1] as [number, number], widthMeters: 3.6 }] };
    // An opening in the middle of a stretch splits its parapet in two.
    expect(parapetRuns(0, 20, [0, 0], 1, 0, 20, wall)).toEqual([
      [0, 8.2],
      [11.8, 20]
    ]);
    // At a corner it opens the ends of both stretches that meet there.
    const corner = { thicknessMeters: 2.9, walkOpenings: [{ at: [20, 0] as [number, number], widthMeters: 3.6 }] };
    expect(parapetRuns(0, 20, [0, 0], 1, 0, 20, corner)).toEqual([[0, 18.2]]);
    expect(parapetRuns(0, 20, [20, 0], 0, 1, 20, corner)).toEqual([[1.8, 20]]);
    // An opening off the line (beyond the wall's thickness) leaves it whole.
    const far = { thicknessMeters: 2.9, walkOpenings: [{ at: [10, 5] as [number, number], widthMeters: 3.6 }] };
    expect(parapetRuns(0, 20, [0, 0], 1, 0, 20, far)).toEqual([[0, 20]]);
  });

  it("builds deeply grounded viaduct piers, drawbridges, outer barbicans and foundation skirts (Phase F3)", () => {
    const model = createCastleAssembly({
      id: "corvin-kit-test",
      inside: [0, 0],
      walls: [
        {
          line: [
            [-12, -12],
            [12, -12],
            [12, 12],
            [-12, 12]
          ],
          closed: true,
          thicknessMeters: 2.8,
          heightMeters: 10,
          material: "stone",
          skirtMeters: 6
        }
      ],
      towers: [{ kind: "drum", at: [12, -12], radiusMeters: 3.5, heightMeters: 14, skirtMeters: 7.5 }],
      bastions: [],
      buildings: [],
      gates: [
        {
          at: [0, -12],
          wallAngle: 0,
          widthMeters: 4.5,
          wallHeightMeters: 10,
          wallThicknessMeters: 2.8,
          material: "stone",
          skirtMeters: 6
        }
      ],
      outworks: [
        {
          kind: "barbican",
          outline: [
            [-4, -40],
            [4, -40],
            [4, -46],
            [-4, -46]
          ],
          passages: [
            [0, -40],
            [0, -46]
          ],
          widthMeters: 4.5,
          baseMeters: -1.5,
          skirtMeters: 5
        }
      ],
      bridges: [
        {
          kind: "viaduct",
          from: [0, -40],
          fromMeters: -1.5,
          to: [0, -17],
          toMeters: 0,
          widthMeters: 4.2,
          material: "stone",
          pierFloorMeters: -14
        },
        {
          kind: "drawbridge",
          from: [0, -17],
          fromMeters: 0,
          to: [0, -12],
          toMeters: 0,
          widthMeters: 4.2,
          material: "timber",
          pierFloorMeters: -14
        }
      ]
    });
    const box = bounds(model.group);
    expect(box.min.y).toBeLessThanOrEqual(-13.9);
    expect(model.pickables.some(m => m.name === "curtain-skirt")).toBe(true);
    expect(model.pickables.some(m => m.name === "tower-skirt")).toBe(true);
    expect(model.pickables.some(m => m.name === "viaduct-pier")).toBe(true);
    expect(model.pickables.some(m => m.name === "drawbridge-deck")).toBe(true);
    expect(model.pickables.some(m => m.name === "drawbridge-chain")).toBe(true);
    model.dispose();
  });

  it("draws an inner ward's way up too steep for a ramp as a flight of solid steps (Phase F2)", () => {
    const model = createCastleAssembly({
      id: "stair-kit-test",
      inside: [0, 0],
      walls: [],
      towers: [],
      bastions: [],
      buildings: [],
      gates: [],
      outworks: [],
      bridges: [
        { kind: "stair", from: [0, 0], fromMeters: 0, to: [0, 12], toMeters: 6, widthMeters: 4.5, material: "stone" }
      ]
    });
    const steps = model.pickables.filter(m => m.name === "stair-step");
    // About a 16 cm riser each, the top step at the head's level.
    expect(steps.length).toBeGreaterThanOrEqual(30);
    expect(steps.length).toBeLessThanOrEqual(45);
    expect(model.pickables.some(m => m.name === "ramp-deck")).toBe(false);
    expect(bounds(model.group).max.y).toBeGreaterThan(6);
    model.dispose();
  });

  it("draws fallback fort interior facility massings with foundation skirts, roofs and +Z doors (Phase F4)", () => {
    const model = createCastlePart({
      id: "fort-fallback-facilities",
      buildings: [
        {
          kind: "barracks",
          outline: [
            [-15, -5],
            [15, -5],
            [15, 6],
            [-15, 6]
          ],
          heightMeters: 13.5,
          roof: "gable",
          fortFacilityId: "fort.barracks.large",
          skirtMeters: 2.0,
          bodyColor: "#9c9284",
          roofColor: "#4e5861"
        },
        {
          kind: "chapel",
          outline: [
            [20, -4],
            [32, -4],
            [32, 3],
            [20, 3]
          ],
          heightMeters: 12.5,
          roof: "gable",
          fortFacilityId: "fort.chapel",
          skirtMeters: 2.0,
          bodyColor: "#aba496",
          roofColor: "#4e5861"
        },
        {
          kind: "service",
          outline: [
            [-28, -3],
            [-23, -3],
            [-23, 2],
            [-28, 2]
          ],
          heightMeters: 4.5,
          roof: "well",
          fortFacilityId: "fort.well-cistern",
          skirtMeters: 2.0,
          bodyColor: "#7f7b74",
          roofColor: "#6e4c36"
        }
      ]
    });
    const box = bounds(model.group);
    expect(box.min.y).toBeLessThanOrEqual(-1.95);
    expect(model.pickables.some(m => m.name === "fort-skirt")).toBe(true);
    expect(model.pickables.some(m => m.name === "fort-door")).toBe(true);
    expect(model.pickables.some(m => m.name === "chapel-spire")).toBe(true);
    expect(model.pickables.some(m => m.name === "well-curb")).toBe(true);
    expect(model.pickables.some(m => m.name === "well-roof")).toBe(true);
    model.dispose();
  });
});
