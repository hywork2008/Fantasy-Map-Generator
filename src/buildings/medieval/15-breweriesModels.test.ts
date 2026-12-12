import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { models } from "./15-breweriesModels";

describe.each(models)("$id", definition => {
  it("keeps the copper shelter and its equipment clear of the main hall roof", () => {
    const model = definition.create();
    try {
      // The Low brewery is assembled from parts (breweryParts.ts): the hall, and the shelter with its equipment.
      const part = (role: string) => model.group.getObjectByName(`${definition.id}-${role}-low`);
      const hall = part("hall");
      const shelterParts = ["shelter", "heating-unit", "mash-tun"].map(part);
      expect(hall).toBeDefined();
      for (const shelterPart of shelterParts) expect(shelterPart).toBeDefined();
      model.group.updateMatrixWorld(true);
      const hallBounds = new THREE.Box3().setFromObject(hall!, true);
      const shelterBounds = new THREE.Box3();
      for (const shelterPart of shelterParts) shelterBounds.expandByObject(shelterPart!, true);
      expect(shelterBounds.min.x - hallBounds.max.x).toBeGreaterThan(0.5);
    } finally {
      model.dispose();
    }
  });
});
