import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type CastleKitInput, createCastleAssembly, type KitPoint } from "@/buildings/fortresses/castleKit";
import { castleCurtainGeometry } from "./castleCurtain";
import { type CastlePartPlacement, placeCastle } from "./castlePlacement";
import { type LoadedFortFacilityPart, loadedFortFacilityPart, loadFortFacilityPart } from "./fortFacilityAssets";
import {
  fortificationPartsAvailable,
  loadedFortificationMaterial,
  loadFortificationMaterial
} from "./fortificationAssets";
import type { CityStructureMeshes } from "./structureMeshes";
import { FORTIFICATION_LOD_DISTANCES } from "./townWallMeshes";

const TILE_METERS = 2;
const CURTAIN_MATERIAL = "masonry";
const FOOTING_MATERIAL = "high-medieval-rubble";
const DOOR_MATERIAL = "timber";

/**
 * A castle in its Blender-built parts. Until they have loaded, and wherever none can load (no renderer, as in tests),
 * the castle kit's plain solids stand in; `onPartsLoaded` tells the view that they have been exchanged.
 */
export function createCastle(input: CastleKitInput, onPartsLoaded?: () => void): CityStructureMeshes {
  if (!fortificationPartsAvailable()) return createCastleAssembly(input);
  const plan = placeCastle(input);
  if (!plan.parts.length && !plan.curtains.length) return createCastleAssembly(input);
  const curtains = castleCurtainGeometry(plan.curtains, input.towers, TILE_METERS),
    placements = [...plan.parts, ...curtains.loops],
    solids = new Map<string, THREE.BufferGeometry[]>([
      [CURTAIN_MATERIAL, curtains.geometries],
      [FOOTING_MATERIAL, plan.footings.map(f => footing(f.outline, f.topMeters, f.depthMeters))],
      [DOOR_MATERIAL, curtains.doors.map(d => texturedBox(...d.size).applyMatrix4(d.matrix))]
    ]),
    partIds = [...new Set(placements.map(p => p.part))],
    materialIds = [...solids].filter(([, list]) => list.length).map(([id]) => id),
    group = new THREE.Group();
  let disposed = false,
    current: CityStructureMeshes;
  const ready = () =>
      partIds.every(id => loadedFortFacilityPart(id)) && materialIds.every(id => loadedFortificationMaterial(id)),
    show = (next: CityStructureMeshes) => {
      current = next;
      group.add(next.group);
    },
    build = () => detailedCastle(plan.rest, placements, solids);
  if (ready()) show(build());
  else {
    show(createCastleAssembly(input));
    Promise.all([...partIds.map(loadFortFacilityPart), ...materialIds.map(loadFortificationMaterial)]).then(
      () => {
        if (disposed) return;
        current.group.removeFromParent();
        current.dispose();
        show(build());
        onPartsLoaded?.();
      },
      error => console.warn("Castle parts:", error)
    );
  }
  return {
    group,
    get pickables() {
      return current.pickables;
    },
    dispose() {
      disposed = true;
      current.dispose();
      for (const list of solids.values()) for (const geometry of list) geometry.dispose();
      group.clear();
    }
  };
}

function detailedCastle(
  rest: CastleKitInput,
  placements: readonly CastlePartPlacement[],
  solids: ReadonlyMap<string, readonly THREE.BufferGeometry[]>
): CityStructureMeshes {
  const group = new THREE.Group(),
    kit = createCastleAssembly(rest),
    batches = partBatches(placements),
    swept: THREE.Mesh[] = [];
  for (const [id, list] of solids) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries([...list])!, loadedFortificationMaterial(id)!);
    mesh.name = `castle-${id}`;
    swept.push(mesh);
  }
  group.add(kit.group, ...batches, ...swept);
  return {
    group,
    pickables: [...kit.pickables, ...batches, ...swept],
    // Materials and the parts' geometries belong to the page.
    dispose() {
      kit.dispose();
      for (const batch of batches) batch.dispose();
      for (const mesh of swept) mesh.geometry.dispose();
      group.clear();
    }
  };
}

