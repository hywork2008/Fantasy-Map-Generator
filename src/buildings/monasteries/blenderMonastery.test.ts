import * as THREE from "three";
import { expect, it } from "vitest";
import { DEFAULT_AUTHOR } from "@/buildings/authors";
import { modelParts } from "@/buildings/modelParts";
import { MONASTERY_VARIANTS } from "@/buildings/siteVariants";
import type { Point } from "@/city-editor/types/document";
import { adoptedVariant } from "@/city3d/adoption";
import { collectModelMetrics } from "@/model-viewer/modelMetrics";
import { BLENDER_MONASTERY_AUTHOR, monasteryPartFactories, monasteryPreviewPlan } from "./friary";

const centre = (ring: Point[]): Point =>
  ring.reduce<Point>((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length], [0, 0]);

it.each(["friary", "abbey", "orthodoxMonastery"] as const)(
  "builds the %s on Blender parts with the plan's parts, in its precinct",
  kind => {
    const plan = monasteryPreviewPlan(kind);
    const saved = JSON.stringify(plan);
    for (const level of ["low", "high"] as const) {
      expect(adoptedVariant(`monastery.${kind}`, level).id).toBe(`monastery.${kind}@${level}#claude-opus-5.5~blender`);
      const factories = monasteryPartFactories(plan, 3, 3, { architectureQuality: level, architecture: "blender" });
      // The same parts as the Codex assembly, so a saved selection of parts still resolves.
      expect(factories.map(part => part.id)).toEqual(
        monasteryPartFactories(plan, 3, 3, { architectureQuality: level }).map(part => part.id)
      );
      for (const part of factories)
        expect(part.author).toBe(
          ["vegetation", "well", "garth", "yard", "garden", "cemetery", "herb-bed", "foundation"].includes(part.role)
            ? DEFAULT_AUTHOR
            : BLENDER_MONASTERY_AUTHOR
        );
      const model = MONASTERY_VARIANTS.find(v => v.id === `monastery.${kind}@${level}#claude-opus-5.5~blender`)!.create(
        plan,
        3,
        3
      );
      try {
        const bounds = new THREE.Box3().setFromObject(model.group);
        const xs = plan.precinct.map(p => p[0]),
          ys = plan.precinct.map(p => p[1]);
        expect(bounds.min.x).toBeGreaterThan(Math.min(...xs) - 0.5);
        expect(bounds.max.x).toBeLessThan(Math.max(...xs) + 0.5);
        expect(-bounds.max.z).toBeGreaterThan(Math.min(...ys) - 0.5);
        expect(-bounds.min.z).toBeLessThan(Math.max(...ys) + 0.5);
        expect(bounds.min.y).toBeGreaterThan(3 - 0.4);
        for (const mesh of model.pickables)
          expect(Array.from(mesh.geometry.getAttribute("position").array).every(Number.isFinite)).toBe(true);
        const triangles = collectModelMetrics(model.group).triangles;
        expect(triangles).toBeLessThan(level === "low" ? 10000 : 60000);
        expect(modelParts(model.group).map(part => part.id)).toEqual(factories.map(part => part.id));
        model.group.updateMatrixWorld(true);
        // The garth stays open to the sky; the walk is roofed (an Orthodox house has no cloister).
        if (plan.walk) {
          // The cloister part alone: High merges the parts' meshes into one batch.
          const walkPart = factories.find(part => part.role === "cloister")!.create();
          walkPart.group.updateMatrixWorld(true);
          const cloister = walkPart.pickables;
          const [gx, gy] = centre(plan.walk!.garth);
          const ray = new THREE.Raycaster(new THREE.Vector3(gx, 40, -gy), new THREE.Vector3(0, -1, 0), 0, 36.6);
          expect(ray.intersectObjects(cloister)).toHaveLength(0);
          const a = plan.walk!.outer[0],
            b = plan.walk!.garth[1];
          const walk: Point = [
            (a[0] + plan.walk!.outer[1][0] + plan.walk!.garth[0][0] + b[0]) / 4,
            (a[1] + plan.walk!.outer[1][1] + plan.walk!.garth[0][1] + b[1]) / 4
          ];
          ray.set(new THREE.Vector3(walk[0], 40, -walk[1]), new THREE.Vector3(0, -1, 0));
          expect(ray.intersectObjects(cloister).length).toBeGreaterThan(0);
          walkPart.dispose();
        }
        // The gatehouse passage is open at walking height, from one side to the other.
        const gatehouse = plan.buildings.find(building => building.role === "gatehouse")!;
        const [px, py] = centre(gatehouse.polygon),
          g0 = gatehouse.polygon[0],
          g1 = gatehouse.polygon[1];
        const normal = new THREE.Vector3(-(g1[1] - g0[1]), 0, -(g1[0] - g0[0])).normalize();
        const target = new THREE.Vector3(px, 4, -py);
        const through = new THREE.Raycaster(target.clone().addScaledVector(normal, 6), normal.clone().negate(), 0, 12);
        expect(through.intersectObjects(model.pickables)).toHaveLength(0);
      } finally {
        model.dispose();
      }
    }
    expect(JSON.stringify(plan)).toBe(saved);
  }
);

