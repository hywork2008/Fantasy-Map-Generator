import * as THREE from "three";
import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import bargeHull from "@/buildings/blender/models/ship.barge.high.json";
import bargeHatch from "@/buildings/blender/models/ship.barge-hatch.high.json";
import bargeSet from "@/buildings/blender/models/ship.barge-set.high.json";
import caravelHull from "@/buildings/blender/models/ship.caravel.high.json";
import caravelFurled from "@/buildings/blender/models/ship.caravel-furled.high.json";
import caravelHatch from "@/buildings/blender/models/ship.caravel-hatch.high.json";
import caravelSet from "@/buildings/blender/models/ship.caravel-set.high.json";
import sloopHull from "@/buildings/blender/models/ship.sloop.high.json";
import sloopFurled from "@/buildings/blender/models/ship.sloop-furled.high.json";
import sloopHatch from "@/buildings/blender/models/ship.sloop-hatch.high.json";
import sloopSet from "@/buildings/blender/models/ship.sloop-set.high.json";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import type { SailingShipState } from "./sailingAssembly";

export type BlenderShipKind = "caravel" | "sloop" | "barge";
/** The hatch is its own mesh, named as CE's cargo handling looks for it (cargoGeometry.ts). */
const DATA: Record<
  BlenderShipKind,
  { hull: unknown; set: unknown; furled: unknown; hatch: unknown; hatchName: string }
> = {
  caravel: { hull: caravelHull, set: caravelSet, furled: caravelFurled, hatch: caravelHatch, hatchName: "cargo-hatch" },
  sloop: { hull: sloopHull, set: sloopSet, furled: sloopFurled, hatch: sloopHatch, hatchName: "fore-hatch" },
  barge: { hull: bargeHull, set: bargeSet, furled: bargeSet, hatch: bargeHatch, hatchName: "cargo-deck" }
};

/**
 * A Blender-built ship (assets-src/models/ships.py, docs/plan/mv-blender-models.md §47): the hull, named
 * `hull-topsides` because CE scales each ship to it (shipMeshes.ts), the rest of the ship with its sails set or
 * furled, and the hatch where CE loads its cargo (cargoGeometry.ts). Bow toward +x, waterline at y = 0.
 */
export function createBlenderShip(
  kind: BlenderShipKind,
  { sails = "set" }: SailingShipState = {}
): CityStructureMeshes {
  const hull = blenderModelMeshes(DATA[kind].hull as BlenderModelData);
  hull.pickables[0].name = "hull-topsides";
  const rest = blenderModelMeshes(DATA[kind][sails === "furled" ? "furled" : "set"] as BlenderModelData);
  const hatch = blenderModelMeshes(DATA[kind].hatch as BlenderModelData);
  hatch.pickables[0].name = DATA[kind].hatchName;
  const group = new THREE.Group();
  group.name = `blender-${kind}`;
  group.add(hull.group, rest.group, hatch.group);
  return {
    group,
    pickables: [...hull.pickables, ...rest.pickables, ...hatch.pickables],
    dispose() {
      hull.dispose();
      rest.dispose();
      hatch.dispose();
    }
  };
}
