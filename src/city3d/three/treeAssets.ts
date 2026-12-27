import * as THREE from "three";
import {
  TREE_ASSET_MANIFEST,
  type TreeAssetId,
  type TreeAssetLook,
  type TreeAssetTier
} from "@/buildings/landscape/treeAssetManifest";
import type { TreeAppearance } from "@/buildings/landscape/treePhenology";
import { TREE_LOD_DISTANCES } from "@/buildings/landscape/treeQuality";
import { positionHash, type TreeAppearanceOptions } from "@/buildings/landscape/treeSeasonLayers";
import { type BlenderAssetLoaders, blenderAssetLoaders, floatGeometry } from "./blenderAssetLoaders";
import type { CityStructureMeshes } from "./structureMeshes";

/**
 * Trees whose leaves and twigs are alpha-cut cards from one atlas (scripts/buildTreeAssets.mjs). A look's model and
 * atlas are loaded once per page and stay in memory; each model made from them owns its geometry and material.
 */

type Rgb = readonly [number, number, number];
type Foliage = "leaf" | "flush" | "turning" | "autumn" | "bare" | "bloom" | "fruit";
type Tints = Record<TreeAssetTier, Rgb>;
const everyTier = (tint: Rgb): Tints => ({ near: tint, mid: tint, far: tint });

/**
 * Linear multipliers on the atlas, so each tier reads as the medium tier does where they meet (120 m). A foliage without
 * its own takes that of the leaves.
 */
