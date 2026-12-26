import * as THREE from "three";
import { CROP_ASSET_MANIFEST } from "@/buildings/landscape/cropAssetManifest";
import { WHEAT_TILE_METERS, WHEAT_WEED_FLOATS, WHEAT_WEED_SWAP } from "./wheatFieldPlan";

/**
 * The weeds among the wheat (docs/plan/ce-meshless-wheat-field.md): pictures of them wherever clumps stand, and beside
 * the camera the models the pictures were taken of, on the same plants.
 */

/** The models are chosen again once the camera has moved this far, for a circle as much wider. */
const NEAR_STEP = 0.5;

/** Two upright pictures square to each other, drawn out down to the soil, and one from above. */
export function weedSpriteGeometry(): THREE.BufferGeometry {
  const { sprite } = CROP_ASSET_MANIFEST.crops.wheat.weeds,
    half = sprite.meters[0] / 2,
    top = sprite.topMeters,
    // The picture from above lies at the height of the flowers.
    flat = top - 0.07,
    position: number[] = [],
    uv: number[] = [],
    view: number[] = [],
    normal: number[] = [],
    index: number[] = [];
  const add = (x: number, y: number, z: number, u: number, v: number, which: number) => {
    position.push(x, y, z);
    uv.push(u, v);
    view.push(which);
    normal.push(0, 1, 0);
  };
  for (const which of [0, 1]) {
    const base = position.length / 3;
    // The second is seen from +x: its right is away from +z.
    for (const y of [top, top - sprite.meters[1], 0])
      for (const s of [-1, 1]) add(which ? 0 : s * half, y, which ? -s * half : 0, 0.5 + s * 0.49, 0, which);
    for (const k of [base, base + 2]) index.push(k, k + 2, k + 3, k, k + 3, k + 1);
  }
  const base = position.length / 3;
  for (const t of [-1, 1]) for (const s of [-1, 1]) add(s * half, flat, t * half, 0.5 + s * 0.49, 0.5 + t * 0.49, 2);
  index.push(base, base + 2, base + 3, base, base + 3, base + 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("view", new THREE.Float32BufferAttribute(view, 1));
  geometry.setIndex(index);
  return geometry;
}

/** `piece` drawn once for every entry of `buffer`, whose floats are read as the vec4 attributes `names`. */
export function instanced(
  piece: THREE.BufferGeometry,
  buffer: THREE.InstancedInterleavedBuffer,
  names: readonly string[]
): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(piece.index);
  for (const [name, attribute] of Object.entries(piece.attributes)) geometry.setAttribute(name, attribute);
  for (const [i, name] of names.entries())
    geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4));
  return geometry;
}

/** A square's flowers: where its middle lies in the group, and the plants about it. */
export interface WeedTile {
  x: number;
  z: number;
  ground: number;
  weeds?: { plants: Float32Array; count: number };
}

type AddMesh = (geometry: THREE.InstancedBufferGeometry) => THREE.Mesh<THREE.InstancedBufferGeometry>;
export interface WeedPiece {
  piece: THREE.BufferGeometry;
  addMesh: AddMesh;
}

export interface WheatWeeds {
  /** Plants the flowers of `tiles` round the camera; `stale` when squares have come or gone. True when they changed. */
  update(tiles: Iterable<WeedTile>, camera: THREE.Vector3, stale: boolean): boolean;
  readonly stats: { plants: number; models: number };
  dispose(): void;
}

/** One mesh of a piece, in `group` while it has plants; its buffer grows with them. */
function planting({ piece, addMesh }: WeedPiece, group: THREE.Group) {
  const make = (room: number) => {
    const buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(room * WHEAT_WEED_FLOATS), WHEAT_WEED_FLOATS),
      geometry = instanced(piece, buffer, ["weedPlace", "weedShape"]);
    geometry.boundingSphere = new THREE.Sphere();
    geometry.instanceCount = 0;
    return { room, buffer, array: buffer.array as Float32Array, mesh: addMesh(geometry) };
  };
  let now = make(64),
    count = 0;
  return {
    get count() {
      return count;
    },
    clear() {
      count = 0;
    },
    /** The plant at `o` of a square's `plants`, moved into the group. */
    add(plants: Float32Array, o: number, x: number, y: number, z: number) {
      if (count === now.room) {
        const { array, mesh } = now;
        mesh.removeFromParent();
        mesh.geometry.dispose();
        now = make(now.room * 2);
        now.array.set(array);
      }
      const { array } = now,
        at = count++ * WHEAT_WEED_FLOATS;
      array[at] = x;
      array[at + 1] = y;
      array[at + 2] = z;
      for (let k = 3; k < WHEAT_WEED_FLOATS; k++) array[at + k] = plants[o + k];
    },
    show(centre: THREE.Vector3, reach: number) {
      const { mesh, buffer } = now;
      mesh.geometry.instanceCount = count;
      if (!count) {
        mesh.removeFromParent();
        return;
      }
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0, count * WHEAT_WEED_FLOATS);
      buffer.needsUpdate = true;
      mesh.geometry.boundingSphere!.set(centre, reach);
      if (!mesh.parent) group.add(mesh);
    },
    dispose() {
      now.mesh.removeFromParent();
      now.mesh.geometry.dispose();
    }
  };
}

/** Few enough plants for one mesh of pictures, and one of every model that stands near. */
export function createWheatWeeds(
  pictures: WeedPiece,
  models: readonly WeedPiece[],
  group: THREE.Group,
  /** Height of the crop's tops, for the bounds. */
  top: number
): WheatWeeds {
  const reach = WHEAT_WEED_SWAP + NEAR_STEP,
    at = new THREE.Vector3(Number.POSITIVE_INFINITY, 0, 0),
    far = planting(pictures, group),
    near = models.map(model => planting(model, group));
  return {
    get stats() {
      return { plants: far.count, models: near.reduce((n, { count }) => n + count, 0) };
    },
    update(tiles, camera, stale) {
      if (!stale && at.distanceTo(camera) < NEAR_STEP) return false;
      at.copy(camera);
      if (stale) far.clear();
      for (const planted of near) planted.clear();
      let extent = 0;
      for (const { x, z, ground, weeds } of tiles) {
        if (!weeds?.count) continue;
        const half = WHEAT_TILE_METERS / 2 + reach,
          beside = Math.abs(camera.x - x) < half && Math.abs(camera.z - z) < half;
        if (!stale && !beside) continue;
        extent = Math.max(extent, Math.hypot(x - camera.x, ground - camera.y, z - camera.z));
        const { plants, count } = weeds;
        for (let o = 0; o < count * WHEAT_WEED_FLOATS; o += WHEAT_WEED_FLOATS) {
          const px = x + plants[o],
            py = ground + plants[o + 1],
            pz = z + plants[o + 2];
          if (stale) far.add(plants, o, px, py, pz);
          if (beside && (px - camera.x) ** 2 + (py - camera.y) ** 2 + (pz - camera.z) ** 2 < reach * reach)
            near[Math.floor(plants[o + 7])].add(plants, o, px, py, pz);
        }
      }
      if (stale) far.show(at, extent + WHEAT_TILE_METERS + top);
      for (const planted of near) planted.show(at, reach + top);
      return true;
    },
    dispose() {
      for (const planted of [far, ...near]) planted.dispose();
    }
  };
}
