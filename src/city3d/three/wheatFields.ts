import * as THREE from "three";
import type { Point } from "@/city-editor/types/primitives";
import { loadWheatAssets, type WheatAssets } from "./wheatAssets";
import {
  planWheat,
  WHEAT_CLUMP_FLOATS,
  WHEAT_FADE,
  WHEAT_STAND_FADE,
  WHEAT_STAND_TILE_METERS,
  WHEAT_TILE_METERS,
  WHEAT_WEED_FLOATS,
  WHEAT_WEED_ROOM,
  type WheatFurlong,
  type WheatPlan,
  wheatTileKey,
  wheatTileRoom
} from "./wheatFieldPlan";
import type { WheatMaterials } from "./wheatMaterials";
import { type WheatHabit, wheatHabit } from "./wheatPeriod";
import { createWheatWeeds, instanced, type WheatWeeds, weedSpriteGeometry } from "./wheatWeeds";

/** A tile's clumps reach this far over its sides, further where straw goes down, and over the crop's mean height. */
const CLUMP_REACH = { standing: 1.2, lodged: 1.8 } as const;
const CLUMP_RISE = 0.6;
/** Tiles are made nearest first, for about this long a frame; the view asks for further frames until none is missing. */
const TILE_BUDGET_MS = 1.5;
/** A tile that is not from the pool also costs the renderer its first drawing. */
const NEW_TILES_PER_FRAME = 6;

/** The two pieces, each in squares of its own size within its own range. */
const PIECES = {
  cards: { meters: WHEAT_TILE_METERS, range: WHEAT_FADE.end + 1 },
  stand: { meters: WHEAT_STAND_TILE_METERS, range: WHEAT_STAND_FADE.end + 0.5 }
} as const;
type PieceName = keyof typeof PIECES;
/** A tile is given back a little further out than where it was made. */
const releaseRange = ({ meters, range }: (typeof PIECES)[PieceName]) => range + meters / 2;
/** More tiles than can lie within a piece's range: its pool, and so its instances and memory, never grow past it. */
export const wheatTileLimit = (piece: PieceName): number => {
  const { meters } = PIECES[piece];
  return Math.ceil((Math.PI * (releaseRange(PIECES[piece]) + meters * Math.SQRT2) ** 2) / meters ** 2);
};

interface Tile {
  key: number;
  x: number;
  z: number;
  ground: number;
  count: number;
  buffer: THREE.InstancedInterleavedBuffer;
  mesh: THREE.Mesh<THREE.InstancedBufferGeometry>;
  /** The flowers among the clumps of cards. */
  weeds?: { plants: Float32Array; count: number };
}

export interface WheatFields {
  group: THREE.Group;
  /** Makes and frees the clumps round the camera; `pending` asks for another frame. */
  update(camera: THREE.PerspectiveCamera): { changed: boolean; pending: boolean };
  /** The flat fields the wheat stands on: hidden while it is drawn. They stay pick targets. */
  cover(flat: readonly THREE.Object3D[]): void;
  readonly drawn: boolean;
  /** Tiles in place, tiles ever made and clumps in place; flowers in place and how many of them are models. */
  readonly stats: Record<PieceName, { tiles: number; made: number; clumps: number }> & { weeds: WheatWeeds["stats"] };
  dispose(): void;
}

const noPick = () => {};

/**
 * Wheat on the strips of the winter corn (docs/plan/ce-meshless-wheat-field.md). Until its files are loaded, and when they
 * cannot be, the group is empty and the flat fields show.
 */