const FOLIAGE_TINTS: Record<TreeAssetId, { leaf: Tints } & Partial<Record<Foliage, Tints>>> = {
  "black-alder": { leaf: everyTier([0.85, 0.88, 0.82]), bare: everyTier([0.9, 0.9, 0.9]) },
  "canary-pine": { leaf: everyTier([0.85, 0.88, 0.82]) },
  "date-palm": { leaf: everyTier([0.85, 0.88, 0.82]) },
  "european-hornbeam": {
    leaf: everyTier([0.8, 0.84, 0.78]),
    autumn: everyTier([2.7, 1.2, 0.35]),
    bare: everyTier([0.9, 0.9, 0.9])
  },
  kapok: {
    leaf: everyTier([0.85, 0.88, 0.82]),
    flush: everyTier([1.25, 1.12, 0.7]),
    bare: everyTier([0.9, 0.9, 0.9])
  },
  "norway-spruce": { leaf: everyTier([0.85, 0.88, 0.82]) },
  olive: { leaf: everyTier([0.85, 0.88, 0.82]) },
  "red-mangrove": { leaf: everyTier([0.85, 0.88, 0.82]) },
  rowan: {
    leaf: everyTier([0.85, 0.88, 0.82]),
    autumn: everyTier([2.6, 0.62, 0.35]),
    bare: everyTier([0.9, 0.9, 0.9]),
    bloom: everyTier([0.92, 0.92, 0.9])
  },
  saxaul: { leaf: everyTier([0.8, 0.84, 0.78]) },
  "scots-pine": { leaf: everyTier([0.85, 0.88, 0.82]) },
  "silver-birch": {
    leaf: everyTier([0.8, 0.84, 0.78]),
    autumn: everyTier([2.7, 1.4, 0.28]),
    bare: everyTier([0.9, 0.9, 0.9])
  },
  "silver-fir": { leaf: everyTier([0.85, 0.88, 0.82]) },
  tamarisk: {
    leaf: everyTier([0.85, 0.88, 0.82]),
    bare: everyTier([0.9, 0.9, 0.9]),
    bloom: everyTier([1.3, 0.98, 1.2])
  },
  "umbrella-thorn": { leaf: everyTier([0.85, 0.88, 0.82]), flush: everyTier([1.05, 1.1, 0.7]) },
  "western-red-cedar": { leaf: everyTier([0.85, 0.88, 0.82]) },
  "domestic-apple": {
    leaf: everyTier([0.82, 0.86, 0.8]),
    autumn: everyTier([2.1, 1.05, 0.4]),
    bare: everyTier([0.9, 0.9, 0.9]),
    bloom: everyTier([1.1, 1.08, 1.08])
  },
  "european-pear": {
    leaf: everyTier([0.82, 0.86, 0.8]),
    autumn: everyTier([2.7, 0.85, 0.35]),
    bare: everyTier([0.9, 0.9, 0.9]),
    bloom: everyTier([1.1, 1.08, 1.08])
  },
  "european-plum": {
    leaf: everyTier([0.82, 0.86, 0.8]),
    autumn: everyTier([2.35, 1.15, 0.35]),
    bare: everyTier([0.9, 0.9, 0.9]),
    bloom: everyTier([1.1, 1.08, 1.08])
  },
  "european-yew": { leaf: everyTier([0.85, 0.88, 0.82]) },
  "italian-cypress": { leaf: everyTier([0.85, 0.88, 0.82]) },
  "oriental-arborvitae": { leaf: everyTier([0.85, 0.88, 0.82]) },
  // New leaves come out copper-pink.
  "sacred-fig": {
    leaf: everyTier([0.82, 0.86, 0.8]),
    flush: everyTier([1.85, 0.82, 0.85]),
    bare: everyTier([0.9, 0.9, 0.9])
  },
  "weeping-willow": {
    leaf: everyTier([0.8, 0.84, 0.78]),
    autumn: everyTier([1.95, 1.2, 0.4]),
    bare: everyTier([0.9, 0.9, 0.9])
  },
  "edo-higan-cherry": {
    leaf: everyTier([0.8, 0.84, 0.78]),
    autumn: everyTier([2.4, 0.2, 0.24]),
    bare: everyTier([0.9, 0.9, 0.9]),
    bloom: everyTier([1.15, 1.13, 1.13])
  },
  ginkgo: {
    leaf: everyTier([0.8, 0.84, 0.78]),
    autumn: everyTier([2.9, 1.35, 0.25]),
    bare: everyTier([0.9, 0.9, 0.9])
  },
  "japanese-maple": {
    leaf: everyTier([0.8, 0.84, 0.78]),
    autumn: everyTier([2.25, 0.13, 0.19]),
    bare: everyTier([0.9, 0.9, 0.9])
  },
  "japanese-zelkova": {
    leaf: everyTier([0.8, 0.84, 0.78]),
    autumn: everyTier([2.9, 0.54, 0.2]),
    bare: everyTier([0.9, 0.9, 0.9])
  },
  "european-beech": {
    leaf: { near: [0.8, 0.84, 0.8], mid: [0.8, 0.85, 0.79], far: [0.85, 0.89, 0.86] },
    autumn: { near: [2.04, 0.67, 0.46], mid: [2.06, 0.67, 0.44], far: [2.14, 0.72, 0.49] },
    bare: { near: [0.89, 0.89, 0.9], mid: [0.86, 0.85, 0.84], far: [0.93, 0.9, 0.9] }
  },
  "pedunculate-oak": {
    leaf: { near: [0.8, 0.85, 0.77], mid: [0.79, 0.85, 0.76], far: [0.81, 0.86, 0.78] },
    autumn: { near: [1.54, 0.84, 0.58], mid: [1.53, 0.82, 0.54], far: [1.56, 0.84, 0.58] },
    bare: { near: [0.94, 0.95, 0.97], mid: [0.96, 0.97, 0.97], far: [1.02, 1.03, 1.01] }
  },
  "small-leaved-lime": {
    leaf: { near: [0.74, 0.77, 0.77], mid: [0.73, 0.76, 0.76], far: [0.73, 0.76, 0.76] },
    autumn: { near: [1.8, 1.11, 0.78], mid: [1.77, 1.08, 0.77], far: [1.77, 1.08, 0.77] },
    bare: { near: [0.8, 0.88, 0.9], mid: [0.8, 0.88, 0.9], far: [0.8, 0.88, 0.9] }
  }
};
/** Turning sprays run between two multipliers on the autumn tint: from one that lags behind to one that has turned. */
const AUTUMN_TURN: Partial<Record<TreeAssetId, readonly [Rgb, Rgb]>> = {
  // Green-gold to clear yellow.
  "silver-birch": [
    [0.72, 1.06, 1.2],
    [1.12, 0.95, 0.8]
  ],
  // Olive to dull gold.
  "domestic-apple": [
    [0.72, 1.12, 1],
    [1.1, 0.9, 0.9]
  ],
  // Orange to red.
  "european-pear": [
    [0.95, 1.5, 1],
    [1, 0.45, 1]
  ],
  // Yellow with a little orange.
  "european-plum": [
    [0.82, 1.1, 1.1],
    [1.12, 0.78, 0.9]
  ],
  // The last green to gold.
  "weeping-willow": [
    [0.72, 1.05, 1.1],
    [1.12, 0.94, 0.85]
  ],
  // Yellow-green to old gold.
  "european-hornbeam": [
    [0.74, 1.1, 1.1],
    [1.14, 0.86, 0.85]
  ],
  // Orange to dark red.
  rowan: [
    [1.05, 1.6, 1],
    [0.88, 0.32, 1]
  ],
  // Red, a few sprays still orange.
  "edo-higan-cherry": [
    [1.05, 1.7, 1],
    [0.95, 0.3, 1]
  ],
  // The last green to clear yellow.
  ginkgo: [
    [0.86, 1.05, 1.3],
    [1.1, 0.97, 0.8]
  ],
  // Scarlet to deep red.
  "japanese-maple": [
    [1.1, 1.7, 0.9],
    [0.9, 0.3, 1.1]
  ],
  // Amber to red-orange.
  "japanese-zelkova": [
    [1, 1.45, 1],
    [1, 0.55, 1]
  ],
  // Yellow-green through copper to red-brown.
  "european-beech": [
    [0.86, 1.3, 1.2],
    [1.14, 0.7, 0.8]
  ],
  // Olive through gold to russet.
  "pedunculate-oak": [
    [0.8, 1.16, 1],
    [1.2, 0.84, 1]
  ],
  // Green to gold.
  "small-leaved-lime": [
    [0.83, 1.0425, 1.17],
    [1.17, 0.9575, 0.83]
  ]
};
/** The month before: from leaves still green to the first yellow ones, on the plain atlas. */
const FIRST_TURN: readonly [Rgb, Rgb] = [
  [0.8, 0.86, 0.6],
  [2.5, 1.3, 0.26]
];
/** How far each tree has got then, from its last sprays to its first; the maple is late. */
const FIRST_TURNED: Partial<Record<TreeAssetId, readonly [number, number]>> = {
  "edo-higan-cherry": [0, 0.85],
  ginkgo: [0.3, 1],
  "japanese-maple": [0, 0.5],
  "japanese-zelkova": [0.15, 0.95]
};
/** What a tree shows where its files are named otherwise; `default`: without a month, as in the other editions. */
const SHOWS: Partial<Record<TreeAssetId, Partial<Record<TreeAppearance | "default", TreeAssetLook>>>> = {
  "date-palm": { default: "fruit", unripe: "fruit" },
  "domestic-apple": { default: "fruit" },
  "european-pear": { default: "fruit" },
  "european-plum": { default: "fruit" },
  olive: { default: "fruit" },
  rowan: { default: "fruit" },
  tamarisk: { default: "bloom" }
};
/** Share of the sprays that a dry season leaves on the tree. */
const SPARSE = 0.45;
/** The atlas's lower quarter is bark. */
const BARK_V = 0.75;
/** Lower than the usual 0.5: the smoothed edge of alpha-to-coverage starts here, and distant crowns stay full. */
const ALPHA_TEST = 0.35;
/**
 * The far tier nears the plain low tier over its range: its cards lose this share of their contrast, which also shimmers
 * less, and the cut moves so that they cover what the low tier covers. Shadows keep ALPHA_TEST.
 */
