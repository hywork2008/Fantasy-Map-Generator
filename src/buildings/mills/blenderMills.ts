import * as THREE from "three";
import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import postBodyHigh from "@/buildings/blender/models/object.postMill.high.json";
import postSailsHigh from "@/buildings/blender/models/object.postMill-sails.high.json";
import towerBodyHigh from "@/buildings/blender/models/object.towerMill.high.json";
import towerSailsHigh from "@/buildings/blender/models/object.towerMill-sails.high.json";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { WINDMILL_HUB_HEIGHT_METERS } from "./millDimensions";

/** Where the sails' hub sits on each body (assets-src/models/windmill.py, `HUB`). */
const HUB_Z = { post: 3.3, tower: 4.0 } as const;
const DATA = {
  post: { body: postBodyHigh, sails: postSailsHigh },
  tower: { body: towerBodyHigh, sails: towerSailsHigh }
} as const;

/**
 * A Blender-built windmill (docs/plan/mv-blender-models.md §46): the body and its sails, the sails in the named group
 * `sail-assembly` at the hub so CE can turn them to a mill's sail angle (facilityMeshes.ts), as with the earlier models.
 */
export function createBlenderWindmill(kind: "post" | "tower"): CityStructureMeshes {
  const body = blenderModelMeshes(DATA[kind].body as unknown as BlenderModelData);
  const sails = blenderModelMeshes(DATA[kind].sails as unknown as BlenderModelData);
  const rotor = new THREE.Group();
  rotor.name = "sail-assembly";
  rotor.position.set(0, WINDMILL_HUB_HEIGHT_METERS[kind], HUB_Z[kind]);
  rotor.add(sails.group);
  const group = new THREE.Group();
  group.name = `blender-${kind}-mill`;
  group.add(body.group, rotor);
  return {
    group,
    pickables: [...body.pickables, ...sails.pickables],
    dispose() {
      body.dispose();
      sails.dispose();
    }
  };
}