/** One BatchedMesh, so one draw call, per material; each instance takes the LOD of its distance from the camera. */
function partBatches(placements: readonly CastlePartPlacement[]): THREE.BatchedMesh[] {
  const uses = new Map<string, { part: LoadedFortFacilityPart; matrix: THREE.Matrix4 }[]>();
  for (const { part: id, matrix } of placements) {
    const part = loadedFortFacilityPart(id)!;
    for (const material of part.materials.keys()) {
      const list = uses.get(material) ?? [];
      list.push({ part, matrix });
      uses.set(material, list);
    }
  }
  return [...uses].map(([material, list]) => {
    const parts = [...new Set(list.map(use => use.part))],
      geometries = parts.flatMap(part => part.lods.flatMap(lod => lod.get(material) ?? [])),
      mesh = new THREE.BatchedMesh(
        list.length,
        geometries.reduce((sum, g) => sum + g.getAttribute("position").count, 0),
        geometries.reduce((sum, g) => sum + (g.index?.count ?? 0), 0),
        parts[0].materials.get(material)!
      );
    mesh.name = `castle-parts-${material}`;
    // A coarse LOD may do without this material: its id is undefined and the instance is hidden there.
    const ids = new Map(
        parts.map(part => [
          part,
          part.lods.map(lod => {
            const geometry = lod.get(material);
            return geometry && mesh.addGeometry(geometry);
          })
        ])
      ),
      centres = list.map(({ matrix }) => new THREE.Vector3().setFromMatrixPosition(matrix)),
      shown = list.map(() => -1),
      first = (part: LoadedFortFacilityPart) => ids.get(part)!.find(id => id !== undefined)!;
    list.forEach(({ part, matrix }) => {
      mesh.setMatrixAt(mesh.addInstance(first(part)), matrix);
    });
    const eye = new THREE.Vector3(),
      inverse = new THREE.Matrix4(),
      draw = mesh.onBeforeRender.bind(mesh);
    mesh.onBeforeRender = (renderer, scene, camera, geometry, drawn, drawnGroup) => {
      eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse.copy(mesh.matrixWorld).invert());
      const [near, far] = FORTIFICATION_LOD_DISTANCES;
      centres.forEach((centre, i) => {
        const distance = eye.distanceTo(centre),
          lod = distance < near ? 0 : distance < far ? 1 : 2;
        if (lod === shown[i]) return;
        shown[i] = lod;
        const id = ids.get(list[i].part)![lod];
        mesh.setVisibleAt(i, id !== undefined);
        if (id !== undefined) mesh.setGeometryIdAt(i, id);
      });
      draw(renderer, scene, camera, geometry, drawn, drawnGroup);
    };
    return mesh;
  });
}

/** A box about the origin with UVs in metres of the shared maps. */
function texturedBox(width: number, height: number, depth: number): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(width, height, depth),
    p = box.getAttribute("position"),
    n = box.getAttribute("normal"),
    uv = box.getAttribute("uv");
  for (let i = 0; i < p.count; i++) {
    const flat = Math.abs(n.getY(i)) > 0.5,
      u = Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i);
    uv.setXY(i, u / TILE_METERS, (flat ? p.getZ(i) : p.getY(i)) / TILE_METERS);
  }
  box.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(p.count * 3).fill(0.85), 3));
  return box;
}

/** The masonry below a building part's own footing. */
function footing(outline: readonly KitPoint[], top: number, depth: number): THREE.BufferGeometry {
  const [p0, p1, , p3] = outline,
    length = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]),
    width = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]),
    centre = [0, 1].map(k => outline.reduce((sum, p) => sum + p[k], 0) / outline.length);
  return texturedBox(length + 0.1, depth, width + 0.1).applyMatrix4(
    new THREE.Matrix4()
      .makeRotationY(-Math.atan2(p1[1] - p0[1], p1[0] - p0[0]))
      .setPosition(centre[0], top - depth / 2, centre[1])
  );
}
