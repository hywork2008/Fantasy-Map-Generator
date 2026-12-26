import * as THREE from "three";
import { attribute, positionGeometry, varying, vec2, vec3, vec4 } from "three/tsl";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { FOREST_ASSET_MANIFEST } from "@/buildings/landscape/forestAssetManifest";
import type { BankStyle } from "./shoreMap";
import { shoreAt } from "./shorePaint";

/** For `shoreRibbon`: the shore's paint over whatever the land beside it is. */
export function shoreRibbonMaterial(style: BankStyle): THREE.Material {
  const material = new MeshStandardNodeMaterial({
      roughness: 0.95,
      transparent: true,
      side: THREE.DoubleSide
    }),
    place = varying(attribute<"vec4">("shorePlace", "vec4")),
    { colour, cover } = shoreAt(
      varying(vec2(positionGeometry.x, positionGeometry.z.negate())),
      { inland: place.x, width: place.y, grain: place.z, armour: place.w },
      style,
      varying(attribute<"vec2">("shoreLie", "vec2"))
    );
  material.colorNode = vec4(colour, cover);
  return material;
}

/** For the forest's rocks, whose vertex colours are stored scaled. */
export function shoreRockMaterial(): THREE.Material {
  const material = new MeshStandardNodeMaterial({ roughness: 0.95 });
  // The river washes off the moss that rocks in a wood wear.
  const mossy = attribute<"vec3">("color", "vec3").div(FOREST_ASSET_MANIFEST.colourScale);
  material.colorNode = vec3(1.04, 1, 0.92).mul(mossy.g.mul(1.15).add(0.05));
  return material;
}
