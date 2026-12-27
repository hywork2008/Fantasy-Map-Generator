import * as THREE from "three";
import type { ForestPiece, ForestTextureUse } from "@/buildings/landscape/forestAssetManifest";
import type { TreeSpecies } from "@/buildings/landscape/trees";
import { type ForestDensity, trunkTest } from "@/city-editor/generators/forestStand";
import type { Point } from "@/city-editor/types/primitives";
import type { TreeSeason } from "@/city3d/treeSeason";
import { instanced } from "./cropWeeds";
import { type ForestTexture, loadForestPieces, loadForestTexture } from "./forestAssets";
import { forestFloorLook } from "./forestFloorLook";
import type { ForestFloorMaterials } from "./forestFloorMaterial";
import {
  FLOOR_ITEM_ATTRIBUTES,
  FLOOR_ITEM_FLOATS,
  FLOOR_ITEM_RANGE,
  FLOOR_TILE,
  type FloorItem,
  type ForestFloorRegion,
  type ForestGroves,
  floorItems,
  forestEdgeMap,
  forestEdgeTexture,
  forestGroveTexture
} from "./forestFloorPlan";
import type { GroundCover } from "./forestGroundTexture";

/** Squares of boulders and plants kept in memory: about twice what lies in range. */
const KEPT_TILES = 480;

export interface ForestFloor {
  /** Boulders and plants, in plan metres: x east, y up from sea level, z south. */
  group: THREE.Group;
  /** Takes over the meshes the floor shows on: the relief's ground with its `land`, or the woodland's flat floors. */
  cover(meshes: readonly THREE.Object3D[], painted: boolean, land?: GroundCover): void;
  setSeason(season: TreeSeason | undefined): void;
  update(camera: THREE.PerspectiveCamera): { changed: boolean; pending: boolean };
  readonly drawn: boolean;
  /** Boulders and plants in place. */
  readonly items: number;
  dispose(): void;
}

/**
 * The floor of a wood (docs/plan/ce-meshless-forest-floor.md): litter, soil and what lies on it beside the camera, and the
 * crowns that the thinned trees leave out when it is seen from above. Until its files are loaded, and when they cannot
 * be, the meshes keep their plain colour.
 */
