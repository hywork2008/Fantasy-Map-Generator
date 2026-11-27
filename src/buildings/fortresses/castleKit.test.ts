import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildFortressPlanOnRing } from "../../city-editor/generators/castleLayoutBuilder";
import { CASTLE_STYLE_PROFILES } from "../../city-editor/generators/castlePatterns";
import { castleAssemblyInput } from "../../city-editor/generators/vector/generation/castleAssembly";
import { fitVectorCastlePlan } from "../../city-editor/generators/vector/generation/castleCourt";
import { createCastleAssembly, createCastlePart } from "./castleKit";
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
});
