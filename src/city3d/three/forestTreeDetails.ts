import * as THREE from "three";
import { TREE_QUALITIES, type TreeQuality, treeQualityAtPixels } from "@/buildings/landscape/treeQuality";
import { type TreeSpecies, treeLodProfile } from "@/buildings/landscape/trees";
import { drawableTree, markVariant } from "@/city3d/adoption";
import { type TreeSeason, treeLookOptions } from "@/city3d/treeSeason";
import { type BvDefinition, createBvPrototypeCache } from "./bvInstances";
import {
  createForestTreeTiles,
  type ForestTreeSite,
  type ForestTreeTile,
  previousTreeTierAt,
  TREE_HIDDEN,
  TREE_MIXED,
  TreeQueue,
  TreeView,
  treeRank,
  treeTierAt
} from "./forestTreeTiles";
import { TreeInstanceBuffer } from "./treeInstanceBuffer";

export type { ForestTreeSite } from "./forestTreeTiles";

export const FOREST_TREE_DETAIL_LIMIT = { trees: 16, species: 4, enterPixels: 60, exitPixels: 48 } as const;
const ULTRA = TREE_QUALITIES.indexOf("ultra");
/** Pause before files that failed to load are asked for again. */
const RETRY_MS = 30_000;
type Lease = NonNullable<ReturnType<ReturnType<typeof createBvPrototypeCache>["acquire"]>>;
interface Model {
  /** Tells apart what a caster looked like in shadow keys. */
  serial: number;
  /** Species and look: the prototype a bounded slot holds. */
  species: string;
  lease: Lease;
  triangles: number;
  /** Trees that cast a shadow, then trees that do not. */
  buffers: [TreeInstanceBuffer, TreeInstanceBuffer];
}
interface Budget {
  triangles: number;
  calls: number;
  shadowTriangles: number;
}

/**
 * Detailed BV silhouettes replace the same stable forest candidates, never add a second tree.
 * A season draws each species in its look of the month; one look is one prototype.
 * `onModelsLoaded` is called when a tree drawn by its stand-in can be drawn by its adopted model at the next update.
 */
