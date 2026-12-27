import * as THREE from "three";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import distantJson from "./distantTrees.json";
import { foliagePaint } from "./treeAssetColours";
import { TREE_ASSET_MANIFEST, type TreeAssetId } from "./treeAssetManifest";
import { positionHash, type TreeAppearanceOptions } from "./treeSeasonLayers";

/** What scripts/lib/distantTrees.mjs wrote: three numbers a corner in centimetres or hundredths, `wood` 1 for bark and 0 for foliage. */
interface DistantShell {
  position: number[];
  normal: number[];
  light: number[];
  wood: number[];
  index: number[];
}
const SHELLS = distantJson as Record<TreeAssetId, { leafy: DistantShell; bare?: DistantShell }>;
/** A dry season leaves a thinner, narrower crown: horizontal and vertical share of it. */
const SPARSE = [0.84, 0.6] as const;

/**
 * The tree beyond the textured tiers: an opaque shell in the mean colours that the farthest cards fade to, for every look of
 * the month. It needs no files, so it can be built at once.
 */
export function createDistantTree(id: TreeAssetId, options?: TreeAppearanceOptions): CityStructureMeshes {
  const { look, foliage, colourAt } = foliagePaint(id, options),
    shell = (look === "bare" && SHELLS[id].bare) || SHELLS[id].leafy,
    { cardColour, barkColour } = TREE_ASSET_MANIFEST.trees[id].looks[look]!.texture;
  const count = shell.wood.length,
    position = Float32Array.from(shell.position, x => x / 100),
    colour = new Float32Array(count * 3);
  if (options?.appearance === "sparse") {
    const ys = shell.wood.flatMap((wood, i) => (wood ? [] : [position[i * 3 + 1]])),
      middle = (Math.min(...ys) + Math.max(...ys)) / 2;
    shell.wood.forEach((wood, i) => {
      if (wood) return;
      position[i * 3] *= SPARSE[0];
      position[i * 3 + 1] = middle + (position[i * 3 + 1] - middle) * SPARSE[1];
      position[i * 3 + 2] *= SPARSE[0];
    });
  }
  for (let i = 0; i < count; i++) {
    const [x, y, z] = shell.position.slice(i * 3, i * 3 + 3),
      hash = positionHash(x / 100, y / 100, z / 100),
      paint = shell.wood[i]
        ? barkColour
        : colourAt("far", hash).map((c, k) => c * cardColour[k] * (0.92 + 0.16 * hash));
    // Light passes through petals: crowns in blossom are pale inside, as their cards are.
    const pale = foliage === "bloom" && !shell.wood[i] ? 0.45 : 1;
    for (let k = 0; k < 3; k++) colour[i * 3 + k] = paint[k] * (1 - (1 - shell.light[i * 3 + k] / 100) * pale);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute(
    "normal",
    new THREE.Float32BufferAttribute(shell.normal, 3).applyNormalMatrix(new THREE.Matrix3())
  );
  geometry.setAttribute("color", new THREE.BufferAttribute(colour, 3));
  geometry.setIndex(shell.index);
  geometry.userData = { treeExtent: TREE_ASSET_MANIFEST.trees[id].looks.leafy.extent };
  // Blades and the cut ends of limbs show both faces.
  const open = look === "bare" || id === "date-palm";
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: open ? THREE.DoubleSide : THREE.FrontSide
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `${id}-${look}-distant`;
  mesh.userData.instancePrototype = true;
  const group = new THREE.Group();
  group.name = id;
  group.add(mesh);
  return {
    group,
    pickables: [mesh],
    dispose() {
      geometry.dispose();
      material.dispose();
    }
  };
}
