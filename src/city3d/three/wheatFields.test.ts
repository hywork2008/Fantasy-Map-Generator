import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CROP_ASSET_MANIFEST } from "@/buildings/landscape/cropAssetManifest";
import type { WheatAssets } from "./wheatAssets";
import { createWheatFields, wheatTileLimit } from "./wheatFields";

const loadWheatAssets = vi.hoisted(() => vi.fn());
vi.mock("./wheatAssets", () => ({ loadWheatAssets }));

let load: PromiseWithResolvers<WheatAssets>;
let assets: WheatAssets;
beforeEach(() => {
  load = Promise.withResolvers<WheatAssets>();
  loadWheatAssets.mockReset().mockImplementation(() => load.promise);
  const texture = () => new THREE.Texture();
  assets = {
    cards: new THREE.PlaneGeometry(),
    stand: new THREE.PlaneGeometry(),
    weeds: CROP_ASSET_MANIFEST.crops.wheat.weeds.plants.map(() => new THREE.PlaneGeometry()),
    textures: { cards: texture(), edge: texture(), canopy: texture() },
    createMaterials: () => {
      const material = () => new THREE.MeshBasicMaterial();
      return {
        cards: material(),
        stand: material(),
        weeds: material(),
        weedModels: material(),
        canopy: material(),
        sides: material()
      };
    },
    users: 0
  };
});
afterEach(() => vi.restoreAllMocks());

const camera = (x: number, y: number, z: number) => {
  const c = new THREE.PerspectiveCamera();
  c.position.set(x, y, z);
  return c;
};
const flat = () => [new THREE.Object3D(), new THREE.Object3D()];
const field = (onLoaded?: () => void) =>
  createWheatFields(
    [
      {
        id: "a",
        angle: 0,
        strips: [
          {
            outer: [
              [-400, -60],
              [400, -60],
              [400, 60],
              [-400, 60]
            ],
            holes: []
          }
        ]
      }
    ],
    { tintOf: () => [1, 1, 1], origin: [0, 0], datum: 0, onLoaded }
  );
const settle = (fields: ReturnType<typeof field>, at: THREE.PerspectiveCamera) => {
  for (let i = 0; i < 500; i++) if (!fields.update(at).pending) return;
  throw new Error("never settles");
};

it("keeps the flat fields until its files are there, then hides them and asks for a frame", async () => {
  const redraw = vi.fn(),
    fields = field(redraw),
    under = flat(),
    at = camera(0, 1.7, 0);
  fields.cover(under);
  fields.update(at);
  fields.update(at);
  expect(loadWheatAssets).toHaveBeenCalledTimes(1);
  expect(under.every(o => o.visible)).toBe(true);
  expect(fields.group.children).toHaveLength(0);
  load.resolve(assets);
  await load.promise;
  expect(redraw).toHaveBeenCalledTimes(1);
  expect(under.some(o => o.visible)).toBe(false);
  // A redraw of the scene brings new flat surfaces under the kept layer.
  const next = flat();
  fields.cover(next);
  expect(next.some(o => o.visible)).toBe(false);
  fields.dispose();
  expect(next.every(o => o.visible)).toBe(true);
});

it("keeps the flat fields when the files cannot be loaded, and does not ask for them in every frame", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const fields = field(),
    under = flat();
  fields.cover(under);
  fields.update(camera(0, 1.7, 0));
  load.reject(new Error("offline"));
  await load.promise.catch(() => {});
  await Promise.resolve();
  for (let i = 0; i < 5; i++) expect(fields.update(camera(i, 1.7, 0)).pending).toBe(false);
  expect(under.every(o => o.visible)).toBe(true);
  expect(loadWheatAssets).toHaveBeenCalledTimes(1);
});

it("draws nothing when closed while loading", async () => {
  const redraw = vi.fn(),
    fields = field(redraw);
  fields.update(camera(0, 1.7, 0));
  fields.dispose();
  load.resolve(assets);
  await load.promise;
  expect(redraw).not.toHaveBeenCalled();
  expect(fields.group.children).toHaveLength(0);
  expect(assets.users).toBe(0);
});

it("keeps a bounded pool of tiles on a long walk, none of them pickable or casting shadows, and frees them all", async () => {
  const fields = field();
  fields.update(camera(0, 1.7, 0));
  load.resolve(assets);
  await load.promise;
  const geometries = new Set<THREE.BufferGeometry>(),
    freed = new Set<THREE.BufferGeometry>();
  for (let x = -380; x <= 380; x += 4) {
    settle(fields, camera(x, 1.7, 0));
    for (const child of fields.group.children as THREE.Mesh[]) {
      if (geometries.has(child.geometry)) continue;
      geometries.add(child.geometry);
      child.geometry.addEventListener("dispose", () => freed.add(child.geometry));
      expect(child.userData.castsNoShadow).toBe(true);
      const hits: THREE.Intersection[] = [];
      child.raycast(new THREE.Raycaster(new THREE.Vector3(x, 10, 0), new THREE.Vector3(0, -1, 0)), hits);
      expect(hits).toHaveLength(0);
    }
  }
  const { cards, stand, weeds } = fields.stats;
  // One mesh of pictures, and at most one of every model.
  const named = (name: string) => fields.group.children.filter(child => child.name === name) as THREE.Mesh[];
  expect(named("wheat-weeds")).toHaveLength(1);
  expect(named("wheat-weedmodels").length).toBeLessThanOrEqual(assets.weeds.length);
  expect(weeds.models).toBeGreaterThan(0);
  expect(weeds.models).toBeLessThan(weeds.plants / 5);
  expect(cards.clumps).toBeGreaterThan(5000);
  expect(stand.clumps).toBeGreaterThan(200);
  expect(cards.made).toBeLessThanOrEqual(wheatTileLimit("cards"));
  expect(stand.made).toBeLessThanOrEqual(wheatTileLimit("stand"));
  // High above the field there is only the canopy's surface.
  settle(fields, camera(0, 200, 0));
  expect(fields.stats.cards.tiles + fields.stats.stand.tiles).toBe(0);
  expect(fields.stats.weeds).toEqual({ plants: 0, models: 0 });
  fields.dispose();
  expect(freed.size).toBe(geometries.size);
  expect(assets.users).toBe(0);
});
