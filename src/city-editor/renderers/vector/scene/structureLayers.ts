import * as THREE from "three";
import { ROAD_TOP_Y } from "@/city3d/core/roadGeometry";
import { LAND_Y, WATER_Y } from "@/city3d/core/waterGeometry";
import { createDryBridge, createTownBridgesAt } from "@/city3d/three/bridgeMeshes";
import { fortificationPartsAvailable } from "@/city3d/three/fortificationAssets";
import { createTownRoads } from "@/city3d/three/roadMeshes";
import { createStructureMassing } from "@/city3d/three/structureMeshes";
import { createTownWallParts } from "@/city3d/three/townWallMeshes";
import { ROAD_SURFACE_IDS } from "@/utils/roadSurface";
import type { VectorRenderData } from "../renderDataTypes";
import { markCover, type SceneGround } from "./groundCovers";
import { roadLook } from "./groundLooks";
import type { SceneContext, VectorSceneLayer } from "./sceneContext";

// The mesh editor's land lies at LAND_Y and its water at WATER_Y; here the land is at the datum.
/** On relief the road meets a bridge this far over its `bridgeLevel` (`vectorTerrain`). */
const HEAD_TO_ROAD_METERS = 0.3;
const LEVEL_GROUND = { heightAt: () => LAND_Y, surfaceAt: () => LAND_Y };

type StructureOwner = NonNullable<VectorRenderData["structures"]>[number];

/** Walls, towers, gates and bridges use the mesh editor's structure massing, one group per owner for picking. */
export function addStructures(ctx: SceneContext): void {
  const { data, layer } = ctx;
  for (const owner of data.structures ?? []) {
    if (!owner.parts.length) continue;
    layer(
      `structure:${owner.owner}`,
      [
        owner,
        data.wallProfile,
        data.wallPeriod,
        !!data.terrain,
        data.terrain ? data.revision : 0,
        fortificationPartsAvailable()
      ],
      () => bridgeModel(ctx, owner) ?? structureModel(ctx, owner)
    );
  }
}

/** The modular bridge of an owner that has a site for one, if a model spans it. */
function bridgeModel(
  { data, datum }: SceneContext,
  owner: StructureOwner
): Omit<VectorSceneLayer, "stamp"> | undefined {
  // On relief the modular bridge stands on its heads' level over the river's own water (P9j-4), as its
  // massing deck did; on flat ground on the mesh editor's land and water levels.
  const onRelief = !!data.terrain && owner.bridgeLevel !== undefined && !!data.ground;
  if (!owner.bridgeSite || (data.terrain && !onRelief)) return undefined;
  const head = owner.bridgeLevel ?? 0,
    dry = onRelief ? owner.dryBridge : undefined,
    bridges = dry
      ? createDryBridge(owner.bridgeSite, dry)
      : onRelief
        ? createTownBridgesAt(
            [owner.bridgeSite],
            { heightAt: () => head, surfaceAt: () => head },
            p => data.ground!.waterAt(p),
            undefined,
            HEAD_TO_ROAD_METERS
          )
        : createTownBridgesAt([owner.bridgeSite], LEVEL_GROUND, () => WATER_Y, undefined, ROAD_TOP_Y - LAND_Y),
    holder = new THREE.Group();
  if (bridges.replaced.size) {
    holder.position.set(-data.center[0], onRelief ? -datum : -datum - LAND_Y, data.center[1]);
    holder.userData = {
      id: owner.owner,
      kind: owner.kind,
      representation: "bv-bridge"
    };
    holder.add(bridges.group);
    return {
      object: holder,
      dispose: () => bridges.dispose(),
      massed: [owner.owner]
    };
  }
  bridges.dispose();
  return undefined;
}

