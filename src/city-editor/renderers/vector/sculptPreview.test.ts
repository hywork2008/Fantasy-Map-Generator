import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  applyBrushDab,
  DEFAULT_TERRAIN_BRUSH_SETTINGS,
  extractSculptableGrid
} from "@/city-editor/generators/vector/editing/terrainSculpt";
import { generateVectorTerrain } from "@/city-editor/generators/vector/generation/terrainGeneration";
import { vectorRenderData } from "./renderData";
import { createVectorSculptOverlay, earthOrRockLinearColor, patchGroundGeometryFromGrid } from "./sculptPreview";

describe("sculptPreview", () => {
  it("maps gentle slopes to earth color and steep slopes to rock color in linear RGB", () => {
    const gentle = earthOrRockLinearColor(0.2);
    const steep = earthOrRockLinearColor(1.5);
    expect(gentle.r).toBeGreaterThan(steep.r);
    expect(gentle.g).toBeGreaterThan(steep.g);
    expect(gentle.b).toBeGreaterThan(steep.b);
  });

  it("patches only dirty bounds vertices, normals, and colors on an existing relief ground mesh", () => {
    const { document: doc } = generateVectorTerrain(undefined, {
      seed: "sculpt-preview-patch",
      terrainGeneration: { archetype: "rolling-hills" }
    });
    const data = vectorRenderData(doc, "regions");
    expect(data.terrain).toBeDefined();

    const datum = data.terrain!.points[0][1];
    const groupPos = new THREE.Vector3(data.center[0], datum, -data.center[1]);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        data.terrain!.points.flatMap(p => [p[0] - data.center[0], p[1] - datum, -p[2] + data.center[1]]),
        3
      )
    );
    geometry.setIndex(data.terrain!.indices);
    const colors = data.terrain!.colors!.slice();
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();

    const ground = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true }));
    ground.userData.hasReliefTerrain = true;

    // Non-relief ground mesh must safely return 0.
    const flatGround = new THREE.Mesh(new THREE.PlaneGeometry(100, 100));
    const { grid } = extractSculptableGrid(doc);
    const dirty = applyBrushDab(grid, [0, 0], {
      ...DEFAULT_TERRAIN_BRUSH_SETTINGS,
      kind: "raise",
      radiusMeters: 75,
      strength: 1.0
    })!;
    expect(dirty).not.toBeNull();
    expect(patchGroundGeometryFromGrid(flatGround, groupPos, grid, dirty)).toBe(0);

    const posAttr = ground.geometry.getAttribute("position") as THREE.BufferAttribute;
    const beforePositions = Float32Array.from(posAttr.array as ArrayLike<number>);

    const t0 = performance.now();
    const updatedCount = patchGroundGeometryFromGrid(ground, groupPos, grid, dirty);
    const elapsedMs = performance.now() - t0;
    expect(updatedCount).toBeGreaterThan(10);
    expect(elapsedMs).toBeLessThan(40);

    const normAttr = ground.geometry.getAttribute("normal") as THREE.BufferAttribute;
    let centerChanged = 0;
    let outsideUnchanged = 0;
    for (let i = 0; i < posAttr.count; i++) {
      const cx = posAttr.getX(i) + groupPos.x;
      const cy = -(posAttr.getZ(i) + groupPos.z);
      const dist = Math.hypot(cx, cy);
      if (dist < 40) {
        if (posAttr.getY(i) > beforePositions[i * 3 + 1] + 1) centerChanged++;
        const len = Math.hypot(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
        expect(len).toBeCloseTo(1, 3);
      } else if (dist > 250) {
        expect(posAttr.getY(i)).toBe(beforePositions[i * 3 + 1]);
        outsideUnchanged++;
      }
    }
    expect(centerChanged).toBeGreaterThan(0);
    expect(outsideUnchanged).toBeGreaterThan(0);

    flatGround.geometry.dispose();
    (flatGround.material as THREE.Material).dispose();
    ground.geometry.dispose();
    (ground.material as THREE.Material).dispose();
  });

  it("manages 3D brush rings, water source picking, flood preview plane, and flat live preview", () => {
    const overlay = createVectorSculptOverlay(1200);
    const outerRing = overlay.group.children[0] as THREE.LineLoop;
    const innerRing = overlay.group.children[1] as THREE.LineLoop;
    const rampLines = overlay.group.children[2] as THREE.LineSegments;
    const floodPlane = overlay.group.children[4] as THREE.Mesh;

    overlay.updateBrushCursor({
      kind: "ramp",
      center: [40, 20],
      radiusMeters: 50,
      falloff: "plateau",
      rampStart: [-30, -10],
      heightAt: () => 12
    });
    expect(outerRing.visible).toBe(true);
    expect(innerRing.visible).toBe(true);
    expect(rampLines.visible).toBe(true);

    overlay.updateBrushCursor(null);
    expect(outerRing.visible).toBe(false);
    expect(innerRing.visible).toBe(false);
    expect(rampLines.visible).toBe(false);

    // Water source markers + raycast picking.
    overlay.setWaterSources(
      [
        { id: "source-1", position: [0, 0], discharge: 8, kind: "spring" },
        { id: "source-2", position: [150, -120], discharge: 2, kind: "inflow" }
      ],
      "source-1",
      () => 10
    );
    overlay.group.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(45, 1, 1, 5000);
    camera.position.set(0, 120, 0.01);
    camera.lookAt(0, 10, 0);
    camera.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    expect(overlay.pickWaterSource(ray)).toBe("source-1");

    // Flood preview plane.
    overlay.setFloodPreview(18.5, 1200, [0, 0]);
    expect(floodPlane.visible).toBe(true);
    expect(floodPlane.position.y).toBe(18.5);
    overlay.setFloodPreview(null, 1200, [0, 0]);
    expect(floodPlane.visible).toBe(false);

    // Flat live preview mesh lifecycle.
    const { document: flatDoc } = generateVectorTerrain(undefined, {
      seed: "sculpt-flat-preview",
      terrainGeneration: { archetype: "alluvial-plain", waterPreset: "none" }
    });
    const { grid } = extractSculptableGrid(flatDoc);
    overlay.updateFlatLivePreview(grid);
    const flatMesh = overlay.group.getObjectByName("vector-flat-sculpt-preview") as THREE.Mesh | undefined;
    expect(flatMesh).toBeDefined();
    expect(flatMesh!.visible).toBe(true);
    overlay.clearFlatLivePreview();
    expect(flatMesh!.visible).toBe(false);

    overlay.dispose();
  });
});
