import * as THREE from "three";
import { CROP_ASSET_MANIFEST } from "@/buildings/landscape/cropAssetManifest";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { type CropAssets, type GroundAssets, loadCropAssets, loadGroundAssets } from "./cropAssets";
import { type CropPlan, type CropSurface, cropTileKey, cropTileRoom, planCropSteps } from "./cropFieldPlan";
import {
  type CropHabit,
  type CropKind,
  cropHabit,
  FALLOW_HABIT,
  type FieldKind,
  HEADLAND_HABIT,
  MEADOW_HABIT,
  TRODDEN_HABIT,
  type TurfKind
} from "./cropPeriod";
import {
  CLUMP_ATTRIBUTES,
  CLUMP_FLOATS,
  CROP_FADE,
  CROP_TILE_METERS,
  GROUND_PLANT_FADE,
  SIDE_PUSH,
  STAND_FADE,
  STAND_TILE_METERS,
  WEED_FLOATS,
  WEED_ROOM
} from "./cropPlanSettings";
import type { CropFurlong } from "./cropStrips";
import { type CropWeeds, createCropWeeds, instanced, weedSpriteGeometry } from "./cropWeeds";
import { planHeadland } from "./headlandPlan";

/** A tile's clumps reach this far over its sides, further where straw goes down, and over the crop's mean height. */
const CLUMP_REACH = { standing: 1.2, lodged: 1.8 } as const;
const CLUMP_RISE = 0.6;
/** Tiles are made nearest first, for about this long a frame; the view asks for further frames until none is missing. */
const TILE_BUDGET_MS = 1.5;
/** The fields themselves are planned and laid bundle by bundle, for about this long a frame. */
const BUILD_BUDGET_MS = 6;
/** A tile that is not from the pool also costs the renderer its first drawing. */
const NEW_TILES_PER_FRAME = 6;

/** The soil under a crop is drawn while the camera is this near to a bundle of its strips: further off the crop hides it. */
const FLOOR_RANGE = 60;
/** The soil's ridges run out at the level of the flat field, just over it. */
const SOIL_LIFT = 0.02;
/** What lies beside a crop's edge is looked up this far out. */
const BEYOND = 0.3;
/** The soil under a crop ends behind its side, or a line of it would show along the grass. */
const SOIL_INSET = SIDE_PUSH + 0.06;

/**
 * A camera down in the crop looks under the canopy. It sinks while the camera comes down from just over the ears to
 * `low` of the crop's height, and before the camera, which draws nothing nearer than a metre, comes in from the side.
 */
