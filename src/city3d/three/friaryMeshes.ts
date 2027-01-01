import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type ModelPart, type ModelPartRange, modelParts } from "@/buildings/modelParts";
import { type ModelQuality, resolveModelQuality } from "@/buildings/modelQuality";
import { MONASTERY_VARIANTS } from "@/buildings/siteVariants";
import type { Monastery } from "@/city-editor/generators/monasteryLayout";
import type { CityTerrain } from "@/city-editor/generators/terrainElevation";
import { adopt, markVariant } from "@/city3d/adoption";
import type { CityStructureMeshes } from "./structureMeshes";

/** Merge solid-color BV parts into one vertex-colored city mesh, retaining the fitted CE geometry. */
export function createTownMonasteries(...town: Parameters<typeof townMonasterySteps>): CityStructureMeshes {
  const steps = townMonasterySteps(...town);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** `createTownMonasteries` one house at a time, for a caller that spreads the work. */
export function* townMonasterySteps(
  monasteries: readonly Monastery[],
  terrain?: Pick<CityTerrain, "foundationAt" | "heightAt">,
  quality: ModelQuality = "standard",
  /** False where the caller draws the houses' trees itself. */
  trees = true
): Generator<void, CityStructureMeshes> {
  const group = new THREE.Group();
  group.name = "ce-monasteries";
  const parts: THREE.BufferGeometry[] = [];
  const ledger: ModelPart[] = [];
  const ranges: ModelPartRange[] = [];
  let vertexOffset = 0;
  for (const monastery of monasteries) {
    const level = resolveModelQuality(quality, ["low", "high"]);
    const friary = adopt(MONASTERY_VARIANTS, `monastery.${monastery.kind}`, level);
    markVariant(group, friary.id);
    const elevation = terrain?.foundationAt(monastery.precinct) ?? 0;
    const low = terrain ? Math.min(...monastery.precinct.map(terrain.heightAt)) : elevation;
    const model = friary.create(monastery, elevation, low < elevation - 0.1 ? low - 0.2 : elevation, {
      vegetationQuality: !trees ? "none" : quality === "standard" ? "medium" : quality,
      wellQuality: quality === "high" ? "default" : "low"
    });
    const assemblyParts = modelParts(model.group);
    ledger.push(...assemblyParts);
    for (const part of assemblyParts) for (const dependency of part.basedOn ?? []) markVariant(group, dependency);
    model.group.updateMatrixWorld(true);
    for (const mesh of model.pickables) {
      const transformed = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      const geometry = transformed.index ? transformed.toNonIndexed() : transformed;
      if (geometry !== transformed) transformed.dispose();
      const material = mesh.material as THREE.MeshLambertMaterial;
      if (!geometry.getAttribute("color")) {
        const colors = new Float32Array(geometry.getAttribute("position").count * 3);
        for (let i = 0; i < colors.length; i += 3) material.color.toArray(colors, i);
        geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      }
      for (const attribute of Object.keys(geometry.attributes))
        if (!["position", "normal", "color"].includes(attribute)) geometry.deleteAttribute(attribute);
      parts.push(geometry);
      const count = geometry.getAttribute("position").count;
      if (mesh.userData.modelPartRanges) {
        for (const range of mesh.userData.modelPartRanges as ModelPartRange[])
          ranges.push({ ...range, start: vertexOffset + range.start });
      } else ranges.push({ partId: mesh.userData.modelPartId, start: vertexOffset, count });
      vertexOffset += count;
    }
    model.dispose();
    yield;
  }
  const pickables: THREE.Mesh[] = [];
  if (parts.length) {
    const geometry = mergeGeometries(parts)!;
    for (const part of parts) part.dispose();
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = "monastery-assembly";
    mesh.userData.modelPartRanges = ranges;
    group.add(mesh);
    pickables.push(mesh);
  }
  group.userData.modelParts = ledger;
  return {
    group,
    pickables,
    dispose() {
      for (const mesh of pickables) {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    }
  };
}
