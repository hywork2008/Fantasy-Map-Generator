import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TREE_ASSET_MANIFEST } from "@/buildings/landscape/treeAssetManifest";
import { sceneVariants } from "@/city3d/adoption";
import type { TreeSeason } from "@/city3d/treeSeason";
import type { ForestTreeSite } from "./forestTreeDetails";

const BLENDER = "tree.garden-parkland@ultra#claude-opus-5.6~blender";
const STAND_IN = "tree.garden-parkland@ultra#codex-gpt-6.1-sol";
const { looks } = TREE_ASSET_MANIFEST.trees["small-leaved-lime"];

/** Requests by file, answered by the test. */
let requests: { file: string; answer(): void; fail(): void }[] = [];
let atlases: THREE.Texture[] = [];

function treeScene(file: string) {
  const scene = new THREE.Group();
  const look = file.includes("bare") ? looks.bare : looks.leafy;
  for (const { node } of Object.values(look.tiers)) {
    // One leaf card and one bark quad, told apart by their place in the atlas.
    const geometry = new THREE.BufferGeometry();
    const quad = [-6, 1, 0, 6, 1, 0, 6, 12, 0, -6, 12, 0];
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([...quad, ...quad], 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(new Array(24).fill(0), 3));
    geometry.setAttribute(
      "uv",
      new THREE.Float32BufferAttribute([0, 0.1, 0, 0.1, 0, 0.7, 0, 0.7, ...Array(8).fill(0.9)], 2)
    );
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(new Array(32).fill(0.5), 4));
    geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    const mesh = new THREE.Mesh(geometry);
    mesh.name = THREE.PropertyBinding.sanitizeNodeName(node);
    scene.add(mesh);
  }
  return { scene };
}

async function setup() {
  const request = <T>(file: string, result: () => T) =>
    new Promise<T>((resolve, reject) => {
      requests.push({ file, answer: () => resolve(result()), fail: () => reject(new Error("offline")) });
    });
  vi.doMock("./blenderAssetLoaders", async original => ({
    ...(await original<typeof import("./blenderAssetLoaders")>()),
    blenderAssetLoaders: () => loaders
  }));
  const loaders = {
    gltf: { loadAsync: (file: string) => request(file, () => treeScene(file)) },
    ktx2: {
      loadAsync: (file: string) =>
        request(file, () => {
          const texture = new THREE.Texture();
          atlases.push(texture);
          return texture;
        })
    },
    nodeMaterials: false,
    alphaToCoverage: true
  };
  const { createForestTreeDetails } = await import("./forestTreeDetails");
  const group = new THREE.Group();
  const base = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 10, 1), new THREE.MeshLambertMaterial(), 1);
  base.setMatrixAt(0, new THREE.Matrix4().makeScale(3, 1, 3));
  const site: ForestTreeSite = {
    id: "lime",
    point: [0, 0],
    radius: 3,
    size: 1,
    species: "garden_parkland",
    mesh: base,
    index: 0
  };
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
  camera.position.set(0, 5, 30);
  camera.lookAt(0, 5, 0);
  const onLoaded = vi.fn();
  const details = createForestTreeDetails(group, undefined, undefined, onLoaded);
  const draw = () => {
    details.reset();
    return details.update(camera, 720, [site], { triangles: Infinity, calls: Infinity, shadowTriangles: 1e6 });
  };
  const drawn = () => {
    const meshes: THREE.InstancedMesh[] = [];
    group.traverseVisible(object => {
      if (object instanceof THREE.InstancedMesh && object.count) meshes.push(object);
    });
    expect(meshes).toHaveLength(1);
    return meshes[0];
  };
  return { group, camera, details, draw, drawn, onLoaded };
}
const settle = () => vi.waitFor(() => new Promise(resolve => setTimeout(resolve, 0)));
const month = (appearance: "bare" | "autumn") =>
  ({ month: 1, key: appearance, look: () => ({ appearance, autumnPalette: false }) }) as unknown as TreeSeason;

beforeEach(() => {
  requests = [];
  atlases = [];
  vi.resetModules();
});
afterEach(() => {
  vi.doUnmock("./blenderAssetLoaders");
  vi.restoreAllMocks();
});