export function createForestFloor(options: {
  regions: readonly ForestFloorRegion[];
  density: ForestDensity;
  /** Species of trees taken evenly over the wood. */
  species: readonly TreeSpecies[];
  season: TreeSeason | undefined;
  /** Groves the trees were placed in. */
  groves?: ForestGroves;
  /** The seed the trees were placed with. */
  seed: string;
  center: readonly [number, number];
  extentMeters: number;
  heightAt?: (point: Point) => number;
  /** Asks for a frame once there is more to draw. */
  onLoaded?: () => void;
}): ForestFloor {
  const { regions, density, species, heightAt = () => 0 } = options,
    group = new THREE.Group(),
    used: ForestTexture[] = [],
    floors = new Map<string, THREE.Material>(),
    tiles = new Map<string, FloorItem[]>(),
    pieces = new Map<ForestPiece, { geometry: THREE.BufferGeometry; mesh?: THREE.Mesh; room: number }>(),
    local = new THREE.Vector3();
  group.name = "ce-forest-floor";
  let season = options.season,
    look = forestFloorLook(species, season),
    seed = 0;
  for (const letter of options.seed) seed = Math.imul(seed ^ letter.charCodeAt(0), 0x01000193);
  let state: "idle" | "loading" | "drawn" | "failed" | "disposed" = "idle",
    materials: ForestFloorMaterials | undefined,
    edges: ReturnType<typeof forestEdgeMap> | undefined,
    edgeTexture: THREE.DataTexture | undefined,
    groveTexture: THREE.DataTexture | undefined,
    covered: { meshes: readonly THREE.Object3D[]; painted: boolean; land?: GroundCover } = {
      meshes: [],
      painted: false
    },
    standing = "",
    count = 0;

  const lay = () => {
    if (!materials) return;
    const { meshes, painted, land } = covered;
    for (const mesh of meshes) {
      if (!(mesh instanceof THREE.Mesh)) continue;
      const key = `${painted}:${land?.map.uuid ?? ""}`;
      let floor = floors.get(key);
      if (!floor) {
        // The land's map is new in every scene, so the floors of earlier ones are of no more use.
        for (const old of floors.values()) old.dispose();
        floors.clear();
        floor = materials.floor(painted ? options.center : [0, 0], painted, land);
        floors.set(key, floor);
      }
      mesh.material = floor;
    }
  };

  const start = () => {
    const uses: ForestTextureUse[] = ["earth"];
    // A sprinkling of the other kind is not worth its files.
    if (look.ground.needles < 0.85) uses.push("litter", "crowns");
    if (look.ground.needles > 0.15) uses.push("needles", "spires");
    const loading = uses.map(use => loadForestTexture[use]()),
      models = loadForestPieces();
    if (!models || loading.some(load => !load)) return;
    state = "loading";
    Promise.all([Promise.all(loading), models, import("./forestFloorMaterial")]).then(
      ([textures, shapes, { forestFloorMaterials }]) => {
        if (state !== "loading") return;
        const maps: Partial<Record<ForestTextureUse, THREE.Texture>> = {};
        (textures as ForestTexture[]).forEach((loaded, i) => {
          loaded.users++;
          used.push(loaded);
          maps[uses[i]] = loaded.map;
        });
        edges = forestEdgeMap(regions, options.center, options.extentMeters);
        edgeTexture = forestEdgeTexture(edges);
        groveTexture = options.groves && forestGroveTexture(options.groves, edges);
        materials = forestFloorMaterials(
          maps as typeof maps & { earth: THREE.Texture },
          edges,
          edgeTexture,
          density,
          look,
          groveTexture && { map: groveTexture, species: options.groves!.species }
        );
        for (const [name, shape] of Object.entries(shapes))
          pieces.set(name as ForestPiece, { geometry: shape.clone(), room: 0 });
        state = "drawn";
        lay();
        options.onLoaded?.();
      },
      error => {
        if (state !== "loading") return;
        state = "failed";
        console.warn("The forest floor could not be loaded; it stays plain.", error);
      }
    );
  };

  const itemsOf = (ix: number, iy: number) => {
    const key = `${ix},${iy}`;
    let items = tiles.get(key);
    if (items) tiles.delete(key);
    else items = floorItems(seed, ix, iy, edges!.at, density, look, trunkTest(options.seed, density));
    tiles.set(key, items);
    return items;
  };

  /** Puts the things of the squares in range into the pieces' buffers. */
  const fill = (px: number, py: number, reach: number) => {
    const byPiece = new Map<ForestPiece, FloorItem[]>();
    const [cx, cy] = [Math.floor(px / FLOOR_TILE), Math.floor(py / FLOOR_TILE)],
      squares = Math.ceil(reach / FLOOR_TILE);
    count = 0;
    for (let ix = cx - squares; ix <= cx + squares; ix++)
      for (let iy = cy - squares; iy <= cy + squares; iy++) {
        // From the nearest place the camera can stand at before the squares are chosen again.
        const gap = Math.hypot(Math.max(0, Math.abs(ix - cx) - 1), Math.max(0, Math.abs(iy - cy) - 1)) * FLOOR_TILE;
        if (gap >= reach) continue;
        for (const item of itemsOf(ix, iy)) {
          if (item.range <= gap) continue;
          const list = byPiece.get(item.piece);
          if (list) list.push(item);
          else byPiece.set(item.piece, [item]);
          count++;
        }
      }
    for (const [name, piece] of pieces) {
      const items = byPiece.get(name) ?? [];
      if (items.length > piece.room) {
        piece.mesh?.removeFromParent();
        piece.mesh?.geometry.dispose();
        piece.room = Math.ceil(items.length * 1.5) + 8;
        const buffer = new THREE.InstancedInterleavedBuffer(
            new Float32Array(piece.room * FLOOR_ITEM_FLOATS),
            FLOOR_ITEM_FLOATS
          ),
          geometry = instanced(piece.geometry, buffer, FLOOR_ITEM_ATTRIBUTES);
        // The shader places them: neither culling nor the town's bounds can use the model's own box.
        geometry.boundingBox = new THREE.Box3(new THREE.Vector3(px, 0, -py), new THREE.Vector3(px, 0, -py));
        geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(px, 0, -py), FLOOR_ITEM_RANGE);
        piece.mesh = new THREE.Mesh(geometry, materials!.pieces);
        piece.mesh.name = `forest-${name}`;
        piece.mesh.frustumCulled = false;
        piece.mesh.raycast = () => {};
        piece.mesh.receiveShadow = true;
        piece.mesh.userData.castsNoShadow = true;
        group.add(piece.mesh);
      }
      if (!piece.mesh) continue;
      const geometry = piece.mesh.geometry as THREE.InstancedBufferGeometry,
        buffer = (geometry.getAttribute("itemPlace") as THREE.InterleavedBufferAttribute)
          .data as THREE.InstancedInterleavedBuffer,
        floats = buffer.array as Float32Array;
      items.forEach(({ x, y, turn, size, range, flat, tint }, i) => {
        floats.set([x, heightAt([x, y]), -y, turn, size, range, flat, 0, ...tint, 0], i * FLOOR_ITEM_FLOATS);
      });
      geometry.instanceCount = items.length;
      piece.mesh.visible = items.length > 0;
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0, items.length * FLOOR_ITEM_FLOATS);
      buffer.needsUpdate = true;
    }
    for (const key of tiles.keys()) {
      if (tiles.size <= KEPT_TILES) break;
      tiles.delete(key);
    }
  };

  return {
    group,
    get drawn() {
      return state === "drawn";
    },
    get items() {
      return count;
    },
    cover(meshes, painted, land) {
      covered = { meshes, painted, land };
      lay();
    },
    setSeason(next) {
      if (next?.key === season?.key) return;
      season = next;
      look = forestFloorLook(species, season);
      materials?.setLook(look);
      tiles.clear();
      standing = "";
    },
    update(camera) {
      if (state === "idle") start();
      if (state !== "drawn") return { changed: false, pending: false };
      group.updateWorldMatrix(true, false);
      group.worldToLocal(local.copy(camera.position));
      const [px, py] = [local.x, -local.z],
        above = Math.max(0, local.y - heightAt([px, py])),
        reach = above < FLOOR_ITEM_RANGE ? Math.sqrt(FLOOR_ITEM_RANGE ** 2 - above ** 2) : 0,
        // Whole squares and coarse heights: the things change only when the camera enters another square.
        squares = Math.ceil(reach / FLOOR_TILE),
        next = reach ? `${Math.floor(px / FLOOR_TILE)},${Math.floor(py / FLOOR_TILE)},${squares}` : "none";
      if (next === standing) return { changed: false, pending: false };
      standing = next;
      if (reach) fill(px, py, squares * FLOOR_TILE);
      group.visible = reach > 0;
      return { changed: true, pending: false };
    },
    dispose() {
      if (state === "disposed") return;
      state = "disposed";
      for (const floor of floors.values()) floor.dispose();
      materials?.pieces.dispose();
      edgeTexture?.dispose();
      groveTexture?.dispose();
      for (const { geometry, mesh } of pieces.values()) {
        mesh?.geometry.dispose();
        geometry.dispose();
      }
      for (const texture of used) if (--texture.users === 0) texture.map.dispose();
      group.removeFromParent();
      group.clear();
      tiles.clear();
    }
  };
}