const FADE = {
  start: 1.4 * TREE_LOD_DISTANCES.high,
  end: TREE_LOD_DISTANCES.medium,
  mix: 0.75,
  cut: { leafy: 0.12, bare: 0.42, bloom: 0.12, fruit: 0.12 }
} as const;

interface Fade {
  colour: THREE.Color;
  cut: number;
}
interface LoadedLook {
  tiers: Record<TreeAssetTier, THREE.BufferGeometry>;
  texture: THREE.Texture;
  /** `fade`: what a far tree's cards turn into at the end of their range. */
  createMaterial(map: THREE.Texture, fade?: Fade): THREE.Material;
  /** Models drawn with the atlas; the GPU copy goes with the last one. */
  users: number;
}
interface Pending {
  loaders: BlenderAssetLoaders;
  promise: Promise<void>;
  resolve(): void;
  reject(error: unknown): void;
}

const loaded = new Map<string, LoadedLook>();
const pending = new Map<string, Pending>();

function lookOf(id: TreeAssetId, options?: TreeAppearanceOptions): TreeAssetLook {
  const appearance = options?.appearance,
    own = appearance === "bare" || appearance === "bloom" || appearance === "fruit" ? appearance : "leafy",
    look = SHOWS[id]?.[appearance ?? "default"] ?? own;
  return TREE_ASSET_MANIFEST.trees[id].looks[look] ? look : "leafy";
}
const foliageOf = (look: TreeAssetLook, options?: TreeAppearanceOptions): Foliage => {
  if ((look === "fruit" || look === "leafy") && options?.autumnPalette) return "autumn";
  if (look !== "leafy") return look;
  if (options?.appearance === "turning" || options?.appearance === "flush") return options.appearance;
  return options?.appearance === "autumn" || options?.autumnPalette ? "autumn" : "leaf";
};

