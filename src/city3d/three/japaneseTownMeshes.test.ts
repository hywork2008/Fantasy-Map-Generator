import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { createJapaneseTownModels, type JapaneseTownSite, loadJapaneseTownParts } from "./japaneseTownMeshes";

vi.mock("./fortFacilityAssets", () => ({
  loadPartFile: async (info: object) => ({
    info,
    lods: [0, 1, 2].map(() => new Map([["timber", new THREE.BoxGeometry()]])),
    materials: new Map([["timber", new THREE.MeshBasicMaterial()]])
  })
}));

it("keeps the bounds of a wide town's models near the ground, where the sky's floor and the sun are fitted", async () => {
  const sites = [-800, 800].map(
    (x, i): JapaneseTownSite => ({
      id: `${i}`,
      part: "jp.rice-rack",
      center: [x, 0],
      angle: 0.4,
      scale: [1, 1, 1],
      elevation: 0,
      shade: 1
    })
  );
  await loadJapaneseTownParts(sites);
  const models = createJapaneseTownModels(sites),
    box = new THREE.Box3().setFromObject(models.group);
  expect(box.min.x).toBeLessThan(-800);
  expect(box.max.x).toBeGreaterThan(800);
  expect(box.min.y).toBeGreaterThan(-1);
  expect(box.max.y).toBeLessThan(3);
  models.dispose();
});
