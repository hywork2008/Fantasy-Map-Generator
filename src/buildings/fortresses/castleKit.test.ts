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
});