export function createForestTreeDetails(
  parent: THREE.Group,
  treeLimit?: number,
  initialSeason?: TreeSeason,
  onModelsLoaded?: () => void,
  /** How much larger than usual the trees are: they keep their leaves that much farther away. */
  farScale = 1
) {
  let season = initialSeason;
  /** Prototype identity of a species this month: the bounded slots count prototypes, not species. */
  const lookKey = (species: TreeSpecies) => species + treeLookOptions(season?.look(species)).suffix;
  const group = new THREE.Group();
  group.name = "forest-bv-trees";
  parent.add(group);
  const cache = createBvPrototypeCache();
  const models = new Map<string, Model>();
  /** Generic instances masked by a detailed tree, restored from the packed placements. */
  let masked: { tile: ForestTreeTile; index: number }[] = [];
  /** Bounded trees drawn by the last update. Quality-first tiles keep their own previous tiers. */
  let selected = new Map<string, TreeQuality>();
  let disposed = false;
  let frame = 0;
  let serial = 0;
  /** Looks whose files were asked for, and when to ask again. */
  const requests = new Map<string, number>();
  const view = new TreeView(farScale),
    queue = new TreeQueue(),
    offscreenQueue = new TreeQueue();
  const looseTiles = new WeakMap<readonly ForestTreeSite[], ForestTreeTile[]>();
  const capacity = Math.max(1, treeLimit ?? FOREST_TREE_DETAIL_LIMIT.trees);
  const freeModel = (key: string, model: Model) => {
    for (const buffer of model.buffers) buffer.dispose();
    model.lease.release();
    models.delete(key);
  };
  const request = (key: string, load: () => Promise<void> | null) => {
    if ((requests.get(key) ?? 0) > performance.now()) return;
    const loading = load();
    if (!loading) return;
    requests.set(key, Infinity);
    loading.then(
      () => {
        if (!disposed) onModelsLoaded?.();
      },
      error => {
        requests.set(key, performance.now() + RETRY_MS);
        console.warn(`Tree model ${key}:`, error);
      }
    );
  };
  const getModel = (species: TreeSpecies, quality: TreeQuality): Model | undefined => {
    const look = treeLookOptions(season?.look(species));
    const { variant, replaces, files } = drawableTree(species, quality, look.options);
    if (files) request(`${species}:${quality}${look.suffix}`, () => files.load(look.options));
    const key = variant.id + look.suffix;
    const hit = models.get(key);
    if (hit) {
      models.delete(key);
      models.set(key, hit);
      return hit;
    }
    // The variant id names the adopted author, so a changed adoption never reuses a cached prototype;
    // the look suffix keeps each month's appearance apart (§8.3).
    const definition: BvDefinition = {
      id: `forest-tree:${key}`,
      cacheKey: key,
      create: () => variant.create(look.options)
    };
    const lease = cache.acquire(definition);
    if (!lease) return;
    const geometry = lease.geometry,
      positions = geometry.getAttribute("position");
    // Cards reach past the leaves drawn on them, so such a model states its visible size.
    const extent = geometry.userData.treeExtent as { radius: number; height: number } | undefined;
    let radius = extent?.radius ?? 0;
    if (!extent)
      for (let i = 0; i < positions.count; i++)
        radius = Math.max(radius, Math.hypot(positions.getX(i), positions.getZ(i)));
    const height = extent?.height ?? lease.bounds.max.y;
    if (radius <= 0 || height <= 0) {
      lease.release();
      return;
    }
    // Fit a unit crown radius and ten metres above the model's ground datum (y=0).
    // Preserve buried roots below that datum instead of lifting the trunk above the terrain.
    geometry.scale(1 / radius, 10 / height, 1 / radius);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    lease.bounds.copy(geometry.boundingBox!);
    const triangles = (geometry.index?.count ?? positions.count) / 3;
    const buffer = (shadow: boolean) => {
      const m = new THREE.InstancedMesh(geometry, lease.material, capacity);
      m.castShadow = shadow;
      m.receiveShadow = true;
      m.name = `forest-bv-${species}-${quality}-${shadow ? "shadow" : "plain"}`;
      m.userData.ceForest = true;
      m.userData.forestSpecies = species;
      m.userData.treeQuality = quality;
      m.userData.treeAppearance = look.options?.appearance;
      markVariant(m, variant.id);
      group.add(m);
      return new TreeInstanceBuffer(m, group);
    };
    const model: Model = {
      serial: serial++,
      species: lookKey(species),
      lease,
      triangles,
      buffers: [buffer(true), buffer(false)]
    };
    models.set(key, model);
    // The stand-in drew the last frame; nothing asks for it again.
    const standIn = replaces && models.get(replaces + look.suffix);
    if (standIn) freeModel(replaces + look.suffix, standIn);
    return model;
  };
  /** Zeroes the generic instance a detailed tree replaces. A source that is not drawn needs no mask. */
  const mask = (tile: ForestTreeTile, index: number) => {
    const { mesh, index: at } = tile.sites[index];
    if (!mesh.visible || !mesh.parent) return;
    mesh.instanceMatrix.array.fill(0, at * 16, at * 16 + 12);
    mesh.instanceMatrix.needsUpdate = true;
    masked.push({ tile, index });
  };
  /** Gives every tree of a tile its tier; the trees are visited only where a limit may cross the tile. */
  const classify = (tile: ForestTreeTile, simplify: boolean, pixelScale: number) => {
    const consecutive = tile.frame === frame - 1;
    tile.frame = frame;
    const recycled = tile.previousTiers;
    tile.previousTier = consecutive ? tile.tier : TREE_HIDDEN;
    tile.previousTiers = tile.tiers;
    tile.tiers = recycled;
    const visibility = view.tileVisibility(tile);
    if (visibility < 0) {
      tile.tier = TREE_HIDDEN;
      return;
    }
    const byPixels = simplify && treeLodProfile(tile.species)?.selection === "pixels";
    const shared = !simplify ? ULTRA : byPixels ? TREE_MIXED : view.tileTier(tile);
    tile.tier = visibility > 0 ? shared : TREE_MIXED;
    if (tile.tier !== TREE_MIXED) return;
    tile.tiers ??= new Uint8Array(tile.sites.length);
    const { centers, radii, tiers } = tile;
    for (let i = 0; i < tiers.length; i++) {
      const x = centers[i * 3],
        y = centers[i * 3 + 1],
        z = centers[i * 3 + 2];
      if (!visibility && !view.sphereVisible(x, y, z, radii[i])) tiers[i] = TREE_HIDDEN;
      else if (shared !== TREE_MIXED) tiers[i] = shared;
      else {
        const distance = view.distance(x, y, z);
        const quality = byPixels
          ? treeQualityAtPixels(
              (10 * tile.sites[i].size * pixelScale) / (2 * Math.max(1, distance)),
              TREE_QUALITIES[previousTreeTierAt(tile, i)]
            )
          : view.qualityAt(distance);
        tiers[i] = TREE_QUALITIES.indexOf(quality);
      }
    }
  };
  const enqueue = (tile: ForestTreeTile, index: number, distance: number, wasSelected: boolean) => {
    const { centers } = tile;
    view.project(centers[index * 3], centers[index * 3 + 1], centers[index * 3 + 2]);
    const margin = wasSelected ? 1.05 : 0.9;
    const onScreen = Math.abs(view.px) <= margin && Math.abs(view.py) <= margin && view.pz >= -1 && view.pz <= 1;
    (onScreen ? queue : offscreenQueue).push(treeRank(distance, view.px, view.py, wasSelected), tile, index);
  };
  return {
    /** A new month: every cached look is released and redrawn on demand. Placement never changes. */
    setSeason(next: TreeSeason | undefined) {
      if (next?.key === season?.key) return false;
      season = next;
      this.reset();
      for (const [key, model] of models) freeModel(key, model);
      selected.clear();
      frame++; // No tile counts as drawn by the previous update.
      return true;
    },
    reset() {
      for (const { tile, index } of masked) {
        const { mesh, index: at } = tile.sites[index];
        for (let k = 0; k < 12; k++) mesh.instanceMatrix.array[at * 16 + k] = tile.matrices[index * 16 + k];
        mesh.instanceMatrix.needsUpdate = true;
      }
      masked = [];
      for (const model of models.values()) for (const buffer of model.buffers) buffer.hide();
    },
    /** `trees` are tiles, or a list of sites that is tiled on first use and must not change afterwards. */
    update(
      camera: THREE.PerspectiveCamera,
      viewportHeight: number,
      trees: readonly ForestTreeTile[] | readonly ForestTreeSite[],
      budget: Budget,
      simplify = true
    ) {
      const stats = {
        trees: 0,
        qualityFirstTrees: 0,
        triangles: 0,
        calls: 0,
        shadowTriangles: 0,
        species: [] as TreeSpecies[],
        tiers: { low: 0, medium: 0, high: 0, ultra: 0 },
        shadowKey: ""
      };
      if (disposed || viewportHeight <= 0) return stats;
      let tiles = trees as readonly ForestTreeTile[];
      if (trees.length && "mesh" in trees[0]) {
        const sites = trees as readonly ForestTreeSite[];
        tiles = looseTiles.get(sites) ?? createForestTreeTiles(sites);
        looseTiles.set(sites, tiles as ForestTreeTile[]);
      }
      camera.updateMatrixWorld(true);
      view.set(camera);
      frame++;
      const scale = (viewportHeight * camera.zoom) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const next = new Map<string, TreeQuality>(),
        usedSpecies = new Set<TreeSpecies>(),
        shadows: string[] = [];
      for (const model of models.values()) for (const buffer of model.buffers) buffer.begin();
      // Resolve each adopted species/tier once per frame, while allowing adoption changes next frame.
      const frameModels = new Map<string, Model | undefined>();
      const frameModel = (species: TreeSpecies, tier: number) => {
        const key = `${species}:${tier}`;
        if (!frameModels.has(key)) frameModels.set(key, getModel(species, TREE_QUALITIES[tier]));
        return frameModels.get(key);
      };
      const record = (tile: ForestTreeTile, tier: number, count: number, model: Model) => {
        stats.trees += count;
        stats.triangles += model.triangles * count;
        stats.tiers[TREE_QUALITIES[tier]] += count;
        usedSpecies.add(tile.species);
        if (treeLodProfile(tile.species)?.budget === "quality-first") stats.qualityFirstTrees += count;
      };

      // 1. Trees that keep their tier whatever the budget: culled and classified by tile.
      const free: ForestTreeTile[] = [];
      const waiting = new Set<TreeSpecies>();
      let cheapestFree = Infinity;
      queue.clear();
      offscreenQueue.clear();
      const allCast = budget.shadowTriangles === Infinity;
      for (const tile of tiles) {
        const profile = treeLodProfile(tile.species);
        if (simplify && profile?.budget !== "quality-first") {
          if (view.tileVisibility(tile) < 0) continue;
          waiting.add(tile.species);
          queue.push(view.tileRankBound(tile), tile, -1);
          continue;
        }
        classify(tile, simplify, scale);
        if (tile.tier === TREE_HIDDEN) continue;
        free.push(tile);
        let cheapest = Infinity;
        if (tile.tier !== TREE_MIXED) cheapest = frameModel(tile.species, tile.tier)?.triangles ?? Infinity;
        else
          for (let tier = 0; tier < TREE_QUALITIES.length; tier++)
            if (tile.tiers!.includes(tier))
              cheapest = Math.min(cheapest, frameModel(tile.species, tier)?.triangles ?? Infinity);
        cheapestFree = Math.min(cheapestFree, cheapest);
        if (!allCast && cheapest <= budget.shadowTriangles) queue.push(view.tileRankBound(tile), tile, -1);
      }

      // 2. Nearest first: shadow casters among those trees, and the bounded trees. Tiles open only when reached,
      // and a model that no longer fits the shadow budget never fits again, so few trees are ranked.
      const boundedSpecies = new Set<string>(),
        exhausted = new Set<TreeSpecies>();
      let shadowLeft = budget.shadowTriangles,
        tieredTrees = 0,
        untieredTrees = 0,
        boundedTriangles = 0,
        boundedCalls = 0;
      const tieredLimit = treeLimit ?? 256,
        untieredLimit = treeLimit ?? FOREST_TREE_DETAIL_LIMIT.trees;
      const boundedClosed = (species: TreeSpecies) =>
        exhausted.has(species) ||
        (treeLodProfile(species) ? tieredTrees >= tieredLimit : untieredTrees >= untieredLimit) ||
        (boundedSpecies.size >= FOREST_TREE_DETAIL_LIMIT.species && !boundedSpecies.has(lookKey(species)));
      const cast = (tile: ForestTreeTile, index: number, tier: number, model: Model) => {
        shadowLeft -= model.triangles;
        stats.shadowTriangles += model.triangles;
        shadows.push(`${tile.sites[index].id}:${TREE_QUALITIES[tier]}:${model.serial}`);
      };
      const open = (tile: ForestTreeTile) => {
        const { centers, radii, sites } = tile;
        if (tile.frame === frame) {
          const fits = TREE_QUALITIES.map(
            (_, tier) => (frameModels.get(`${tile.species}:${tier}`)?.triangles ?? Infinity) <= shadowLeft
          );
          for (let i = 0; i < sites.length; i++) {
            const tier = treeTierAt(tile, i);
            if (tier === TREE_HIDDEN || !fits[tier]) continue;
            const distance = view.distance(centers[i * 3], centers[i * 3 + 1], centers[i * 3 + 2]);
            enqueue(tile, i, distance, previousTreeTierAt(tile, i) !== TREE_HIDDEN);
          }
          return;
        }
        const profile = treeLodProfile(tile.species);
        for (let i = 0; i < sites.length; i++) {
          const x = centers[i * 3],
            y = centers[i * 3 + 1],
            z = centers[i * 3 + 2];
          if (!view.sphereVisible(x, y, z, radii[i])) continue;
          const distance = view.distance(x, y, z),
            wasSelected = selected.has(sites[i].id);
          const pixels = (10 * sites[i].size * scale) / Math.max(1, distance);
          const limit = wasSelected ? FOREST_TREE_DETAIL_LIMIT.exitPixels : FOREST_TREE_DETAIL_LIMIT.enterPixels;
          if (profile || pixels >= limit) enqueue(tile, i, distance, wasSelected);
        }
      };
      const placeBounded = (tile: ForestTreeTile, index: number) => {
        const site = tile.sites[index],
          profile = treeLodProfile(tile.species);
        const { centers } = tile;
        const distance = view.distance(centers[index * 3], centers[index * 3 + 1], centers[index * 3 + 2]);
        const quality = !profile
          ? "ultra"
          : profile.selection === "distance"
            ? view.qualityAt(distance)
            : treeQualityAtPixels((10 * site.size * scale) / (2 * Math.max(1, distance)), selected.get(site.id));
        // A cheaper tier stands in when the budget is short; trees without tiers have only one model.
        let tier = TREE_QUALITIES.indexOf(quality),
          model: Model | undefined;
        for (; tier >= 0; tier--) {
          model = frameModel(tile.species, tier);
          if (model && boundedTriangles + model.triangles <= budget.triangles) break;
          model = undefined;
          if (!profile) break;
        }
        if (!model) {
          exhausted.add(tile.species);
          return;
        }
        const shadow = model.triangles <= shadowLeft,
          buffer = model.buffers[shadow ? 0 : 1];
        if (!buffer.count) {
          if (boundedCalls >= budget.calls) return;
          boundedCalls++;
        }
        buffer.append(tile, index, 1);
        mask(tile, index);
        next.set(site.id, TREE_QUALITIES[tier]);
        boundedSpecies.add(lookKey(tile.species));
        boundedTriangles += model.triangles;
        if (profile) tieredTrees++;
        else untieredTrees++;
        record(tile, tier, 1, model);
        if (shadow) cast(tile, index, tier, model);
      };
      for (const pending of [queue, offscreenQueue])
        while (pending.pop()) {
          const { tile, index } = pending;
          const casterOnly = tile.frame === frame;
          if (casterOnly ? shadowLeft < cheapestFree : boundedClosed(tile.species)) {
            if (shadowLeft < cheapestFree && [...waiting].every(boundedClosed)) break;
            continue;
          }
          if (index < 0) open(tile);
          else if (!casterOnly) placeBounded(tile, index);
          else {
            const tier = treeTierAt(tile, index),
              model = frameModel(tile.species, tier)!;
            if (model.triangles > shadowLeft) continue;
            tile.casters ??= new Uint8Array(tile.sites.length);
            tile.casters[index] = 1;
            tile.casterCount++;
            cast(tile, index, tier, model);
          }
        }

      // 3. Fill the drawn instances. Whole tiles come first and in a fixed order, so that a small camera
      // movement leaves the start of each buffer unchanged.
      free.sort((a, b) => a.serial - b.serial);
      const emit = (tile: ForestTreeTile, tier: number, shadow: boolean, start: number, end: number) => {
        const model = frameModel(tile.species, tier);
        if (!model) return;
        const count = end - start;
        model.buffers[shadow ? 0 : 1].append(tile, start, count);
        record(tile, tier, count, model);
        if (allCast) {
          stats.shadowTriangles += model.triangles * count;
          shadows.push(`${tile.serial}/${start}+${count}:${tier}:${model.serial}`);
        }
        const source = tile.sites[start].mesh;
        if (source.visible && source.parent) for (let i = start; i < end; i++) mask(tile, i);
      };
      for (const tile of free)
        if (tile.tier !== TREE_MIXED && !tile.casterCount) emit(tile, tile.tier, allCast, 0, tile.sites.length);
      for (const tile of free) {
        if (tile.tier !== TREE_MIXED && !tile.casterCount) continue;
        const casters = tile.casterCount ? tile.casters : null;
        for (let start = 0, end = 0; start < tile.sites.length; start = end) {
          const tier = treeTierAt(tile, start),
            caster = casters?.[start];
          for (end = start + 1; end < tile.sites.length; end++)
            if (treeTierAt(tile, end) !== tier || casters?.[end] !== caster) break;
          if (tier !== TREE_HIDDEN) emit(tile, tier, allCast || caster === 1, start, end);
        }
        casters?.fill(0);
        tile.casterCount = 0;
      }
      selected = next;
      for (const model of models.values())
        for (const buffer of model.buffers) {
          buffer.end(model.lease.bounds.min.y, model.lease.bounds.max.y);
          if (buffer.count) stats.calls++;
        }
      // Evict least-recently-used inactive prototypes; previous views must never reserve the active species slots.
      let cachedSpecies = new Set([...models.values()].map(model => model.species));
      for (const [key, model] of models) {
        if (
          cachedSpecies.size <= FOREST_TREE_DETAIL_LIMIT.species &&
          models.size <= FOREST_TREE_DETAIL_LIMIT.species * TREE_QUALITIES.length
        )
          break;
        if (model.buffers.some(buffer => buffer.count)) continue;
        freeModel(key, model);
        cachedSpecies = new Set([...models.values()].map(entry => entry.species));
      }
      // Keep detailed instances after base layers so tooling sees their original transforms, rather than masks.
      if (parent.children.at(-1) !== group) parent.add(group);
      stats.species = [...usedSpecies];
      stats.shadowKey = shadows.join("|");
      return stats;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      masked = [];
      for (const [key, model] of models) freeModel(key, model);
      selected.clear();
      group.removeFromParent();
      group.clear();
    }
  };
}
