import * as THREE from "three";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorLandscapeTree } from "@/city-editor/types/vector/landscape";
import { createOpenSpaceTreeLod } from "@/city3d/three/openSpaceTreeLod";
import type { TreeSeason } from "@/city3d/treeSeason";

/**
 * Single trees of the landscape, such as the fruit trees of backyards: they keep the saved crown radius, height, heading
 * and ground, and take their detail from the camera as park trees do. Nothing is drawn before the first `update`.
 */
export function createVectorLandscapeTrees(
  trees: (VectorLandscapeTree & { elevationMeters: number })[],
  origin: Point,
  datum: number,
  season?: TreeSeason,
  onModelsLoaded?: () => void,
  /** False draws every tree at full detail. */
  simplify = true
) {
  const group = new THREE.Group();
  group.name = "vector-landscape-trees";
  group.userData = {
    id: "landscape:trees",
    kind: "feature",
    featureKind: "landscape",
    representation: "bv-landscape"
  };
  const layers = [...new Set(trees.map(tree => tree.species))].map(species => {
    const own = trees.filter(tree => tree.species === species),
      place = (tree: VectorLandscapeTree): Point => [tree.point[0] - origin[0], tree.point[1] - origin[1]],
      heights = new Map(own.map(tree => [place(tree).join(), tree.elevationMeters - datum]));
    const layer = createOpenSpaceTreeLod(
      species,
      own.map(tree => ({
        model: species,
        point: place(tree),
        angle: tree.angleRadians,
        radius: tree.radiusMeters,
        height: tree.heightMeters
      })),
      point => heights.get(point.join()) ?? 0,
      season,
      onModelsLoaded,
      simplify
    );
    layer.group.userData.landscapeTrees = own.map(({ id }) => ({ id, species }));
    group.add(layer.group);
    return layer;
  });
  return {
    group,
    update(camera: THREE.PerspectiveCamera, viewportHeight: number) {
      let changed = false;
      for (const layer of layers) changed = layer.update(camera, viewportHeight) || changed;
      return changed;
    },
    dispose() {
      for (const layer of layers) layer.dispose();
    }
  };
}
