import * as THREE from "three";
import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import block from "@/buildings/blender/models/object.waterMill-block.high.json";
import door from "@/buildings/blender/models/object.waterMill-door.high.json";
import house from "@/buildings/blender/models/object.waterMill-house.high.json";
import plinth from "@/buildings/blender/models/object.waterMill-plinth.high.json";
import shaft from "@/buildings/blender/models/object.waterMill-shaft.high.json";
import sluice from "@/buildings/blender/models/object.waterMill-sluice.high.json";
import wheel from "@/buildings/blender/models/object.waterMill-wheel.high.json";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { WATERMILL_HOUSE_METERS } from "./millDimensions";
import { type LowBankWaterMill, type LowBankWaterMillOptions, WATER_MILL } from "./waterMill";

/** The house's river wall, through which the wheel's shaft runs (assets-src/models/watermill.py, `Z1`). */
const HOUSE_RIVER_FACE = WATERMILL_HOUSE_METERS.centerZ + WATERMILL_HOUSE_METERS.depth / 2;

/**
 * A Blender-built low-bank watermill (docs/plan/mv-blender-models.md §48, docs/plan/mv-blender-variable-kits.md V2):
 * the fixed mill house, and the wheel, shaft, race walls and sluice from unit parts fitted, as CE asks, to the bank's
 * drop, the wheel's radius, width and place and the flow's direction (facilityMeshes.ts). +x along the bank, +z to the
 * river, ground at y = 0.
 */
export function createBlenderWaterMill(
  spec: LowBankWaterMill,
  options: LowBankWaterMillOptions = {}
): CityStructureMeshes {
  const bankDrop = options.bankDrop ?? spec.bankDrop;
  const immersion = options.immersion ?? 0.35;
  const radius = options.wheelRadius ?? WATER_MILL.wheelRadius;
  const width = options.wheelWidth ?? 1.2;
  const centre = options.wheelCenter ?? WATER_MILL.wheelCenter;
  const hubY = radius - bankDrop - immersion;
  const waterY = -bankDrop;
  const parts: CityStructureMeshes[] = [];
  const group = new THREE.Group();
  group.name = `blender-${spec.id}`;
  // Parts carry the names CE and its tests look for (as the earlier model's did): the group, and the mesh in it.
  const place = (data: unknown, name: string, position: THREE.Vector3Tuple, scale: THREE.Vector3Tuple = [1, 1, 1]) => {
    const part = blenderModelMeshes(data as BlenderModelData);
    part.group.name = name;
    part.pickables[0].name = name;
    part.group.position.set(...position);
    part.group.scale.set(...scale);
    group.add(part.group);
    parts.push(part);
    return part;
  };
  place(house, "mill-house", [0, 0, 0]);
  place(plinth, "foundation", [0, 0, 0]);
  place(door, "entrance-door-board", [0, 0, 0]);
  place(wheel, "waterwheel-assembly", [centre.x, hubY, centre.z], [radius, radius, width]).pickables[0].name =
    "undershot-paddle";
  // The shaft from the far side of the wheel into the mill's river wall.
  const far = centre.z + width / 2 + 0.35;
  place(shaft, "wheel-axle", [centre.x, hubY, far], [1, 1, Math.max(0.1, far - HOUSE_RIVER_FACE + 0.3)]);
  // The race: a wall each side of the wheel from below the water to the bank, the sluice upstream of the wheel and a
  // low guide where the tail water leaves downstream.
  const length = 2 * radius + 4.5;
  const depth = bankDrop + 0.6;
  for (const side of [-1, 1])
    place(
      block,
      "race-wall",
      [centre.x - spec.flow * 0.5, 0, centre.z + side * (width / 2 + 0.55)],
      [length, depth, 0.4]
    );
  place(
    sluice,
    "low-sluice-gate",
    [centre.x - spec.flow * (radius + 1.8), waterY + 0.6, centre.z],
    [1, 1, width + 0.7]
  );
  place(
    block,
    "tailrace-guide",
    [centre.x + spec.flow * (radius + 2.8), waterY + 0.25, centre.z],
    [1.6, 0.3, width + 1.5]
  );
  return {
    group,
    pickables: parts.flatMap(part => part.pickables),
    dispose() {
      for (const part of parts) part.dispose();
    }
  };
}
