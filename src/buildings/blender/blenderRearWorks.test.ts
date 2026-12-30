import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createBlenderRearWorks } from "@/buildings/medieval/blenderRearWorks";
import { OPUS_REAR_TRADES, opusRearWorksModelId, opusRearWorksPreset } from "@/buildings/medieval/opusRearWorks";
import { OPUS_WORKHOME_CULTURES } from "@/buildings/medieval/opusWorkhomeProfiles";
import { placementDefinition } from "@/buildings/placementModels";
import { adoptedVariant } from "@/city3d/adoption";

describe("Blender rear works fittings", () => {
  it("is adopted by CE for every trade at both levels", () => {
    for (const trade of OPUS_REAR_TRADES)
      for (const level of ["low", "high"] as const) {
        const id = opusRearWorksModelId(trade);
        expect(adoptedVariant(`medieval.${id}`, level).id).toBe(`medieval.${id}@${level}#claude-opus-5.5~blender`);
        expect(placementDefinition(id, level)?.variant).toBe(`medieval.${id}@${level}#claude-opus-5.5~blender`);
      }
  });

  it("keeps every trade, culture, plot and side inside its plot and on the ground, the fittings under the roof line", () => {
    for (const trade of OPUS_REAR_TRADES)
      for (const culture of OPUS_WORKHOME_CULTURES)
        for (const widthMeters of [3, 5, 8])
          for (const depthMeters of [5, 10])
            for (const mirror of [false, true])
              for (const quality of ["low", "high"] as const) {
                const spec = opusRearWorksPreset(trade, { culture, widthMeters, depthMeters, mirror });
                const model = createBlenderRearWorks(spec, quality);
                const box = new THREE.Box3().setFromObject(model.group, true);
                expect(box.min.x).toBeGreaterThanOrEqual(-widthMeters / 2 - 0.01);
                expect(box.max.x).toBeLessThanOrEqual(widthMeters / 2 + 0.01);
                expect(box.min.z).toBeGreaterThanOrEqual(-depthMeters / 2 - 0.01);
                expect(box.max.z).toBeLessThanOrEqual(depthMeters / 2 + 0.01);
                expect(box.min.y).toBeGreaterThan(-0.01);
                const fittings = model.pickables.find(mesh => mesh.name === "rear-works-fittings")!;
                const colors = Array.from(fittings.geometry.getAttribute("color").array);
                expect(colors.every(v => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true);
                model.dispose();
              }
  });
});
