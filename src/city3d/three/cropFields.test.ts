import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CROP_ASSET_MANIFEST } from "@/buildings/landscape/cropAssetManifest";
import type { CropAssets, GroundAssets } from "./cropAssets";
import { createCropFields, cropSunk, cropTileLimit } from "./cropFields";

const { loadCropAssets, loadGroundAssets } = vi.hoisted(() => ({ loadCropAssets: vi.fn(), loadGroundAssets: vi.fn() }));
vi.mock("./cropAssets", () => ({ loadCropAssets, loadGroundAssets }));

let load: PromiseWithResolvers<CropAssets>;
let assets: CropAssets;
let ground: GroundAssets;
let sunk: { value: number };
const withered = { value: 0 };
beforeEach(() => {
  sunk = { value: 0 };
  load = Promise.withResolvers<CropAssets>();
  loadCropAssets.mockReset().mockImplementation(() => load.promise);
  const texture = () => new THREE.Texture();
  assets = {
    cards: new THREE.PlaneGeometry(),
    stand: new THREE.PlaneGeometry(),
    weeds: CROP_ASSET_MANIFEST.crops.wheat.weeds!.plants.map(() => new THREE.PlaneGeometry()),
    textures: { cards: texture(), edge: texture(), canopy: texture() },
    createMaterials: () => {
      const material = () => new THREE.MeshBasicMaterial();
      return {
        sunk,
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
  const material = () => new THREE.MeshBasicMaterial();
  ground = {
    clods: new THREE.PlaneGeometry(),
    weeds: CROP_ASSET_MANIFEST.ground.weeds.plants.map(() => new THREE.PlaneGeometry()),
    textures: { plants: texture(), soil: texture(), turf: texture() },
    createMaterials: () => ({
      soil: material(),
      floor: material(),
      turf: material(),
      clods: material(),
      weeds: material(),
      weedModels: material(),
      winter: withered
    }),
    users: 0
  };
  withered.value = 0;
  loadGroundAssets.mockReset().mockImplementation(() => Promise.resolve(ground));
});
afterEach(() => vi.restoreAllMocks());

const camera = (x: number, y: number, z: number) => {
  const c = new THREE.PerspectiveCamera();
  c.position.set(x, y, z);
  return c;
};
const flat = () => [new THREE.Object3D(), new THREE.Object3D()];
const field = (onLoaded?: () => void) =>
  createCropFields(
    "wheat",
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
  expect(loadCropAssets).toHaveBeenCalledTimes(1);
  expect(under.every(o => o.visible)).toBe(true);
  expect(fields.group.children).toHaveLength(0);
  load.resolve(assets);
  await load.promise;
  expect(redraw).toHaveBeenCalledTimes(1);
  // They show until every field is laid.
  expect(under.every(o => o.visible)).toBe(true);
  settle(fields, at);
  expect(under.some(o => o.visible)).toBe(false);
  // A redraw of the scene brings new flat surfaces under the kept layer.
  const next = flat();
  fields.cover(next);
  expect(next.some(o => o.visible)).toBe(false);
  fields.dispose();
  expect(next.every(o => o.visible)).toBe(true);
});

it("lays the fields of a view one after another over several frames, and passes the turn on when one is closed", async () => {
  // Every step takes a frame's whole budget.
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => (now += 10));
  const turns = new Set<object>(),
    strips = [
      { id: "a", angle: 0, strips: [square(-20, 20)] },
      { id: "b", angle: 0, strips: [square(30, 60)] }
    ],
    options = { tintOf: () => [1, 1, 1] as const, origin: [0, 0] as const, datum: 0, turns },
    [first, second, third] = [0, 1, 2].map(() => createCropFields("fallow", strips, options)),
    at = camera(0, 900, 0);
  for (const fields of [first, second, third]) fields.update(at);
  await Promise.resolve();
  expect(first.update(at).pending).toBe(true);
  expect(second.update(at).pending).toBe(true);
  expect([first.drawn, second.drawn, second.group.children.length]).toEqual([false, false, 0]);
  settle(first, at);
  expect(first.drawn).toBe(true);
  second.dispose();
  settle(third, at);
  expect(third.drawn).toBe(true);
  expect(turns.size).toBe(0);
  first.dispose();
  third.dispose();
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
  expect(loadCropAssets).toHaveBeenCalledTimes(1);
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
  expect(cards.made).toBeLessThanOrEqual(cropTileLimit("cards"));
  expect(stand.made).toBeLessThanOrEqual(cropTileLimit("stand"));
  // High above the field there is only the canopy's surface.
  settle(fields, camera(0, 200, 0));
  expect(fields.stats.cards.tiles + fields.stats.stand.tiles).toBe(0);
  expect(fields.stats.weeds).toEqual({ plants: 0, models: 0 });
  fields.dispose();
  expect(freed.size).toBe(geometries.size);
  expect(assets.users).toBe(0);
});

const square = (from: number, to: number) => ({
  outer: [
    [from, from],
    [to, from],
    [to, to],
    [from, to]
  ] as [number, number][],
  holes: []
});

it("lays soil under a crop only while the camera is near it, and lets go of it", async () => {
  const fields = field();
  fields.update(camera(0, 1.7, 0));
  load.resolve(assets);
  await load.promise;
  settle(fields, camera(0, 1.7, 0));
  await Promise.resolve();
  settle(fields, camera(0, 1.7, 0));
  expect(ground.users).toBe(1);
  const floor = () => fields.group.children.filter(child => child.name === "wheat-floor");
  settle(fields, camera(0, 1.7, 0));
  expect(floor().map(mesh => mesh.visible)).toEqual([true]);
  settle(fields, camera(0, 900, 0));
  expect(floor().map(mesh => mesh.visible)).toEqual([false]);
  fields.dispose();
  expect(ground.users).toBe(0);
});

it("draws the fallow and the headlands' grass in place of their flat surfaces, and gives those back", async () => {
  const flatArable = new THREE.Mesh(new THREE.PlaneGeometry()),
    freed = vi.fn(),
    options = { tintOf: () => [1, 1, 1] as const, origin: [0, 0] as const, datum: 0 },
    strips = [{ id: "a", angle: 0.3, strips: [square(-20, 20)] }],
    fallow = createCropFields("fallow", strips, options),
    headland = createCropFields("headland", strips, { ...options, arable: [square(-60, 60)] });
  flatArable.geometry.addEventListener("dispose", freed);
  headland.cover([flatArable]);
  headland.setWinter(1);
  for (const fields of [fallow, headland]) fields.update(camera(0, 1.7, 0));
  expect(flatArable.visible).toBe(true);
  await Promise.resolve();
  for (const fields of [fallow, headland]) settle(fields, camera(0, 1.7, 0));
  expect(ground.users).toBe(2);
  const names = (fields: typeof fallow) => new Set(fields.group.children.map(child => child.name));
  expect(names(fallow)).toEqual(new Set(["fallow-soil", "fallow-stand", "fallow-weeds", "fallow-weedmodels"]));
  // The month was set before the pictures came.
  expect(withered.value).toBe(1);
  // No bare strip's worth of models: the headland begins 20 m from the camera.
  expect(names(headland)).toEqual(new Set(["headland-turf", "headland-weeds"]));
  expect(flatArable.visible).toBe(false);
  // The next scene brings its own arable: one overlay, on that one's geometry.
  const next = new THREE.Mesh(new THREE.PlaneGeometry());
  headland.cover([next]);
  const turf = headland.group.children.filter(child => child.name === "headland-turf") as THREE.Mesh[];
  expect(turf.map(mesh => mesh.geometry)).toEqual([next.geometry]);
  for (const fields of [fallow, headland]) fields.dispose();
  expect(next.visible).toBe(true);
  // The scene owns the borrowed geometry.
  expect(freed).not.toHaveBeenCalled();
  expect(ground.users).toBe(0);
});

it("sinks the canopy below a camera that comes down into the crop, and leaves it alone from outside and above", async () => {
  for (const height of [0.8, 0.9, 1.25, 1.6]) {
    // The canopy lies up to half a metre under the ears' and never nearer to the soil than 0.35 m (cropMaterials.ts).
    const rise = height - 0.15,
      canopy = rise - Math.min(0.5, rise - 0.35);
    let last = 1;
    for (let eye = 0.3; eye < height + 1; eye += 0.02) {
      const share = cropSunk(height, eye, 5);
      expect(canopy * (1 - share)).toBeLessThan(eye);
      expect(share).toBeLessThanOrEqual(last);
      expect(last - share).toBeLessThan(0.08);
      last = share;
    }
    expect(cropSunk(height, height / 2, 5)).toBe(1);
    expect(cropSunk(height, height + 0.15, 5)).toBe(0);
    // The camera sees nothing nearer than a metre: that far outside it looks past the crop's side already.
    expect(cropSunk(height, height / 2, -1)).toBe(1);
    expect(cropSunk(height, height / 2, -1.7)).toBe(0);
  }
  const fields = field();
  fields.update(camera(0, 1.7, 0));
  load.resolve(assets);
  await load.promise;
  const at = (x: number, y: number) => {
    settle(fields, camera(x, y, 0));
    return sunk.value;
  };
  expect(at(0, 1)).toBe(1);
  expect(at(0, 3)).toBe(0);
  expect(at(403, 1)).toBe(0);
  expect(at(396, 0.8)).toBe(1);
  fields.dispose();
});
