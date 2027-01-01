import * as THREE from "three";
import { type JapaneseTownPart, japaneseTownPart } from "@/buildings/japanese/japaneseTownManifest";
import { type LoadedCastlePart, loadPartFile } from "./fortFacilityAssets";
import { JAPANESE_TOWN_MODELS_URL } from "./fortificationAssets";

/** One Blender-built building of a Japanese town, or a piece of a precinct, as it stands in the plan. */
export interface JapaneseTownSite {
  /** The house or placement it belongs to. */
  id: string;
  part: string;
  /** East and north, metres. */
  center: readonly [number, number];
  /** Radians about the vertical: what turns the model's front (+z) to face its street. */
  angle: number;
  /** The part's width, height and depth on this ground, as shares of its own. */
  scale: readonly [number, number, number];
  elevation: number;
  /** Metres up per metre along its own +x, for a piece that slopes with the ground; else it stands level. */
  slope?: number;
  /** Lightness of its timbers and roof beside its neighbours'. */
  shade: number;
}

/** Camera distances in metres beyond which a building drops to its next LOD. */
const LOD_DISTANCES = [55, 170] as const;

export type LoadedJapaneseTownPart = LoadedCastlePart & { info: JapaneseTownPart };
const requests = new Map<string, Promise<LoadedJapaneseTownPart>>();
const loaded = new Map<string, LoadedJapaneseTownPart>();

/** Loads a part once per page. */
export function loadJapaneseTownPart(id: string): Promise<LoadedJapaneseTownPart> {
  const known = requests.get(id);
  if (known) return known;
  const info = japaneseTownPart(id);
  if (!info) return Promise.reject(new Error(`Japanese town part ${id} is not in the manifest`));
  const request = loadPartFile(info, JAPANESE_TOWN_MODELS_URL).then(part => {
    loaded.set(id, part);
    return part;
  });
  requests.set(id, request);
  request.catch(() => requests.delete(id));
  return request;
}

export const japaneseTownPartsLoaded = (sites: readonly JapaneseTownSite[]) => sites.every(s => loaded.has(s.part));
export const loadJapaneseTownParts = (sites: readonly JapaneseTownSite[]) =>
  Promise.all([...new Set(sites.map(s => s.part))].map(loadJapaneseTownPart));

export function japaneseSiteMatrix(site: JapaneseTownSite): THREE.Matrix4 {
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(site.center[0], site.elevation, -site.center[1]),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), site.angle),
    new THREE.Vector3(...site.scale)
  );
  // Sheared, not turned: what stands on it stays upright.
  if (site.slope) matrix.elements[1] += site.slope * site.scale[0];
  return matrix;
}

interface Batch {
  mesh: THREE.InstancedMesh;
  /** The sites drawn now, in instance order. */
  shown: JapaneseTownSite[];
}

/**
 * The buildings of a Japanese town, every one of them as its model: one instanced mesh per part, LOD and material, which
 * holds the sites at that LOD's distance from the camera. Their parts must have loaded (`japaneseTownPartsLoaded`).
 */
export function createJapaneseTownModels(
  sites: readonly JapaneseTownSite[],
  {
    simplify = true,
    finest = 0
  }: {
    /** False draws every building at its finest LOD. */
    simplify?: boolean;
    /** The finest LOD drawn: 1 for the low model quality. */
    finest?: 0 | 1;
  } = {}
) {
  const group = new THREE.Group(),
    pickables: THREE.InstancedMesh[] = [],
    lookup = new Map<THREE.Object3D, Batch>(),
    color = new THREE.Color();
  group.name = "ce-japanese-town";
  const uses = new Map<string, { site: JapaneseTownSite; matrix: THREE.Matrix4 }[]>();
  for (const site of sites) {
    const list = uses.get(site.part) ?? [];
    list.push({ site, matrix: japaneseSiteMatrix(site) });
    uses.set(site.part, list);
  }
  const parts = [...uses].map(([id, list]) => {
    const part = loaded.get(id)!,
      // The sky's floor and the sun's shadows are fitted to this box: it must not reach under the town.
      box = new THREE.Box3(),
      own = new THREE.Box3(new THREE.Vector3(...part.info.bounds.min), new THREE.Vector3(...part.info.bounds.max)),
      placed = new THREE.Box3(),
      bounds = new THREE.Sphere();
    for (const { matrix } of list) box.union(placed.copy(own).applyMatrix4(matrix));
    box.getBoundingSphere(bounds);
    const lods = part.lods.map(lod =>
      [...lod].map(([material, geometry]): Batch => {
        const mesh = new THREE.InstancedMesh(geometry, part.materials.get(material)!, list.length);
        mesh.name = `${id}-${material}`;
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
        // The sites come and go with the camera; the bounds are those of them all.
        mesh.boundingSphere = bounds.clone();
        mesh.boundingBox = box.clone();
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.count = 0;
        mesh.visible = false;
        group.add(mesh);
        pickables.push(mesh);
        const batch = { mesh, shown: [] };
        lookup.set(mesh, batch);
        return batch;
      })
    );
    return { list, lods, shown: new Int8Array(list.length).fill(-1) };
  });
  const eye = new THREE.Vector3();
  let disposed = false,
    near = 0;
  /** Gives every building the LOD of its distance from `from`; whether any changed. */
  const assign = (from: THREE.Vector3 | undefined) => {
    let changed = false;
    near = 0;
    for (const { list, lods, shown } of parts) {
      let dirty = false;
      list.forEach(({ site }, i) => {
        const distance =
            from && simplify
              ? Math.hypot(from.x - site.center[0], from.y - site.elevation, from.z + site.center[1])
              : 0,
          lod = Math.max(finest, distance < LOD_DISTANCES[0] ? 0 : distance < LOD_DISTANCES[1] ? 1 : 2);
        if (lod === 0) near++;
        if (shown[i] === lod) return;
        shown[i] = lod;
        dirty = true;
      });
      if (!dirty) continue;
      changed = true;
      lods.forEach((batches, lod) => {
        const own = list.filter((_, i) => shown[i] === lod);
        for (const batch of batches) {
          const { mesh } = batch;
          batch.shown = own.map(({ site }) => site);
          own.forEach(({ site, matrix }, i) => {
            mesh.setMatrixAt(i, matrix);
            mesh.setColorAt(i, color.setScalar(site.shade));
          });
          mesh.count = own.length;
          mesh.visible = own.length > 0;
          mesh.instanceMatrix.needsUpdate = true;
          mesh.instanceColor!.needsUpdate = true;
        }
      });
    }
    return changed;
  };
  assign(undefined);
  return {
    group,
    pickables,
    /** How many buildings show their finest LOD. */
    get detailed() {
      return near;
    },
    update(camera: THREE.Camera) {
      if (disposed) return false;
      group.updateWorldMatrix(true, false);
      return assign(group.worldToLocal(eye.setFromMatrixPosition(camera.matrixWorld)));
    },
    resolve(hit: Pick<THREE.Intersection, "object" | "instanceId">): JapaneseTownSite | undefined {
      return hit.instanceId === undefined ? undefined : lookup.get(hit.object)?.shown[hit.instanceId];
    },
    /** The geometries and materials belong to the page. */
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const mesh of pickables) mesh.dispose();
      lookup.clear();
      group.clear();
    }
  };
}
export type JapaneseTownModels = ReturnType<typeof createJapaneseTownModels>;