/** Both faces of a card take the crown's own normal: a leaf spray has no lit front and dark back. */
async function materialFactory({
  nodeMaterials,
  alphaToCoverage
}: BlenderAssetLoaders): Promise<LoadedLook["createMaterial"]> {
  const settings = {
    vertexColors: true,
    side: THREE.DoubleSide,
    alphaTest: ALPHA_TEST,
    alphaToCoverage
  } as const;
  if (nodeMaterials) {
    const [{ MeshLambertNodeMaterial }, tsl] = await Promise.all([import("three/webgpu"), import("three/tsl")]);
    const { attribute, float, mix, normalViewGeometry, positionView, smoothstep, step, texture, uniform, uv, vec4 } =
      tsl;
    return (map, fade) => {
      const material = new MeshLambertNodeMaterial({ ...settings, map, vertexColors: !fade });
      material.normalNode = normalViewGeometry;
      if (fade) {
        const texel = texture(map);
        const far = smoothstep(FADE.start, FADE.end, positionView.length()).mul(step(uv().y, BARK_V));
        const painted = texel.rgb.mul(attribute<"vec3">("color", "vec3"));
        material.colorNode = vec4(
          mix(painted, uniform(new THREE.Vector3().setFromColor(fade.colour)), far.mul(FADE.mix)),
          1
        );
        // The shadow pass multiplies the map's alpha by the colour's, so the cut-out stays out of colorNode.
        material.opacityNode = texel.a;
        material.alphaTestNode = mix(float(ALPHA_TEST), float(fade.cut), far);
      }
      return material;
    };
  }
  return (map, fade) => {
    const material = new THREE.MeshLambertMaterial({ ...settings, map });
    material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <normal_fragment_begin>",
        THREE.ShaderChunk.normal_fragment_begin.replace("normal *= faceDirection;", "")
      );
      if (!fade) return;
      shader.uniforms.fadeColour = { value: fade.colour };
      shader.uniforms.fadeCut = { value: fade.cut };
      shader.fragmentShader = `uniform vec3 fadeColour;\nuniform float fadeCut;\n${shader.fragmentShader}`
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          float far = smoothstep( ${FADE.start.toFixed(1)}, ${FADE.end.toFixed(1)}, length( vViewPosition ) ) * step( vMapUv.y, ${BARK_V} );
          diffuseColor.rgb = mix( diffuseColor.rgb, fadeColour, far * ${FADE.mix} );
          float cut = mix( alphaTest, fadeCut, far );`
        )
        .replace("#include <alphatest_fragment>", THREE.ShaderChunk.alphatest_fragment.replaceAll("alphaTest", "cut"));
    };
    material.customProgramCacheKey = () => (fade ? "tree-card-fade" : "tree-card-normals");
    return material;
  };
}

async function loadLook(loaders: BlenderAssetLoaders, id: TreeAssetId, look: TreeAssetLook): Promise<LoadedLook> {
  const info = TREE_ASSET_MANIFEST.trees[id].looks[look]!;
  const base = `${import.meta.env.BASE_URL}models/trees/`;
  const [model, texture, createMaterial] = await Promise.all([
    loaders.gltf.loadAsync(base + info.file),
    loaders.ktx2.loadAsync(base + info.texture.file),
    materialFactory(loaders)
  ]);
  model.scene.updateMatrixWorld(true);
  const geometryOf = (tier: TreeAssetTier) => {
    const { node } = info.tiers[tier];
    const mesh = model.scene.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(node));
    if (!(mesh instanceof THREE.Mesh)) throw new Error(`Tree model ${info.file}: no mesh ${node}`);
    return floatGeometry(mesh.geometry, mesh.matrixWorld);
  };
  const tiers = { near: geometryOf("near"), mid: geometryOf("mid"), far: geometryOf("far") };
  model.scene.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    (object.material as THREE.Material).dispose();
  });
  texture.name = info.texture.file;
  texture.colorSpace = THREE.SRGBColorSpace;
  // Bark repeats along the wood; glTF UVs start at the top left, as the atlas rows do.
  texture.wrapS = THREE.RepeatWrapping;
  texture.flipY = false;
  texture.anisotropy = 4;
  return { tiers, texture, createMaterial, users: 0 };
}

export function treeAssetReady(id: TreeAssetId, options?: TreeAppearanceOptions): boolean {
  return loaded.has(`${id}/${lookOf(id, options)}`);
}

/**
 * Loads the files of a look, once per page; null while no renderer can say which textures it takes. A failure rejects
 * and leaves the next call to try again. A new renderer drops the old one's transcoder, so its unfinished loads restart.
 */
export function loadTreeAsset(id: TreeAssetId, options?: TreeAppearanceOptions): Promise<void> | null {
  const look = lookOf(id, options),
    key = `${id}/${look}`;
  if (loaded.has(key)) return Promise.resolve();
  const loaders = blenderAssetLoaders();
  if (!loaders) return null;
  let entry = pending.get(key);
  if (entry?.loaders === loaders) return entry.promise;
  if (entry) entry.loaders = loaders;
  else {
    entry = { loaders, ...Promise.withResolvers<void>() };
    pending.set(key, entry);
  }
  const waiting = entry;
  loadLook(loaders, id, look).then(
    result => {
      if (loaded.has(key)) return;
      loaded.set(key, result);
      pending.delete(key);
      waiting.resolve();
    },
    error => {
      if (waiting.loaders !== loaders || loaded.has(key)) return;
      pending.delete(key);
      waiting.reject(error);
    }
  );
  return waiting.promise;
}

/** For each vertex the one that stands for its card, or -1 on the wood. A card's two triangles share an edge. */
function cardOwners(geometry: THREE.BufferGeometry): Int32Array {
  const uv = geometry.getAttribute("uv"),
    index = geometry.index!,
    owners = new Int32Array(uv.count).fill(-1);
  for (let t = 0; t < index.count; t += 3) {
    const corners = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    if (uv.getY(corners[0]) >= BARK_V) continue;
    const owner = corners.map(v => owners[v]).find(v => v >= 0) ?? corners[0];
    for (const v of corners) if (owners[v] < 0) owners[v] = owner;
  }
  return owners;
}

/**
 * Bark keeps its colour; leaf and twig cards take the foliage colour of the month, turning spray by spray.
 * Returns the mean colour painted on the cards.
 */
function paint(geometry: THREE.BufferGeometry, id: TreeAssetId, tier: TreeAssetTier, foliage: Foliage): THREE.Color {
  const source = geometry.getAttribute("color"),
    position = geometry.getAttribute("position");
  const turning = foliage === "turning",
    tints = FOLIAGE_TINTS[id],
    tint: Rgb = turning ? [1, 1, 1] : (tints[foliage] ?? tints.leaf)[tier],
    turn = turning ? FIRST_TURN : foliage === "autumn" ? AUTUMN_TURN[id] : undefined,
    [from, to] = (turning && FIRST_TURNED[id]) || [0, 1],
    scale = 1 / TREE_ASSET_MANIFEST.trees[id].colourScale;
  const colors = new Float32Array(source.count * 3);
  for (let i = 0; i < source.count; i++)
    for (let c = 0; c < 3; c++) colors[i * 3 + c] = source.getComponent(i, c) * scale;
  const owners = cardOwners(geometry);
  const mean = new THREE.Color(0, 0, 0);
  let cards = 0;
  for (let v = 0; v < source.count; v++) {
    const owner = owners[v];
    if (owner < 0) continue;
    const turned = turn
      ? from + (to - from) * positionHash(position.getX(owner), position.getY(owner), position.getZ(owner))
      : 0;
    for (let c = 0; c < 3; c++)
      colors[v * 3 + c] *= tint[c] * (turn ? turn[0][c] + (turn[1][c] - turn[0][c]) * turned : 1);
    mean.r += colors[v * 3];
    mean.g += colors[v * 3 + 1];
    mean.b += colors[v * 3 + 2];
    cards++;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return mean.multiplyScalar(1 / Math.max(1, cards));
}

/** Drops whole sprays, always the same ones, until SPARSE of them are left. Wood stays. */
function thinOut(geometry: THREE.BufferGeometry) {
  const owners = cardOwners(geometry),
    position = geometry.getAttribute("position"),
    index = geometry.index!,
    kept: number[] = [];
  for (let t = 0; t < index.count; t += 3) {
    const owner = owners[index.getX(t)];
    if (owner < 0 || positionHash(position.getX(owner), position.getY(owner), position.getZ(owner)) < SPARSE)
      kept.push(index.getX(t), index.getX(t + 1), index.getX(t + 2));
  }
  geometry.setIndex(kept);
}

/** A model in metres from the loaded files, or undefined while they are not loaded. The caller disposes it. */
export function createTreeAssetModel(
  id: TreeAssetId,
  tier: TreeAssetTier,
  options?: TreeAppearanceOptions
): CityStructureMeshes | undefined {
  const look = lookOf(id, options),
    files = loaded.get(`${id}/${look}`);
  if (!files) return undefined;
  const geometry = files.tiers[tier].clone();
  const painted = paint(geometry, id, tier, foliageOf(look, options));
  if (options?.appearance === "sparse") thinOut(geometry);
  const [r, g, b] = TREE_ASSET_MANIFEST.trees[id].looks[look]!.texture.cardColour;
  const fade = { colour: painted.multiply(new THREE.Color(r, g, b)), cut: FADE.cut[look] };
  const material = files.createMaterial(files.texture, tier === "far" ? fade : undefined);
  files.users++;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `${id}-${look}-${tier}`;
  // Instances draw this mesh as it is: its cut-out cannot be baked into vertex colours (bvInstances.ts).
  mesh.userData.instancePrototype = true;
  geometry.userData = { treeExtent: TREE_ASSET_MANIFEST.trees[id].looks[look]!.extent };
  const group = new THREE.Group();
  group.name = id;
  group.add(mesh);
  let disposed = false;
  return {
    group,
    pickables: [mesh],
    dispose() {
      if (disposed) return;
      disposed = true;
      geometry.dispose();
      material.dispose();
      if (--files.users === 0) files.texture.dispose();
    }
  };
}
