import * as THREE from "three";
import { TREE_LOD_DISTANCES, type TreeQuality, treeQualityAtDistance } from "@/buildings/landscape/treeQuality";
import type { TreeSpecies } from "@/buildings/landscape/trees";
import type { Point } from "@/city-editor/types/document";

export interface ForestTreeSite {
  id: string;
  point: Point;
  radius: number;
  size: number;
  species: TreeSpecies;
  mesh: THREE.InstancedMesh;
  index: number;
}

/** Side of the square that is culled and given a distance tier as one unit. */
export const TREE_TILE_METERS = 128;
/** Tier codes are indices into TREE_QUALITIES; these two mark a tree that is not drawn and a tile without one tier. */
export const TREE_HIDDEN = 255;
export const TREE_MIXED = 254;
/** Slack for the tile tests: a tile this close to a limit is resolved tree by tree. */
const EPSILON = 1e-3;

/** Neighbouring trees of one species. Placements are copied once and must not change afterwards. */
export interface ForestTreeTile {
  serial: number;
  species: TreeSpecies;
  sites: readonly ForestTreeSite[];
  /** Instance matrices in site order, ready for a block copy. */
  matrices: Float32Array;
  /** Crown centres (x, y, z) and bounding radii of the trees. */
  centers: Float64Array;
  radii: Float64Array;
  centerBox: THREE.Box3;
  minRadius: number;
  maxRadius: number;
  /** Range of the ground points, and the largest horizontal and vertical instance scale. */
  baseBox: THREE.Box3;
  maxWidth: number;
  maxHeight: number;
  /** The last frame that classified this tile. */
  frame: number;
  /** One tier for all trees, TREE_HIDDEN, or TREE_MIXED with the tiers in `tiers`. */
  tier: number;
  tiers: Uint8Array | null;
  previousTier: number;
  previousTiers: Uint8Array | null;
  /** Trees chosen to cast a shadow this frame. */
  casters: Uint8Array | null;
  casterCount: number;
}

let serial = 0;

/** Groups sites by species and square. Reads the placements, so call it while the source meshes are unmasked. */
export function createForestTreeTiles(
  sites: readonly ForestTreeSite[],
  tileMeters = TREE_TILE_METERS
): ForestTreeTile[] {
  const batches = new Map<string, ForestTreeSite[]>();
  for (const site of sites) {
    const array = site.mesh.instanceMatrix.array,
      o = site.index * 16;
    const key = `${site.species}:${Math.floor(array[o + 12] / tileMeters)},${Math.floor(array[o + 14] / tileMeters)}`;
    const batch = batches.get(key);
    if (batch) batch.push(site);
    else batches.set(key, [site]);
  }
  return [...batches.values()].map(createTile);
}

function createTile(sites: readonly ForestTreeSite[]): ForestTreeTile {
  const matrices = new Float32Array(sites.length * 16),
    centers = new Float64Array(sites.length * 3),
    radii = new Float64Array(sites.length);
  const centerBox = new THREE.Box3(),
    baseBox = new THREE.Box3(),
    point = new THREE.Vector3();
  let minRadius = Infinity,
    maxRadius = 0,
    maxWidth = 0,
    maxHeight = 0;
  sites.forEach((site, i) => {
    const o = i * 16;
    const source = site.mesh.instanceMatrix.array;
    for (let k = 0; k < 16; k++) matrices[o + k] = source[site.index * 16 + k];
    baseBox.expandByPoint(point.set(matrices[o + 12], matrices[o + 13], matrices[o + 14]));
    point.y += 5 * site.size;
    centerBox.expandByPoint(point);
    point.toArray(centers, i * 3);
    radii[i] = Math.hypot(site.radius, 5 * site.size);
    minRadius = Math.min(minRadius, radii[i]);
    maxRadius = Math.max(maxRadius, radii[i]);
    maxWidth = Math.max(
      maxWidth,
      Math.hypot(matrices[o], matrices[o + 1], matrices[o + 2]),
      Math.hypot(matrices[o + 8], matrices[o + 9], matrices[o + 10])
    );
    maxHeight = Math.max(maxHeight, Math.hypot(matrices[o + 4], matrices[o + 5], matrices[o + 6]));
  });
  return {
    serial: serial++,
    species: sites[0].species,
    sites,
    matrices,
    centers,
    radii,
    centerBox,
    minRadius,
    maxRadius,
    baseBox,
    maxWidth,
    maxHeight,
    frame: -1,
    tier: TREE_HIDDEN,
    tiers: null,
    previousTier: TREE_HIDDEN,
    previousTiers: null,
    casters: null,
    casterCount: 0
  };
}

