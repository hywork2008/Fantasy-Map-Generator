import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { models } from "@/buildings/medieval/49-market-guild-hallsModels";
import { ENCLOSED_GUILD_TRADES } from "@/buildings/medieval/enclosedGuildTrades";
import { MARKET_GUILD_HALL as HALL } from "@/buildings/medieval/marketGuildHall";
import { placementDefinition } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";
import footprints from "../placementFootprints.json";

const LEVELS = ["low", "high"] as const;
const blenderId = (id: string, level: string) => `medieval.${id}@${level}#claude-opus-5.5~blender`;

/** Vertices of the model inside a box [x0, y0, z0]..[x1, y1, z1]. */
function inside(position: THREE.BufferAttribute, lo: number[], hi: number[]) {
  let n = 0;
  for (let i = 0; i < position.count; i++) {
    const p = [position.getX(i), position.getY(i), position.getZ(i)];
    if (p.every((v, k) => v > lo[k] && v < hi[k])) n++;
  }
  return n;
}

describe("Blender market-side guildhall", () => {
  it.each(ENCLOSED_GUILD_TRADES.map(t => t.id))(
    "%s: adopted by CE on the saved plan, its doors and stair clear",
    role => {
      const id = `trade-hall.guild-market-arcade.${role}`;
      for (const level of LEVELS) {
        expect(adoptedVariant(`medieval.${id}`, level).id).toBe(blenderId(id, level));
        expect(placementDefinition(id, level)?.variant).toBe(blenderId(id, level));
        const model = models
          .find(m => m.id === id)!
          .variants!.find(v => v.id === blenderId(id, level))!
          .create();
        const box = new THREE.Box3().setFromObject(model.group, true);
        const saved = (
          footprints as Record<string, { halfX: number; halfZ: number; centerX: number; centerZ: number }>
        )[`${id}:${level}`];
        const plan = [box.min.x, box.min.z, box.max.x, box.max.z];
        const expected = [
          saved.centerX - saved.halfX,
          saved.centerZ - saved.halfZ,
          saved.centerX + saved.halfX,
          saved.centerZ + saved.halfZ
        ];
        for (const [i, v] of plan.entries()) expect(Math.abs(v - expected[i])).toBeLessThan(0.01);
        expect(box.min.y).toBeCloseTo(0, 3);
        expect(box.max.y).toBeLessThanOrEqual(HALL.envelope.max[1]);
        const position = model.pickables[0].geometry.getAttribute("position") as THREE.BufferAttribute;
        // The ground entrance in the east outer bay of the front, 2 m wide and 2.1 m high, and on into the arcade.
        const [gx, gy, gz] = HALL.main.position;
        expect(inside(position, [gx - 1, gy + 0.05, gz - 1.5], [gx + 1, gy + 2.1, gz + 1])).toBe(0);
        // The stair: clear above the treads from the arcade piers to the parapet, foot to landing, and the upper door.
        const { centerX } = HALL.stair;
        for (let k = 0; k < 17; k++) {
          const z = 3.6 - (k + 0.5) * (5.15 / 17);
          const tread = HALL.upperFloor * ((k + 1) / 18);
          expect(inside(position, [centerX - 0.5, tread + 0.05, z - 0.1], [centerX + 0.7, tread + 2.0, z + 0.1])).toBe(
            0
          );
        }
        const [ux, uy, uz] = HALL.upper.position;
        expect(inside(position, [ux - 0.5, uy + 0.05, uz - 0.5], [ux + 0.7, uy + 2.05, uz + 0.5])).toBe(0);
        model.dispose();
      }
    }
  );
});
