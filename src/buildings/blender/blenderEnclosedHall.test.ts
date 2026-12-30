import * as THREE from "three";
import { expect, it } from "vitest";
import { models } from "@/buildings/medieval/48-trade-guild-hallsModels";
import { ENCLOSED_GUILD_TRADES } from "@/buildings/medieval/enclosedGuildTrades";
import { adoptedVariant } from "@/city3d/adoption";

// The doors, stair and routes are checked for every edition by enclosedGuildHall.test.ts; here the saved plan.
it.each(ENCLOSED_GUILD_TRADES.map(t => t.id))("adopts the Blender enclosed %s guildhall on the earlier plan", role => {
  const family = `medieval.trade-hall.guild-enclosed.${role}`;
  for (const level of ["low", "high"] as const) {
    const id = `${family}@${level}#claude-opus-5.5~blender`;
    expect(adoptedVariant(family, level).id).toBe(id);
    const model = models
      .find(m => `medieval.${m.id}` === family)!
      .variants!.find(v => v.id === id)!
      .create();
    const box = new THREE.Box3().setFromObject(model.group, true);
    for (const [i, v] of [box.min.x, box.min.z, box.max.x, box.max.z].entries())
      expect(Math.abs(v - [-6.3, -4.36, 6.3, 4.36][i])).toBeLessThan(0.01);
    model.dispose();
  }
});