export const treeTierAt = (tile: ForestTreeTile, i: number) => (tile.tier === TREE_MIXED ? tile.tiers![i] : tile.tier);
/** The tier drawn by the previous update; TREE_HIDDEN when the tree was not drawn then. */
export const previousTreeTierAt = (tile: ForestTreeTile, i: number) =>
  tile.previousTier === TREE_MIXED ? tile.previousTiers![i] : tile.previousTier;

/** Camera values of one update as plain numbers. */
export class TreeView {
  readonly planes = new Float64Array(24);
  x = 0;
  y = 0;
  z = 0;
  private near = 0;
  /** `farScale` moves the limit of the plainest models, whose switch shows most, for trees larger than usual. */
  constructor(readonly farScale = 1) {}

  private readonly frustum = new THREE.Frustum();
  private readonly viewProjection = new THREE.Matrix4();
  private camera!: THREE.PerspectiveCamera;
  /** Results of the last project() call, in normalized device coordinates. */
  px = 0;
  py = 0;
  pz = 0;

  set(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
    this.near = camera.near;
    ({ x: this.x, y: this.y, z: this.z } = camera.position);
    this.frustum.setFromProjectionMatrix(
      this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    );
    this.frustum.planes.forEach((plane, i) => {
      plane.normal.toArray(this.planes, i * 4);
      this.planes[i * 4 + 3] = plane.constant;
    });
  }

  distance(x: number, y: number, z: number) {
    const dx = this.x - x,
      dy = this.y - y,
      dz = this.z - z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  project(x: number, y: number, z: number) {
    const v = this.camera.matrixWorldInverse.elements,
      p = this.camera.projectionMatrix.elements;
    const vx = v[0] * x + v[4] * y + v[8] * z + v[12],
      vy = v[1] * x + v[5] * y + v[9] * z + v[13],
      vz = v[2] * x + v[6] * y + v[10] * z + v[14];
    const w = 1 / (p[3] * vx + p[7] * vy + p[11] * vz + p[15]);
    this.px = (p[0] * vx + p[4] * vy + p[8] * vz + p[12]) * w;
    this.py = (p[1] * vx + p[5] * vy + p[9] * vz + p[13]) * w;
    this.pz = (p[2] * vx + p[6] * vy + p[10] * vz + p[14]) * w;
    return vz;
  }

  sphereVisible(x: number, y: number, z: number, radius: number) {
    const p = this.planes;
    for (let i = 0; i < 24; i += 4) if (p[i] * x + p[i + 1] * y + p[i + 2] * z + p[i + 3] < -radius) return false;
    return true;
  }

  /** -1: no tree of the tile can be visible; 1: every tree is; 0: the trees have to be tested. */
  tileVisibility(tile: ForestTreeTile): -1 | 0 | 1 {
    const p = this.planes,
      { min, max } = tile.centerBox;
    let inside: 0 | 1 = 1;
    for (let i = 0; i < 24; i += 4) {
      const nx = p[i],
        ny = p[i + 1],
        nz = p[i + 2],
        d = p[i + 3];
      const far = nx * (nx > 0 ? max.x : min.x) + ny * (ny > 0 ? max.y : min.y) + nz * (nz > 0 ? max.z : min.z) + d;
      if (far < -tile.maxRadius - EPSILON) return -1;
      const near = nx * (nx > 0 ? min.x : max.x) + ny * (ny > 0 ? min.y : max.y) + nz * (nz > 0 ? min.z : max.z) + d;
      if (near < -tile.minRadius + EPSILON) inside = 0;
    }
    return inside;
  }

  private nearest(tile: ForestTreeTile) {
    const { min, max } = tile.centerBox;
    return Math.hypot(
      Math.max(min.x - this.x, 0, this.x - max.x),
      Math.max(min.y - this.y, 0, this.y - max.y),
      Math.max(min.z - this.z, 0, this.z - max.z)
    );
  }

  private get mediumLimit() {
    return TREE_LOD_DISTANCES.medium * this.farScale;
  }

  qualityAt(distance: number): TreeQuality {
    const quality = treeQualityAtDistance(distance);
    return quality === "low" && distance < this.mediumLimit ? "medium" : quality;
  }

  /** The tier shared by all trees of the tile, or TREE_MIXED when a tier boundary may cross it. */
  tileTier(tile: ForestTreeTile): number {
    const { min, max } = tile.centerBox;
    const near = this.nearest(tile) - EPSILON;
    const far =
      EPSILON +
      Math.hypot(
        Math.max(this.x - min.x, max.x - this.x),
        Math.max(this.y - min.y, max.y - this.y),
        Math.max(this.z - min.z, max.z - this.z)
      );
    const medium = this.mediumLimit;
    if (near >= medium) return 0;
    if (near >= TREE_LOD_DISTANCES.high && far < medium) return 1;
    if (near >= TREE_LOD_DISTANCES.ultra && far < TREE_LOD_DISTANCES.high) return 2;
    if (far < TREE_LOD_DISTANCES.ultra) return 3;
    return TREE_MIXED;
  }

  /** A value no tree of the tile can rank below (see treeRank). */
  tileRankBound(tile: ForestTreeTile): number {
    const { min, max } = tile.centerBox;
    let left = Infinity,
      right = -Infinity,
      bottom = Infinity,
      top = -Infinity,
      front = true;
    for (let corner = 0; corner < 8 && front; corner++) {
      const depth = this.project(corner & 1 ? max.x : min.x, corner & 2 ? max.y : min.y, corner & 4 ? max.z : min.z);
      front = depth < -this.near;
      left = Math.min(left, this.px);
      right = Math.max(right, this.px);
      bottom = Math.min(bottom, this.py);
      top = Math.max(top, this.py);
    }
    // Behind the near plane the projected corners do not enclose the tile.
    const offset = front ? Math.max(left, 0, -right) ** 2 + Math.max(bottom, 0, -top) ** 2 : 0;
    return this.nearest(tile) * 0.9 * (1 + 0.15 * offset) * (1 - 1e-6) - EPSILON;
  }
}

/** Nearest and most central first; trees drawn by the previous update keep a small advantage. */
export const treeRank = (distance: number, px: number, py: number, selected: boolean) =>
  distance * (selected ? 0.9 : 1) * (1 + 0.15 * (px ** 2 + py ** 2));

/** Binary heap of whole tiles (index -1) and single trees by rank. Equal ranks: tiles first, then trees by id. */
export class TreeQueue {
  private readonly ranks: number[] = [];
  private readonly tiles: ForestTreeTile[] = [];
  private readonly indices: number[] = [];
  tile!: ForestTreeTile;
  index = -1;

