import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { models as stalls } from "@/buildings/medieval/06-market-stallsModels";
import { placementDefinition } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";
import footprints from "../placementFootprints.json";

const IDS = ["market-fish-table", "market-fish-booth"] as const;
const LEVELS = ["low", "high"] as const;
const blenderId = (id: string, level: string) => `medieval.${id}@${level}#claude-opus-5.5~blender`;
const plan = (group: THREE.Object3D) => {
  const box = new THREE.Box3().setFromObject(group, true);
  return { box, rect: [box.min.x, box.min.z, box.max.x, box.max.z] };
};

describe("Blender fish table and fish booth", () => {
  it.each(IDS)("%s is adopted by CE and keeps the plan CE has saved", id => {
    const model = stalls.find(m => m.id === id)!;
    for (const level of LEVELS) {
      expect(adoptedVariant(`medieval.${id}`, level).id).toBe(blenderId(id, level));
      expect(placementDefinition(id, level)?.variant).toBe(blenderId(id, level));
      const saved = (footprints as Record<string, { halfX: number; halfZ: number; centerX: number; centerZ: number }>)[
        `${id}:${level}`
      ];
      const expected = [
        saved.centerX - saved.halfX,
        saved.centerZ - saved.halfZ,
        saved.centerX + saved.halfX,
        saved.centerZ + saved.halfZ
      ];
      for (const activity of ["market-day", "closed"] as const) {
        if (activity === "closed" && id === "market-fish-table") continue;
        const shown = model.marketDisplay!.create(blenderId(id, level), "madder", activity, "near");
        const { box, rect } = plan(shown.group);
        for (const [i, v] of rect.entries()) expect(v).toBeCloseTo(expected[i], 2);
        expect(box.min.y).toBeCloseTo(0, 3);
        expect(shown.pickables[0].geometry.getAttribute("color")).toBeDefined();
        shown.dispose();
      }
    }
  });

  it("dyes only the cloths with the market palette", () => {
    const model = stalls.find(m => m.id === "market-fish-table")!;
    const colours = (palette: string) => {
      const shown = model.appearances!.create(blenderId("market-fish-table", "high"), palette);
      const values = Array.from(shown.pickables[0].geometry.getAttribute("color").array);
      shown.dispose();
      return values;
    };
    const ochre = colours("ochre"),
      woad = colours("woad");
    const changed = ochre.filter((v, i) => Math.abs(v - woad[i]) > 1e-6).length;
    expect(changed).toBeGreaterThan(0);
    expect(changed).toBeLessThan(ochre.length / 2);
  });

  it("shuts the booth with its own shutters", () => {
    const model = stalls.find(m => m.id === "market-fish-booth")!;
    const open = model.marketDisplay!.create(blenderId("market-fish-booth", "high"), "ochre", "market-day", "near");
    const shut = model.marketDisplay!.create(blenderId("market-fish-booth", "high"), "ochre", "closed", "near");
    expect(shut.pickables[0].geometry.getAttribute("position").count).toBeLessThan(
      open.pickables[0].geometry.getAttribute("position").count
    );
    open.dispose();
    shut.dispose();
  });
});