/** An owner's walls: stone curtains as BV parts, the rest as massing. */
function structureModel(
  { data, datum, quality, prototypes, onPartsLoaded }: SceneContext,
  owner: StructureOwner
): Omit<VectorSceneLayer, "stamp"> {
  // Town walls take the mesh editor's curtain, towers and gatehouses (P2d-2), timber ones in their own style; the
  // massing keeps the rest (footings, bridges).
  const stonework =
    owner.kind === "wall" && (owner.material === "stone" || owner.timberStyle)
      ? createTownWallParts(owner.parts, prototypes, quality, {
          profile: data.wallProfile ?? "legacy",
          period: data.wallPeriod,
          style: owner.timberStyle,
          wallIds: [owner.owner],
          gates: owner.gates ?? [],
          waterGates: owner.waterGates,
          onPartsLoaded
        })
      : undefined;
  const meshes = createStructureMassing(owner.parts.filter(p => !stonework?.replaced.has(p.id))),
    holder = new THREE.Group();
  if (stonework) holder.add(stonework.group);
  // Massing is in plan metres at absolute heights; the scene group sits at the centre and the datum.
  holder.position.set(-data.center[0], -datum, data.center[1]);
  holder.userData = {
    id: owner.owner,
    kind: owner.kind,
    representation: "structure-massing"
  };
  holder.add(meshes.group);
  return {
    object: holder,
    dispose: () => {
      stonework?.dispose();
      meshes.dispose();
    },
    massed: [owner.owner]
  };
}

const ROAD_NAME = "ce-road-",
  /** The pictures are lighter to the eye than the plain colour they are the mean of. */
  ROAD_WEAR = 0.8;

/** Gives the wearing courses the pictures of the ground, in their own mean colours. Returns what takes them off again. */
function dressRoads(roads: THREE.Object3D, ground: SceneGround): () => void {
  const plain = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  for (const mesh of roads.children) {
    const surface = ROAD_SURFACE_IDS.find(id => mesh.name === ROAD_NAME + id);
    if (!(mesh instanceof THREE.Mesh) || !surface) continue;
    const colors = mesh.geometry.getAttribute("color") as THREE.BufferAttribute,
      mean = [0, 0, 0];
    for (let i = 0; i < colors.count; i++)
      for (let c = 0; c < 3; c++) mean[c] += colors.getComponent(i, c) / colors.count;
    const color = `#${new THREE.Color(mean[0], mean[1], mean[2]).multiplyScalar(ROAD_WEAR).getHexString()}`,
      dressed = roadLook(surface, color, ground.land, ground.winter);
    if (!dressed) continue;
    markCover(mesh.geometry, ground.index(dressed.look));
    plain.set(mesh, mesh.material);
    mesh.material = ground.material(dressed.kind, { factor: -1, units: -1 });
  }
  return () => {
    for (const [mesh, material] of plain) mesh.material = material;
  };
}

/**
 * Roads use the mesh editor's wearing-course meshes. Their outlines stay as hidden pick targets, so a road or fabric line
 * is still selected by its own id. Returns whether there are any.
 */
export function addRoads({ data, datum, ground, layer }: SceneContext): boolean {
  if (!data.roads?.ribbons.length) return false;
  const heightAt = data.surfaces.find(s => s.kind === "road" && s.heightAt)?.heightAt;
  // A relief's height function is not data: such roads are rebuilt every time (key by the document revision).
  // On relief each road rides its own profile, level across; its edges' faces and steps are drawn apart (P8d).
  const surfaceAt = data.reliefRoads?.surfaceAt ?? heightAt;
  layer("roads", [data.roads, surfaceAt ? data.revision : 0, ground?.land, ground?.winter], () => {
    const roads = createTownRoads(data.roads!.ribbons, data.roads!.water, surfaceAt),
      holder = new THREE.Group();
    // The mesh editor's land lies at LAND_Y and its roads just above; here the land is at the datum.
    holder.position.set(-data.center[0], -datum - LAND_Y, data.center[1]);
    holder.add(roads.parent);
    const undress = ground ? dressRoads(roads.parent, ground) : () => {};
    return {
      object: holder,
      dispose: () => {
        undress();
        roads.dispose();
      }
    };
  });
  return true;
}