  clear() {
    this.ranks.length = this.tiles.length = this.indices.length = 0;
  }

  private before(rank: number, tile: ForestTreeTile, index: number, at: number) {
    if (rank !== this.ranks[at]) return rank < this.ranks[at];
    const other = this.indices[at];
    if (index < 0 || other < 0) return index < 0 && other >= 0;
    return tile.sites[index].id.localeCompare(this.tiles[at].sites[other].id) < 0;
  }

  private move(from: number, to: number) {
    this.ranks[to] = this.ranks[from];
    this.tiles[to] = this.tiles[from];
    this.indices[to] = this.indices[from];
  }

  push(rank: number, tile: ForestTreeTile, index: number) {
    let at = this.ranks.length;
    this.ranks.push(rank);
    this.tiles.push(tile);
    this.indices.push(index);
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (!this.before(rank, tile, index, parent)) break;
      this.move(parent, at);
      at = parent;
    }
    this.ranks[at] = rank;
    this.tiles[at] = tile;
    this.indices[at] = index;
  }

  /** Moves the first entry to `tile` and `index`; false when the queue is empty. */
  pop(): boolean {
    if (!this.ranks.length) return false;
    this.tile = this.tiles[0];
    this.index = this.indices[0];
    const rank = this.ranks.pop()!,
      tile = this.tiles.pop()!,
      index = this.indices.pop()!,
      size = this.ranks.length;
    if (!size) return true;
    let at = 0;
    for (;;) {
      let child = at * 2 + 1;
      if (child >= size) break;
      if (child + 1 < size && this.before(this.ranks[child + 1], this.tiles[child + 1], this.indices[child + 1], child))
        child++;
      if (this.before(rank, tile, index, child)) break;
      this.move(child, at);
      at = child;
    }
    this.ranks[at] = rank;
    this.tiles[at] = tile;
    this.indices[at] = index;
    return true;
  }
}