it("builds the Orthodox monastery's drum and onion dome, and every other faith's house under its own crown", () => {
  const plan = monasteryPreviewPlan("orthodoxMonastery");
  expect(adoptedVariant("monastery.orthodoxMonastery", "low").id).toBe(
    "monastery.orthodoxMonastery@low#claude-opus-5.5~blender"
  );
  const factories = monasteryPartFactories(plan, 0, 0, { architecture: "blender" });
  const dome = factories.find(part => part.role === "dome")!;
  expect(dome.author).toBe(BLENDER_MONASTERY_AUTHOR);
  const model = dome.create();
  const bounds = new THREE.Box3().setFromObject(model.group);
  // The drum rises from inside the roofs to the crown; the onion and its cross stand over the church's ridge.
  expect(bounds.max.y).toBeGreaterThan(12);
  model.dispose();
  // A house of another faith on the Orthodox plan is built too, under its faith's crown and with its own tower.
  for (const profile of ["classical", "protestant", "folk", "islamic", "dharmic", "eastAsian"] as const) {
    const house = { ...plan, profile };
    const parts = monasteryPartFactories(house, 0, 0, { architecture: "blender" });
    const built = parts.filter(part => !["vegetation", "well", "yard", "foundation"].includes(part.role));
    expect(built.every(part => part.author === BLENDER_MONASTERY_AUTHOR)).toBe(true);
    const crown = parts.find(part => part.role === "dome")!.create();
    const tower = parts.find(part => part.role === "bell-tower")!.create();
    try {
      const crownTop = new THREE.Box3().setFromObject(crown.group).max.y,
        towerTop = new THREE.Box3().setFromObject(tower.group).max.y;
      // Every crown stands over the church's ridge; a minaret rises highest, a pagoda over a plain tower.
      expect(crownTop).toBeGreaterThan(10);
      expect(towerTop).toBeGreaterThan(
        profile === "islamic" ? 16 : profile === "dharmic" || profile === "eastAsian" ? 10 : 9
      );
    } finally {
      crown.dispose();
      tower.dispose();
    }
  }
});

it.each(["friary", "abbey"] as const)("closes the %s's walls where two ranges overlap at a corner", kind => {
  const plan = monasteryPreviewPlan(kind);
  const factories = monasteryPartFactories(plan, 0, 0, { architecture: "blender", architectureQuality: "high" });
  const ranges = plan.buildings.flatMap((b, i) => (b.role === "range" ? [i] : []));
  const box = (i: number) => {
    const xs = plan.buildings[i].polygon.map(p => p[0]),
      ys = plan.buildings[i].polygon.map(p => p[1]);
    return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  };
  const inside = (p: Point) =>
    plan.buildings.some(b => {
      const [x0, x1, y0, y1] = [
        Math.min(...b.polygon.map(q => q[0])),
        Math.max(...b.polygon.map(q => q[0])),
        Math.min(...b.polygon.map(q => q[1])),
        Math.max(...b.polygon.map(q => q[1]))
      ];
      return p[0] > x0 && p[0] < x1 && p[1] > y0 && p[1] < y1;
    });
  let checked = 0;
  for (const i of ranges)
    for (const j of ranges) {
      if (j <= i) continue;
      const a = box(i),
        b = box(j);
      const x0 = Math.max(a[0], b[0]),
        x1 = Math.min(a[1], b[1]),
        y0 = Math.max(a[2], b[2]),
        y1 = Math.min(a[3], b[3]);
      if (x1 - x0 < 1 || y1 - y0 < 1) continue;
      // The overlap's outer sides: a ray from outside the house towards its middle must meet a wall on the side.
      const cx = (x0 + x1) / 2,
        cy = (y0 + y1) / 2;
      for (const [px, py, dx, dy, edge] of [
        [x0 - 2, cy, 1, 0, x0],
        [x1 + 2, cy, -1, 0, x1],
        [cx, y0 - 2, 0, 1, y0],
        [cx, y1 + 2, 0, -1, y1]
      ] as const) {
        if (inside([px, py])) continue;
        const parts = factories
          .filter(part => part.id.endsWith(`building:${i}`) || part.id.endsWith(`building:${j}`))
          .map(part => part.create());
        const ray = new THREE.Raycaster(new THREE.Vector3(px, 2, -py), new THREE.Vector3(dx, 0, -dy), 0, 2.2);
        const hits = parts.flatMap(part => {
          part.group.updateMatrixWorld(true);
          return ray.intersectObjects(part.pickables);
        });
        expect(hits.length, `${kind} ranges ${i}/${j} at ${edge}`).toBeGreaterThan(0);
        for (const part of parts) part.dispose();
        checked++;
      }
    }
  expect(checked).toBeGreaterThan(0);
});