export function createWheatFields(
  furlongs: readonly WheatFurlong[],
  options: {
    /** Tints by strip number, linear. */
    tintOf: (strip: number) => readonly [number, number, number];
    /** The finished ground on relief, in plan metres; level at `datum` without it. */
    heightAt?: (point: Point) => number;
    origin: readonly [number, number];
    datum: number;
    /** The wheat of the town's time; the old landraces' without it. */
    habit?: WheatHabit;
    /** Depth offset units of the flat strips, when they are drawn with one. */
    groundOffset?: number;
    /** Asks for a frame once the wheat can be drawn. */
    onLoaded?: () => void;
  }
): WheatFields {
  const group = new THREE.Group();
  group.name = "ce-wheat";
  const habit = options.habit ?? wheatHabit(undefined),
    reach = habit.lodges ? CLUMP_REACH.lodged : CLUMP_REACH.standing,
    top = habit.height + CLUMP_RISE;
  const layers = (Object.keys(PIECES) as PieceName[]).map(piece => ({
      piece,
      ...PIECES[piece],
      release: releaseRange(PIECES[piece]),
      tiles: new Map<number, Tile>(),
      pool: [] as Tile[],
      made: 0
    })),
    local = new THREE.Vector3(),
    surfaces: THREE.BufferGeometry[] = [];
  let state: "idle" | "loading" | "drawn" | "failed" | "disposed" = "idle",
    flat: readonly THREE.Object3D[] = [],
    plan: WheatPlan | undefined,
    assets: WheatAssets | undefined,
    materials: WheatMaterials | undefined,
    pieces: Record<PieceName, THREE.BufferGeometry> | undefined,
    weedPieces: THREE.BufferGeometry[] = [],
    weeds: WheatWeeds | undefined;

  const addMesh = <G extends THREE.BufferGeometry>(geometry: G, material: THREE.Material, name: string) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.raycast = noPick;
    mesh.receiveShadow = true;
    // Drawn into the shadow map the crop would cost as much again and only darken itself.
    mesh.userData.castsNoShadow = true;
    return mesh;
  };

  const show = (loaded: WheatAssets) => {
    assets = loaded;
    assets.users++;
    materials = assets.createMaterials(habit, options.groundOffset);
    pieces = { cards: assets.cards.clone(), stand: assets.stand.clone() };
    if (Object.values(habit.weeds).some(share => share > 0)) {
      const { weeds: sprites, weedModels } = materials,
        [picture, ...models] = [weedSpriteGeometry(), ...assets.weeds.map(model => model.clone())];
      weedPieces = [picture, ...models];
      weeds = createWheatWeeds(
        { piece: picture, addMesh: geometry => addMesh(geometry, sprites, "wheat-weeds") },
        models.map(piece => ({ piece, addMesh: geometry => addMesh(geometry, weedModels, "wheat-weedmodels") })),
        group,
        top
      );
    }
    plan = planWheat(furlongs, options.tintOf, options.heightAt, options.origin, options.datum, habit);
    const float = (values: number[], size: number) => new THREE.Float32BufferAttribute(values, size);
    for (const { canopy, sides } of plan.surfaces) {
      if (canopy.index.length) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", float(canopy.position, 3));
        geometry.setAttribute("push", float(canopy.push, 4));
        geometry.setAttribute("crop", float(canopy.crop, 4));
        geometry.setIndex(canopy.index);
        geometry.computeVertexNormals();
        surfaces.push(geometry);
        const mesh = addMesh(geometry, materials.canopy, "wheat-canopy");
        // First, so that the cards' lower parts fail the depth test instead of being shaded.
        mesh.renderOrder = -1;
        group.add(mesh);
      }
      if (sides.index.length) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", float(sides.position, 3));
        geometry.setAttribute("crop", float(sides.crop, 4));
        geometry.setAttribute("push", float(sides.push, 2));
        geometry.setAttribute("edge", float(sides.edge, 2));
        geometry.setIndex(sides.index);
        surfaces.push(geometry);
        group.add(addMesh(geometry, materials.sides, "wheat-sides"));
      }
    }
    for (const geometry of surfaces) geometry.computeBoundingSphere();
    state = "drawn";
    for (const object of flat) object.visible = false;
  };

  const start = () => {
    const loading = loadWheatAssets();
    if (!loading) return;
    state = "loading";
    loading.then(
      loaded => {
        if (state !== "loading") return;
        show(loaded);
        options.onLoaded?.();
      },
      error => {
        if (state !== "loading") return;
        state = "failed";
        console.warn("The wheat could not be loaded; the fields stay flat.", error);
      }
    );
  };

  const newTile = (layer: (typeof layers)[number]): Tile => {
    layer.made++;
    const buffer = new THREE.InstancedInterleavedBuffer(
        new Float32Array(wheatTileRoom(layer.meters) * WHEAT_CLUMP_FLOATS),
        WHEAT_CLUMP_FLOATS
      ),
      piece = pieces![layer.piece],
      geometry = instanced(piece, buffer, ["clumpPlace", "clumpShape", "clumpTint"]);
    geometry.boundingBox = new THREE.Box3();
    geometry.boundingSphere = new THREE.Sphere();
    const mesh = addMesh(geometry, materials![layer.piece], `wheat-${layer.piece}`);
    const plants = weeds && layer.piece === "cards" && new Float32Array(WHEAT_WEED_ROOM * WHEAT_WEED_FLOATS);
    return { key: 0, x: 0, z: 0, ground: 0, count: 0, buffer, mesh, weeds: plants ? { plants, count: 0 } : undefined };
  };

  const fill = (layer: (typeof layers)[number], key: number, ix: number, iy: number) => {
    const { meters } = layer,
      tile = layer.pool.pop() ?? newTile(layer),
      { count, low, high, ground } = plan!.fillTile(ix, iy, meters, tile.buffer.array as Float32Array),
      { mesh, buffer } = tile,
      { geometry } = mesh,
      side = meters / 2 + reach;
    tile.key = key;
    tile.x = (ix + 0.5) * meters - options.origin[0];
    tile.z = options.origin[1] - (iy + 0.5) * meters;
    tile.ground = ground;
    tile.count = geometry.instanceCount = count;
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(0, count * WHEAT_CLUMP_FLOATS);
    buffer.needsUpdate = true;
    geometry.boundingBox!.min.set(-side, low - 0.5, -side);
    geometry.boundingBox!.max.set(side, high + top, side);
    geometry.boundingBox!.getBoundingSphere(geometry.boundingSphere!);
    mesh.position.set(tile.x, ground, tile.z);
    if (count) group.add(mesh);
    if (tile.weeds) tile.weeds.count = plan!.fillWeeds(ix, iy, tile.weeds.plants);
    layer.tiles.set(key, tile);
  };

  /** How near the camera is to where the tile's clumps can be. */
  const distanceTo = (x: number, z: number, ground: number, meters: number) =>
    Math.hypot(
      Math.max(0, Math.abs(local.x - x) - meters / 2),
      Math.max(0, local.y - ground - top),
      Math.max(0, Math.abs(local.z - z) - meters / 2)
    );

  return {
    group,
    get drawn() {
      return state === "drawn";
    },
    get stats() {
      const of = ({ tiles, made }: (typeof layers)[number]) => ({
        tiles: tiles.size,
        made,
        clumps: [...tiles.values()].reduce((n, tile) => n + tile.count, 0)
      });
      return { cards: of(layers[0]), stand: of(layers[1]), weeds: weeds?.stats ?? { plants: 0, models: 0 } };
    },
    cover(next) {
      flat = next;
      if (state === "drawn") for (const object of flat) object.visible = false;
    },
    update(camera) {
      if (state === "idle") start();
      if (state !== "drawn") return { changed: false, pending: false };
      group.updateWorldMatrix(true, false);
      group.worldToLocal(local.copy(camera.position));
      const missing: { layer: (typeof layers)[number]; distance: number; key: number; ix: number; iy: number }[] = [],
        px = local.x + options.origin[0],
        py = options.origin[1] - local.z;
      let changed = false;
      for (const layer of layers) {
        const { tiles, meters, range } = layer;
        for (const tile of tiles.values()) {
          if (distanceTo(tile.x, tile.z, tile.ground, meters) <= layer.release) continue;
          tile.mesh.removeFromParent();
          tiles.delete(tile.key);
          layer.pool.push(tile);
          changed = true;
        }
        for (let ix = Math.floor((px - range) / meters); ix <= Math.floor((px + range) / meters); ix++)
          for (let iy = Math.floor((py - range) / meters); iy <= Math.floor((py + range) / meters); iy++) {
            const key = wheatTileKey(ix, iy);
            if (tiles.has(key) || !plan!.hasTile(ix, iy, meters)) continue;
            const x = (ix + 0.5) * meters - options.origin[0],
              z = options.origin[1] - (iy + 0.5) * meters,
              distance = distanceTo(x, z, plan!.tileGround(ix, iy, meters), meters);
            if (distance < range) missing.push({ layer, distance, key, ix, iy });
          }
      }
      const plantWeeds = (stale: boolean) => !!weeds?.update(layers[0].tiles.values(), local, stale);
      if (!missing.length) return { changed: plantWeeds(changed) || changed, pending: false };
      missing.sort((a, b) => a.distance - b.distance);
      const started = performance.now();
      let next = 0,
        fresh = 0;
      do {
        const { layer, key, ix, iy } = missing[next++];
        if (!layer.pool.length) fresh++;
        fill(layer, key, ix, iy);
      } while (next < missing.length && fresh < NEW_TILES_PER_FRAME && performance.now() - started < TILE_BUDGET_MS);
      plantWeeds(true);
      return { changed: true, pending: next < missing.length };
    },
    dispose() {
      if (state === "disposed") return;
      state = "disposed";
      for (const { tiles, pool } of layers) {
        for (const { mesh } of [...tiles.values(), ...pool]) mesh.geometry.dispose();
        tiles.clear();
        pool.length = 0;
      }
      for (const geometry of surfaces) geometry.dispose();
      weeds?.dispose();
      for (const geometry of [...Object.values(pieces ?? {}), ...weedPieces]) geometry.dispose();
      for (const material of Object.values(materials ?? {})) (material as THREE.Material).dispose();
      if (assets && --assets.users === 0) for (const map of Object.values(assets.textures)) map.dispose();
      group.clear();
      group.removeFromParent();
      for (const object of flat) object.visible = true;
      flat = [];
    }
  };
}