it("draws the stand-in until the files arrive, then the textured tree in the same place, and frees both", async () => {
  const { group, details, draw, drawn, onLoaded } = await setup();
  const before = draw();
  expect(before.tiers.ultra).toBe(1);
  expect(sceneVariants(group)).toEqual([STAND_IN]);
  draw();
  expect(requests.map(({ file }) => file.split("/").at(-1))).toEqual(["leafy.glb", "leafy.ktx2"]);
  const freed = vi.spyOn(drawn().geometry, "dispose");
  for (const { answer } of requests) answer();
  await vi.waitFor(() => expect(onLoaded).toHaveBeenCalledOnce());

  const after = draw();
  expect(after.tiers.ultra).toBe(1);
  expect(sceneVariants(group)).toEqual([BLENDER]);
  expect(freed).toHaveBeenCalledOnce();
  // The caster looks different, so the shadow map has to be drawn again.
  expect(after.shadowKey).not.toBe(before.shadowKey);
  expect(after.triangles).toBe(4);
  const { geometry, material } = drawn();
  const lambert = material as THREE.MeshLambertMaterial;
  expect(lambert.map).toBe(atlases[0]);
  expect(lambert.alphaTest).toBeGreaterThan(0);
  // The visible crown is fitted to radius 1 and height 10; the card's empty corners reach past it.
  expect(geometry.boundingBox!.max.y).toBeCloseTo((12 * 10) / looks.leafy.extent.height, 4);
  expect(geometry.boundingBox!.max.x).toBeCloseTo(6 / looks.leafy.extent.radius, 4);
  const freedAtlas = vi.spyOn(atlases[0], "dispose");
  details.dispose();
  expect(freedAtlas).toHaveBeenCalledOnce();
});

it("draws the medium tier from the same files, with its own stand-in, and fades only that tier's cards", async () => {
  const { group, camera, details, draw, drawn, onLoaded } = await setup();
  camera.position.z = 200;
  camera.updateMatrixWorld();
  expect(draw().tiers.medium).toBe(1);
  expect(sceneVariants(group)).toEqual(["tree.garden-parkland@medium#claude-opus-5.5"]);
  expect(requests).toHaveLength(2);
  for (const { answer } of requests) answer();
  await vi.waitFor(() => expect(onLoaded).toHaveBeenCalledOnce());
  expect(draw().tiers.medium).toBe(1);
  expect(sceneVariants(group)).toEqual(["tree.garden-parkland@medium#claude-opus-5.6~blender"]);
  const program = () => (drawn().material as THREE.MeshLambertMaterial).customProgramCacheKey();
  const medium = program();
  camera.position.z = 80;
  camera.updateMatrixWorld();
  expect(draw().tiers.high).toBe(1);
  expect(requests).toHaveLength(2);
  expect(program()).not.toBe(medium);
  details.dispose();
});

it("keeps the stand-in when the files cannot be loaded, without asking again at every frame", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const { group, details, draw, onLoaded } = await setup();
  draw();
  for (const { fail } of requests) fail();
  await vi.waitFor(() => expect(warn).toHaveBeenCalled());
  for (let i = 0; i < 3; i++) expect(draw().trees).toBe(1);
  expect(requests).toHaveLength(2);
  expect(sceneVariants(group)).toEqual([STAND_IN]);
  expect(onLoaded).not.toHaveBeenCalled();
  details.dispose();
});

it("ignores files that arrive after the view is closed", async () => {
  const { details, draw, onLoaded } = await setup();
  draw();
  details.dispose();
  for (const { answer } of requests) answer();
  await settle();
  expect(onLoaded).not.toHaveBeenCalled();
});

it("shows leafless trees from their own files and paints autumn on the summer ones", async () => {
  const { group, details, draw, drawn, onLoaded } = await setup();
  draw();
  for (const { answer } of requests) answer();
  await vi.waitFor(() => expect(onLoaded).toHaveBeenCalledOnce());
  draw();
  const colors = () => drawn().geometry.getAttribute("color");
  const summer = colors();
  details.setSeason(month("autumn"));
  draw();
  expect(requests).toHaveLength(2);
  expect(sceneVariants(group)).toEqual([BLENDER]);
  expect(colors().getX(0) / colors().getY(0)).toBeGreaterThan(summer.getX(0) / summer.getY(0));
  expect(colors().getX(4)).toBe(summer.getX(4)); // Bark keeps its colour.

  details.setSeason(month("bare"));
  draw();
  expect(requests.slice(2).map(({ file }) => file.split("/").at(-1))).toEqual(["bare.glb", "bare.ktx2"]);
  expect(sceneVariants(group)).toEqual([STAND_IN]);
  expect(drawn().userData.treeAppearance).toBe("bare");
  for (const { answer } of requests.slice(2)) answer();
  await vi.waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(2));
  draw();
  expect(sceneVariants(group)).toEqual([BLENDER]);
  expect((drawn().material as THREE.MeshLambertMaterial).map).toBe(atlases[1]);
  details.dispose();
});