const SUNK = { over: 0.1, low: 0.6, outside: { start: 1.6, end: 1 } } as const;
const ease = (from: number, to: number, at: number) => {
  const t = Math.max(0, Math.min(1, (at - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
/** How far the canopy has sunk, 0..1, for a camera this high over the soil and this far inside the crop's edge. */
export const cropSunk = (height: number, eye: number, inside: number): number =>
  (1 - ease(height * SUNK.low, height + SUNK.over, eye)) * ease(-SUNK.outside.start, -SUNK.outside.end, inside);

/** The two pieces, each in squares of its own size within its own range. */
const PIECES = {
  cards: { meters: CROP_TILE_METERS, range: CROP_FADE.end + 1 },
  stand: { meters: STAND_TILE_METERS, range: STAND_FADE.end + 0.5 }
} as const;
type PieceName = keyof typeof PIECES;
/** A tile is given back a little further out than where it was made. */
const releaseRange = ({ meters, range }: { meters: number; range: number }) => range + meters / 2;
/** More tiles than can lie within a piece's range: its pool, and so its instances and memory, never grow past it. */
export const cropTileLimit = (piece: PieceName): number => {
  const { meters } = PIECES[piece];
  return Math.ceil((Math.PI * (releaseRange(PIECES[piece]) + meters * Math.SQRT2) ** 2) / meters ** 2);
};

interface Tile {
  key: number;
  x: number;
  z: number;
  ground: number;
  count: number;
  buffer?: THREE.InstancedInterleavedBuffer;
  /** None where a square holds weeds alone. */
  mesh?: THREE.Mesh<THREE.InstancedBufferGeometry>;
  /** The flowers among the clumps of cards. */
  weeds?: { plants: Float32Array; count: number };
}

export interface CropFields {
  group: THREE.Group;
  /** Makes and frees the clumps round the camera; `pending` asks for another frame. */
  update(camera: THREE.PerspectiveCamera): { changed: boolean; pending: boolean };
  /** The flat fields it is drawn in place of, hidden from then on. They stay pick targets. */
  cover(flat: readonly THREE.Object3D[]): void;
  /** How far the grass and the weeds of open ground have withered, 0..1. */
  setWinter(share: number): void;
  readonly drawn: boolean;
  /** Tiles in place, tiles ever made and clumps in place; flowers in place and how many of them are models. */
  readonly stats: Record<PieceName, { tiles: number; made: number; clumps: number }> & { weeds: CropWeeds["stats"] };
  dispose(): void;
}

const noPick = () => {};
const GROUND_HABITS = {
  fallow: FALLOW_HABIT,
  headland: HEADLAND_HABIT,
  meadow: MEADOW_HABIT,
  trodden: TRODDEN_HABIT
} as const;
/** Grass on the scene's own flat surfaces has no strips of its own. */
const isTurf = (kind: FieldKind): kind is TurfKind => kind === "headland" || kind === "meadow" || kind === "trodden";

/**
 * One crop on its strips, the ploughed fallow, or the grass of the headlands (docs/plan/ce-meshless-crop-fields.md). Until
 * its files are loaded, and when they cannot be, the group is empty and the flat fields show.
 */
export function createCropFields(
  kind: FieldKind,
  furlongs: readonly CropFurlong[],
  options: {
    /** Tints by strip number, linear. */
    tintOf: (strip: number) => readonly [number, number, number];
    /** The finished ground on relief, in plan metres; level at `datum` without it. */
    heightAt?: (point: Point) => number;
    origin: readonly [number, number];
    datum: number;
    /** The crop of the town's time; the old landraces' without it. */
    habit?: CropHabit;
    /** How green a strip of the fallow is, 0..1: the share of its weeds. */
    weediness?: (strip: number) => number;
    /** The arable the headlands are part of, `furlongs` then being all the strips on it, or the meadow. */
    arable?: readonly VectorPolygon[];
    /** Whether a plan point lies on any strip of the arable: a crop's soil ends at its stalks where none lies beyond. */
    ploughed?: (x: number, y: number) => boolean;
    /** Draws no soil under the crop: it stands in water, or on ground drawn otherwise. */
    floorless?: boolean;
    /** Depth offset units of the flat surfaces it takes the place of, when they are drawn with one. */
    groundOffset?: number;
    /** The fields of one view still being laid, which share it: one is laid at a time, so a frame costs one budget. */
    turns?: Set<object>;
    /** Asks for a frame once there is more to draw. */
    onLoaded?: () => void;
  }
): CropFields {
  const group = new THREE.Group();
  group.name = `ce-${kind}`;
  const turfed = isTurf(kind) ? kind : undefined,
    corn = kind === "fallow" || isTurf(kind) ? undefined : kind,
    habit = options.habit ?? (corn ? cropHabit(corn, undefined) : GROUND_HABITS[kind as keyof typeof GROUND_HABITS]),
    reach = habit.lodges ? CLUMP_REACH.lodged : CLUMP_REACH.standing,
    top = habit.height + CLUMP_RISE;
  const layers = (Object.keys(PIECES) as PieceName[]).map(piece => ({
      piece,
      ...PIECES[piece],
      ...(corn ? {} : { range: piece === "cards" ? GROUND_PLANT_FADE.end + 1 : PIECES.stand.range }),
      tiles: new Map<number, Tile>(),
      pool: [] as Tile[],
      made: 0
    })),
    local = new THREE.Vector3(),
    surfaces: THREE.BufferGeometry[] = [],
    materials: THREE.Material[] = [],
    floors: THREE.Mesh[] = [],
    /** Grass on the scene's own flat surfaces, whose geometry it borrows. */
    overlays: THREE.Mesh[] = [];
  const turns = options.turns ?? new Set<object>();
  let state: "idle" | "loading" | "laying" | "drawn" | "failed" | "disposed" = "idle",
    /** What is still to be laid, a bundle or so at a step. */
    work: Generator<void, void> | undefined,
    flat: readonly THREE.Object3D[] = [],
    plan: CropPlan | undefined,
    turf: THREE.Material | undefined,
    weedPieces: THREE.BufferGeometry[] = [],
    weeds: CropWeeds | undefined,
    sunk: { value: number } | undefined,
    withered: { value: number } | undefined,
    winter = 0;
  const pieces: Partial<Record<PieceName, { geometry: THREE.BufferGeometry; material: THREE.Material }>> = {},
    used: { textures: Record<string, THREE.Texture>; users: number }[] = [];
  const use = (assets: (typeof used)[number]) => {
    assets.users++;
    used.push(assets);
  };

  const addMesh = <G extends THREE.BufferGeometry>(geometry: G, material: THREE.Material, name: string) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.raycast = noPick;
    mesh.receiveShadow = true;
    // Drawn into the shadow map the crop would cost as much again and only darken itself.
    mesh.userData.castsNoShadow = true;
    return mesh;
  };

  const float = (values: number[], size: number) => new THREE.Float32BufferAttribute(values, size);
  const layTurf = () => {
    for (const mesh of overlays.splice(0)) mesh.removeFromParent();
    if (!turf) return;
    group.updateWorldMatrix(true, false);
    for (const object of flat) {
      if (!(object instanceof THREE.Mesh)) continue;
      const mesh = addMesh(object.geometry as THREE.BufferGeometry, turf, `${kind}-turf`);
      mesh.position.copy(object.position);
      overlays.push(mesh);
      group.add(mesh);
    }
  };
  const hideFlat = () => {
    for (const object of flat) object.visible = false;
    if (turfed) layTurf();
  };

  const plantWeeds = (
    { weeds: models }: Pick<CropAssets, "weeds">,
    sprites: THREE.Material,
    weedModels: THREE.Material,
    picture: THREE.BufferGeometry
  ) => {
    const plants = models.map(model => model.clone());
    weedPieces = [picture, ...plants];
    weeds = createCropWeeds(
      { piece: picture, addMesh: geometry => addMesh(geometry, sprites, `${kind}-weeds`) },
      plants.map(piece => ({ piece, addMesh: geometry => addMesh(geometry, weedModels, `${kind}-weedmodels`) })),
      group,
      top
    );
  };

  const lay = (steps: Generator<void, void>) => {
    work = steps;
    turns.add(steps);
  };
  /** Lays more of the fields when it is their turn; true while some are missing. */
  const goOn = (): boolean => {
    if (!work) return false;
    if (turns.values().next().value !== work) return true;
    const until = performance.now() + BUILD_BUDGET_MS;
    try {
      do {
        if (!work.next().done) continue;
        turns.delete(work);
        work = undefined;
        return false;
      } while (performance.now() < until);
      return true;
    } catch (error) {
      if (work) turns.delete(work);
      work = undefined;
      console.warn(`The ${kind} could not be laid.`, error);
      if (state === "laying") {
        // The flat fields still show.
        state = "failed";
        group.clear();
      }
      return false;
    }
  };

  function* showCrop(crop: CropKind, assets: CropAssets): Generator<void, void> {
    use(assets);
    const { sunk: sinking, ...made } = assets.createMaterials(habit, options.groundOffset);
    sunk = sinking;
    materials.push(...(Object.values(made) as THREE.Material[]));
    pieces.cards = { geometry: assets.cards.clone(), material: made.cards };
    pieces.stand = { geometry: assets.stand.clone(), material: made.stand };
    const facts = CROP_ASSET_MANIFEST.crops[crop].weeds;
    if (facts && made.weeds && made.weedModels && Object.values(habit.weeds).some(share => share > 0))
      // The picture from above lies at the height of the flowers.
      plantWeeds(assets, made.weeds, made.weedModels, weedSpriteGeometry(facts, facts.sprite.topMeters - 0.07));
    yield;
    plan = yield* planCropSteps(furlongs, options.tintOf, options.heightAt, options.origin, options.datum, habit);
    for (const { canopy, sides } of habit.sparse ? [] : plan.surfaces) {
      if (canopy.index.length) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", float(canopy.position, 3));
        geometry.setAttribute("push", float(canopy.push, 4));
        geometry.setAttribute("crop", float(canopy.crop, 4));
        geometry.setIndex(canopy.index);
        geometry.computeVertexNormals();
        geometry.computeBoundingSphere();
        surfaces.push(geometry);
        const mesh = addMesh(geometry, made.canopy, `${kind}-canopy`);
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
        geometry.computeBoundingSphere();
        surfaces.push(geometry);
        group.add(addMesh(geometry, made.sides, `${kind}-sides`));
      }
      yield;
    }
  }

  /** The ridges' soil under the canopy of a bundle, or bare: the canopy's facets, let down by the crop's height. */
  const soilOf = ({ furlong, canopy }: CropSurface, bare: boolean) => {
    const angle = furlongs[furlong].angle,
      [cos, sin] = [Math.cos(angle), -Math.sin(angle)],
      { position, push, crop } = canopy,
      down = [...position],
      ways = [...push],
      strips = [...crop],
      ploughed = (!bare && options.ploughed) || (() => true);
    for (let i = 0; i < push.length / 4; i++) {
      down[i * 3 + 1] += SOIL_LIFT - (bare ? 0 : push[i * 4 + 3]);
      // At an open edge the light comes in from the side.
      const [inX, inZ] = [push[i * 4], push[i * 4 + 1]],
        open = inX || inZ ? 1 : 0;
      if (open) {
        const reach = BEYOND / Math.hypot(inX, inZ),
          x = position[i * 3] - inX * reach + options.origin[0],
          y = options.origin[1] - position[i * 3 + 2] + inZ * reach;
        if (!ploughed(x, y)) {
          down[i * 3] += inX * SOIL_INSET;
          down[i * 3 + 2] += inZ * SOIL_INSET;
        }
      }
      ways.splice(i * 4, 4, cos, sin, push[i * 4 + 2], open);
      if (bare) strips[i * 4 + 3] += 0.99 * (options.weediness?.(crop[i * 4 + 3]) ?? 1);
      else strips.splice(i * 4, 3, 1, 1, 1);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", float(down, 3));
    geometry.setAttribute("push", float(ways, 4));
    geometry.setAttribute("crop", float(strips, 4));
    geometry.setIndex(canopy.index);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    surfaces.push(geometry);
    return geometry;
  };

  function* showGround(assets: GroundAssets): Generator<void, void> {
    use(assets);
    const { winter: share, ...made } = assets.createMaterials(options.groundOffset, turfed);
    withered = share;
    withered.value = winter;
    materials.push(...(Object.values(made) as THREE.Material[]));
    plantWeeds(assets, made.weeds, made.weedModels, weedSpriteGeometry(CROP_ASSET_MANIFEST.ground.weeds, 0.12));
    yield;
    if (turfed) {
      turf = made.turf;
      const strips = furlongs.flatMap(f => f.strips);
      plan = planHeadland(options.arable ?? [], strips, options.heightAt, options.datum, habit);
      return;
    }
    pieces.stand = { geometry: assets.clods.clone(), material: made.clods };
    plan = yield* planCropSteps(
      furlongs,
      options.tintOf,
      options.heightAt,
      options.origin,
      options.datum,
      habit,
      options.weediness
    );
    for (const surface of plan.surfaces) {
      if (surface.canopy.index.length) group.add(addMesh(soilOf(surface, true), made.soil, "fallow-soil"));
      yield;
    }
  }

  /** Soil at the feet of a crop that stands already. */
  function* showFloor(assets: GroundAssets): Generator<void, void> {
    use(assets);
    const { floor, winter: _, ...others } = assets.createMaterials(options.groundOffset);
    for (const material of Object.values(others) as THREE.Material[]) material.dispose();
    materials.push(floor);
    for (const surface of plan!.surfaces) {
      if (!surface.canopy.index.length) continue;
      const mesh = addMesh(soilOf(surface, false), floor, `${kind}-floor`);
      mesh.visible = false;
      // Last: the crop hides nearly all of it.
      mesh.renderOrder = 1;
      floors.push(mesh);
      group.add(mesh);
      yield;
    }
  }

  /** The fields in place of the flat ones once all are laid, then the soil under a crop. */
  function* showFields(loaded: CropAssets | GroundAssets): Generator<void, void> {
    if (corn) yield* showCrop(corn, loaded as CropAssets);
    else yield* showGround(loaded as GroundAssets);
    state = "drawn";
    hideFlat();
    if (!corn || habit.sparse || options.floorless) return;
    loadGroundAssets()?.then(
      ground => {
        if (state !== "drawn") return;
        lay(showFloor(ground));
        options.onLoaded?.();
      },
      error => console.warn(`The soil under the ${kind} could not be loaded.`, error)
    );
  }

  const start = () => {
    const loading = corn ? loadCropAssets(corn) : loadGroundAssets();
    if (!loading) return;
    state = "loading";
    loading.then(
      loaded => {
        if (state !== "loading") return;
        state = "laying";
        lay(showFields(loaded));
        options.onLoaded?.();
      },
      error => {
        if (state !== "loading") return;
        state = "failed";
        console.warn(`The ${kind} could not be loaded; the fields stay flat.`, error);
      }
    );
  };

  const newTile = (layer: (typeof layers)[number]): Tile => {
    layer.made++;
    const plants = weeds && layer.piece === "cards" && new Float32Array(WEED_ROOM * WEED_FLOATS),
      blank = { key: 0, x: 0, z: 0, ground: 0, count: 0, weeds: plants ? { plants, count: 0 } : undefined },
      piece = pieces[layer.piece];
    if (!piece) return blank;
    const buffer = new THREE.InstancedInterleavedBuffer(
        new Float32Array(cropTileRoom(layer.meters) * CLUMP_FLOATS),
        CLUMP_FLOATS
      ),
      geometry = instanced(piece.geometry, buffer, CLUMP_ATTRIBUTES);
    geometry.boundingBox = new THREE.Box3();
    geometry.boundingSphere = new THREE.Sphere();
    return { ...blank, buffer, mesh: addMesh(geometry, piece.material, `${kind}-${layer.piece}`) };
  };

  const fill = (layer: (typeof layers)[number], key: number, ix: number, iy: number) => {
    const { meters } = layer,
      tile = layer.pool.pop() ?? newTile(layer),
      { mesh, buffer } = tile,
      ground = plan!.tileGround(ix, iy, meters);
    tile.key = key;
    tile.x = (ix + 0.5) * meters - options.origin[0];
    tile.z = options.origin[1] - (iy + 0.5) * meters;
    tile.ground = ground;
    if (mesh && buffer) {
      const { count, low, high } = plan!.fillTile(ix, iy, meters, buffer.array as Float32Array),
        { geometry } = mesh,
        side = meters / 2 + reach;
      tile.count = geometry.instanceCount = count;
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0, count * CLUMP_FLOATS);
      buffer.needsUpdate = true;
      geometry.boundingBox!.min.set(-side, low - 0.5, -side);
      geometry.boundingBox!.max.set(side, high + top, side);
      geometry.boundingBox!.getBoundingSphere(geometry.boundingSphere!);
      mesh.position.set(tile.x, ground, tile.z);
      if (count) group.add(mesh);
    }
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
      if (state === "drawn") hideFlat();
    },
    setWinter(share) {
      winter = share;
      if (withered) withered.value = share;
    },
    update(camera) {
      if (state === "idle") start();
      const laid = !!work,
        laying = goOn();
      if (state !== "drawn") return { changed: laid, pending: laying };
      group.updateWorldMatrix(true, false);
      group.worldToLocal(local.copy(camera.position));
      const missing: { layer: (typeof layers)[number]; distance: number; key: number; ix: number; iy: number }[] = [],
        px = local.x + options.origin[0],
        py = options.origin[1] - local.z;
      let changed = laid;
      if (sunk && !habit.sparse) {
        const here = plan!.standingAt(px, py),
          next = here ? cropSunk(habit.height, local.y - here.soil, here.inside) : 0;
        changed = next !== sunk.value;
        sunk.value = next;
      }
      for (const mesh of floors) {
        const { center, radius } = mesh.geometry.boundingSphere!,
          near = center.distanceTo(local) < radius + FLOOR_RANGE;
        changed ||= near !== mesh.visible;
        mesh.visible = near;
      }
      for (const layer of layers) {
        const { tiles, meters, range } = layer;
        // The headlands have no pieces, only weeds.
        if (!pieces[layer.piece] && layer.piece === "stand") continue;
        for (const tile of tiles.values()) {
          if (distanceTo(tile.x, tile.z, tile.ground, meters) <= releaseRange(layer)) continue;
          tile.mesh?.removeFromParent();
          tiles.delete(tile.key);
          layer.pool.push(tile);
          changed = true;
        }
        for (let ix = Math.floor((px - range) / meters); ix <= Math.floor((px + range) / meters); ix++)
          for (let iy = Math.floor((py - range) / meters); iy <= Math.floor((py + range) / meters); iy++) {
            const key = cropTileKey(ix, iy);
            if (tiles.has(key) || !plan!.hasTile(ix, iy, meters)) continue;
            const x = (ix + 0.5) * meters - options.origin[0],
              z = options.origin[1] - (iy + 0.5) * meters,
              distance = distanceTo(x, z, plan!.tileGround(ix, iy, meters), meters);
            if (distance < range) missing.push({ layer, distance, key, ix, iy });
          }
      }
      const moveWeeds = (stale: boolean) => !!weeds?.update(layers[0].tiles.values(), local, stale);
      if (!missing.length) return { changed: moveWeeds(changed) || changed, pending: laying };
      missing.sort((a, b) => a.distance - b.distance);
      const started = performance.now();
      let next = 0,
        fresh = 0;
      do {
        const { layer, key, ix, iy } = missing[next++];
        if (!layer.pool.length) fresh++;
        fill(layer, key, ix, iy);
      } while (next < missing.length && fresh < NEW_TILES_PER_FRAME && performance.now() - started < TILE_BUDGET_MS);
      moveWeeds(true);
      return { changed: true, pending: laying || next < missing.length };
    },
    dispose() {
      if (state === "disposed") return;
      state = "disposed";
      if (work) turns.delete(work);
      work = undefined;
      for (const { tiles, pool } of layers) {
        for (const { mesh } of [...tiles.values(), ...pool]) mesh?.geometry.dispose();
        tiles.clear();
        pool.length = 0;
      }
      for (const geometry of surfaces) geometry.dispose();
      weeds?.dispose();
      for (const geometry of [...Object.values(pieces).map(piece => piece.geometry), ...weedPieces]) geometry.dispose();
      for (const material of materials) material.dispose();
      for (const assets of used)
        if (--assets.users === 0) for (const map of Object.values(assets.textures)) map.dispose();
      group.clear();
      group.removeFromParent();
      for (const object of flat) object.visible = true;
      flat = [];
    }
  };
}
