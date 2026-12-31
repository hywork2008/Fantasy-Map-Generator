import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type CastleKitInput, createCastleAssembly } from "@/buildings/fortresses/castleKit";
import { addBastion } from "./castleBastions";
import { castleCurtainGeometry } from "./castleCurtain";
import { type CastlePartPlacement, placeCastle } from "./castlePlacement";
import { addStoneBase } from "./castleShiro";
import { addCastleBridge, DRY_STONE, RUBBLE } from "./castleSolids";
import { type LoadedCastlePart, loadCastlePart, loadedCastlePart } from "./fortFacilityAssets";
import {
  fortificationPartsAvailable,
  loadedFortificationMaterial,
  loadFortificationMaterial
} from "./fortificationAssets";
import type { CityStructureMeshes } from "./structureMeshes";
import { FORTIFICATION_LOD_DISTANCES } from "./townWallMeshes";

/**
 * A castle in its Blender-built parts. Until they have loaded, and wherever none can load (no renderer, as in tests),
 * the castle kit's plain solids stand in; `onPartsLoaded` tells the view that they have been exchanged.
 */
export function createCastle(input: CastleKitInput, onPartsLoaded?: () => void): CityStructureMeshes {
  if (!fortificationPartsAvailable()) return createCastleAssembly(input);
  const plan = placeCastle(input),
    { solids, loops } = castleCurtainGeometry(plan.curtains, input.towers, input.bastions),
    placements = [...plan.parts, ...loops];
  for (const bastion of input.bastions) addBastion(solids, placements, bastion);
  for (const base of plan.stoneBases) addStoneBase(solids, base);
  for (const bridge of plan.bridges) addCastleBridge(solids, bridge);
  for (const { outline, topMeters, depthMeters } of plan.footings)
    solids.prism(input.works === "shiro" ? DRY_STONE : RUBBLE, outline, topMeters - depthMeters, topMeters);
  if (!placements.length && !solids.byMaterial.size) return createCastleAssembly(input);
  const partIds = [...new Set(placements.map(p => p.part))],
    materialIds = [...solids.byMaterial.keys()],
    group = new THREE.Group();
  let disposed = false,
    current: CityStructureMeshes;
  const ready = () =>
      partIds.every(id => loadedCastlePart(id)) && materialIds.every(id => loadedFortificationMaterial(id)),
    show = (next: CityStructureMeshes) => {
      current = next;
      group.add(next.group);
    },
    build = () => detailedCastle(plan.rest, placements, solids.byMaterial);
  if (ready()) show(build());
  else {
    show(createCastleAssembly(input));
    Promise.all([...partIds.map(loadCastlePart), ...materialIds.map(loadFortificationMaterial)]).then(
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
      solids.dispose();
      group.clear();
    }
  };
}

/** A castle built as one part (`showCastles.ts`), with `standIn` in its place until the part has loaded. */
export function createWholeCastle(
  placement: CastlePartPlacement,
  standIn: THREE.Mesh,
  onPartsLoaded?: () => void
): CityStructureMeshes {
  const group = new THREE.Group();
  let disposed = false,
    pickables: THREE.Mesh[] = [];
  const show = () => {
    pickables = partBatches([placement]);
    group.add(...pickables);
  };
  if (loadedCastlePart(placement.part)) show();
  else {
    pickables = [standIn];
    group.add(standIn);
    loadCastlePart(placement.part).then(
      () => {
        if (disposed) return;
        standIn.removeFromParent();
        show();
        onPartsLoaded?.();
      },
      error => console.warn("Castle parts:", error)
    );
  }
  return {
    group,
    get pickables() {
      return pickables;
    },
    dispose() {
      disposed = true;
      // The part's materials and geometry belong to the page; the stand-in's geometry is this castle's.
      for (const mesh of pickables) if (mesh instanceof THREE.BatchedMesh) mesh.dispose();
      standIn.geometry.dispose();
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

/** From this radius on a part's LOD goes by the distance to its edge: a show castle's, not a keep's. */
const LARGE_PART_METERS = 30;

/** One BatchedMesh, so one draw call, per material; each instance takes the LOD of its distance from the camera. */
function partBatches(placements: readonly CastlePartPlacement[]): THREE.BatchedMesh[] {
  const uses = new Map<string, { part: LoadedCastlePart; matrix: THREE.Matrix4 }[]>();
  for (const { part: id, matrix } of placements) {
    const part = loadedCastlePart(id)!;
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
      // A part tens of metres across is looked at from its walls, not from its middle.
      reaches = list.map(({ part }) => {
        const geometry = part.lods[0].get(material)!;
        if (!geometry.boundingSphere) geometry.computeBoundingSphere();
        const { radius } = geometry.boundingSphere!;
        return radius > LARGE_PART_METERS ? radius : 0;
      }),
      shown = list.map(() => -1),
      first = (part: LoadedCastlePart) => ids.get(part)!.find(id => id !== undefined)!;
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
        const distance = eye.distanceTo(centre) - reaches[i],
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
