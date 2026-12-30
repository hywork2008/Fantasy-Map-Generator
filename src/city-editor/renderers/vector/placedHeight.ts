import * as THREE from "three";
import { opusGuildHouseHeight } from "@/buildings/medieval/opusGuildHouse";
import { type OpusGuildHouseExterior, opusGuildHouseSpecOf } from "@/buildings/medieval/opusGuildHouseProfiles";
import { opusRearWorksHeight } from "@/buildings/medieval/opusRearWorks";
import { type OpusRearWorksExterior, opusRearWorksSpecOf } from "@/buildings/medieval/opusRearWorksProfiles";
import { opusWorkhomeHeight } from "@/buildings/medieval/opusWorkhome";
import { type OpusWorkhomeExterior, opusWorkhomeSpecOf } from "@/buildings/medieval/opusWorkhomeProfiles";
import { streetHouseKind, streetHouseStoreyTops } from "@/buildings/medieval/streetHouses";
import { placeableObject } from "@/buildings/placeableObjects";
import { placementHeight } from "@/buildings/placementModels";
import type { VectorPlacement } from "@/city-editor/types/vector/document";

/**
 * How high a placed building stands (docs/plan/ce-building-height-from-model.md). Its model says so, not the
 * document: a placement records which model stands where, on what ground and with how many storeys. Only a building
 * no model draws keeps a height of its own. Town walls, towers and gates are not placements; theirs is a design input.
 */

const STOREY_METERS = 3.2;
const UNKNOWN_METERS = 6;

const objectHeights = new Map<string, number>();
function placeableObjectHeight(id: string): number | undefined {
  const known = objectHeights.get(id);
  if (known !== undefined) return known;
  const object = placeableObject(id);
  if (!object) return undefined;
  const model = object.create();
  try {
    const height = new THREE.Box3().setFromObject(model.group, true).getSize(new THREE.Vector3()).y;
    objectHeights.set(id, height);
    return height;
  } finally {
    model.dispose();
  }
}

/** Whether the document itself says this placement is only an outline: no model stands for it. */
const isMassing = (p: VectorPlacement) =>
  p.building?.provenance === "provisional" || p.display?.provenance === "massing";

function heightOf(p: VectorPlacement, front: () => number | undefined): number {
  const model = isMassing(p)
    ? undefined
    : (front() ??
      placementHeight(p.modelId, p.appearance?.quality ?? "low") ??
      placementHeight(p.modelId, "low") ??
      placeableObjectHeight(p.modelId));
  return (
    model ??
    p.building?.heightMeters ??
    p.display?.heightMeters ??
    (p.building?.storeys ? p.building.storeys * STOREY_METERS : UNKNOWN_METERS)
  );
}

/** The height of a building's walls against its neighbours: a street house's eaves, any other building's top. Cheap
 * enough for every building of a town. */
export function placedWallHeight(p: VectorPlacement): number {
  return heightOf(p, () => (p.exterior ? streetHouseStoreyTops(p.modelId, p.exterior)?.at(-1) : undefined));
}

/** The full height of a building, for a reader who asks about one: a street house is measured with its own front. */
export function placedFullHeight(p: VectorPlacement): number {
  return heightOf(p, () => {
    const { modelId, exterior } = p;
    if (!exterior) return undefined;
    const kind = streetHouseKind(modelId);
    if (kind === "workhome") return opusWorkhomeHeight(opusWorkhomeSpecOf(modelId, exterior as OpusWorkhomeExterior)!);
    if (kind === "guild-house")
      return opusGuildHouseHeight(opusGuildHouseSpecOf(modelId, exterior as OpusGuildHouseExterior)!);
    if (kind === "rear-works")
      return opusRearWorksHeight(opusRearWorksSpecOf(modelId, exterior as OpusRearWorksExterior)!);
    return undefined;
  });
}
