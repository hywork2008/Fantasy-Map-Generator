import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { type CanopyLobe, type CanopyPalette, createCanopyLobes } from "./canopyLobes";
import { createTreeBase, type TrunkRing } from "./treeBase";
import type { TreeAppearance } from "./treePhenology";
import type { TreeQuality } from "./treeQuality";
import { limbGeometry, type TreeAppearanceOptions } from "./treeSeasonLayers";

/**
 * Distant silhouettes of the seasonal trees of Japan. Nearer ones are built in Blender (assets-src/trees) at the same
 * size; these also stand in for them while their files load.
 */

export const JAPANESE_TREES = ["edo_higan_cherry", "japanese_maple", "ginkgo", "japanese_zelkova"] as const;
export type JapaneseTree = (typeof JAPANESE_TREES)[number];

/** A ring of foliage masses: how many, their height, distance from the stem, and horizontal and vertical radius. */
type Whorl = readonly [count: number, y: number, out: number, wide: number, tall: number];
interface Silhouette {
  trunk: readonly TrunkRing[];
  roots: number;
  /** Where the limbs leave the stem, as a share of the height of the masses they carry. */
  fork: number;
  limb: number;
  whorls: readonly Whorl[];
  bark: number;
  /** Matched to the Blender crowns where they hand over, at 400 m. */
  foliage: Partial<Record<TreeAppearance, CanopyPalette>> & { leaf: CanopyPalette };
}

const trunk = (...rings: [y: number, radius: number][]): TrunkRing[] =>
  rings.map(([y, radius]) => ({ center: [0, y, 0], radius }));

const SILHOUETTES: Record<JapaneseTree, Silhouette> = {
  edo_higan_cherry: {
    trunk: trunk([0, 0.46], [2.6, 0.34], [6.2, 0.15], [9.4, 0.02]),
    roots: 1.1,
    fork: 0.4,
    limb: 0.17,
    whorls: [
      [5, 5.4, 3.3, 2.5, 2],
      [3, 8, 1.8, 2.6, 2.1],
      [1, 9.2, 0, 1.9, 1.75]
    ],
    bark: 0x4a3c37,
    foliage: {
      leaf: { hue: 0.26, saturation: 0.48, lightness: 0.165 },
      bloom: { hue: 0.966, saturation: 0.33, lightness: 0.8 },
      turning: { hue: 0.172, saturation: 0.727, lightness: 0.179 },
      autumn: { hue: 0.012, saturation: 0.893, lightness: 0.247 }
    }
  },
  japanese_maple: {
    trunk: trunk([0, 0.27], [1.8, 0.19], [4.8, 0.08], [7.2, 0.012]),
    roots: 0.8,
    fork: 0.35,
    limb: 0.1,
    whorls: [
      [5, 3.5, 2.7, 1.9, 0.95],
      [3, 5.3, 1.7, 2.2, 1.15],
      [1, 7.1, 0, 1.7, 1.25]
    ],
    bark: 0x6b6355,
    foliage: {
      leaf: { hue: 0.244, saturation: 0.55, lightness: 0.21 },
      turning: { hue: 0.189, saturation: 0.713, lightness: 0.215 },
      autumn: { hue: 0.008, saturation: 0.928, lightness: 0.314 }
    }
  },
  ginkgo: {
    trunk: trunk([0, 0.52], [4, 0.4], [12, 0.19], [18.6, 0.02]),
    roots: 1.2,
    fork: 0.62,
    limb: 0.12,
    whorls: [
      [4, 6, 2.7, 2.4, 2.6],
      [3, 10.2, 2.3, 2.7, 2.9],
      [2, 14.2, 1.1, 2.4, 2.8],
      [1, 17.5, 0, 1.4, 2.5]
    ],
    bark: 0x665f53,
    foliage: {
      leaf: { hue: 0.246, saturation: 0.49, lightness: 0.205 },
      turning: { hue: 0.135, saturation: 0.82, lightness: 0.28 },
      autumn: { hue: 0.107, saturation: 0.91, lightness: 0.393 }
    }
  },
  japanese_zelkova: {
    trunk: trunk([0, 0.6], [3.2, 0.46], [8, 0.21], [16.6, 0.02]),
    roots: 1.4,
    fork: 0.34,
    limb: 0.18,
    whorls: [
      [5, 9.8, 4.4, 3, 2.9],
      [4, 13.6, 3.2, 3.3, 3.1],
      [1, 16.2, 0, 3.1, 2.7]
    ],
    bark: 0x645f56,
    foliage: {
      leaf: { hue: 0.253, saturation: 0.47, lightness: 0.167 },
      turning: { hue: 0.15, saturation: 0.764, lightness: 0.202 },
      autumn: { hue: 0.04, saturation: 0.927, lightness: 0.311 }
    }
  }
};

function lobesOf(whorls: readonly Whorl[]): CanopyLobe[] {
  return whorls.flatMap(([count, y, out, wide, tall], row) =>
    Array.from({ length: count }, (_, i): CanopyLobe => {
      const angle = (i / count) * Math.PI * 2 + row * 0.7,
        lift = (i % 2 ? 0.18 : -0.18) * tall;
      return {
        center: new THREE.Vector3(Math.cos(angle) * out, y + (count > 1 ? lift : 0), Math.sin(angle) * out),
        radius: new THREE.Vector3(wide, tall, wide)
      };
    })
  );
}

export function createJapaneseTree(
  species: JapaneseTree,
  quality: TreeQuality,
  options: TreeAppearanceOptions = {}
): CityStructureMeshes {
  const shape = SILHOUETTES[species],
    lobes = lobesOf(shape.whorls),
    wanted = options.autumnPalette ? "autumn" : (options.appearance ?? "leaf"),
    appearance = wanted === "bare" || shape.foliage[wanted] ? wanted : "leaf",
    palette = appearance === "bare" ? undefined : shape.foliage[appearance];
  const limbs = lobes
    .filter(({ center }, i) => Math.hypot(center.x, center.z) > 0.1 && (!palette || i < 3))
    .map(({ center }): [THREE.Vector3, THREE.Vector3, number] => [
      new THREE.Vector3(0, center.y * shape.fork, 0),
      center.clone().multiply(new THREE.Vector3(1.25, 1.05, 1.25)),
      shape.limb
    ]);
  const parts = [createTreeBase(shape.trunk, shape.roots, 2, 4), ...limbGeometry(limbs, 3)].map(part => {
    if (!part.index) return part;
    const flat = part.toNonIndexed();
    part.dispose();
    return flat;
  });
  const wood = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  const bark = new THREE.Color(shape.bark);
  wood.setAttribute(
    "color",
    new THREE.Float32BufferAttribute(
      Array.from({ length: wood.getAttribute("position").count }, () => bark.toArray()).flat(),
      3
    )
  );
  const group = new THREE.Group();
  group.name = species.replaceAll("_", "-");
  group.userData.treeQuality = quality;
  group.userData.treeAppearance = appearance;
  const pickables: THREE.Mesh[] = [];
  const add = (geometry: THREE.BufferGeometry, name: string, side: THREE.Side) => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, side }));
    mesh.name = `${group.name}-${name}`;
    group.add(mesh);
    pickables.push(mesh);
  };
  add(wood, "stem-and-limbs", THREE.FrontSide);
  if (palette)
    add(createCanopyLobes(lobes, palette, 1603), appearance === "bloom" ? "blossom" : "foliage", THREE.DoubleSide);
  return {
    group,
    pickables,
    dispose() {
      for (const mesh of pickables) {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    }
  };
}
