import { SHIP_DIMENSIONS } from "@/city-editor/data/ships";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { BRUSH_SHIP_STATE } from "@/city-editor/generators/shipDisplayState";
import { containsRegion, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { validateVectorHarbor, vectorShipFootprint } from "@/city-editor/generators/vector/harbor";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import type { Point } from "@/city-editor/types/primitives";
import type { ShipDisplayState, ShipType } from "@/city-editor/types/ships";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorHarborShip } from "@/city-editor/types/vector/harbor";
import { commitVectorBeside } from "./objects";

/** Ids of the ships placed by hand (P9k-2), as the mesh editor's ship tool places them. */
export const VECTOR_SHIP_PREFIX = "manual:ship:";

export interface VectorShipChange {
  point?: Point;
  /** Plan rotation in radians, as the harbour plan stores it. */
  rotation?: number;
  length?: number;
  state?: ShipDisplayState;
}

/**
 * Commits a change to the harbour's ships beside the generated city. A ship stays in its water, deep enough for its
 * draught, clear of piers, other ships and the land's houses; one moved off its berth leaves its cargo handling.
 */
function editShips(source: VectorCityDocument, edit: (ships: VectorHarborShip[]) => void): VectorCityDocument {
  if (!source.environment?.harbor) throw Error("ship-harbor-required");
  return commitVectorBeside(source, doc => {
    const plan = doc.environment!.harbor!;
    edit(plan.ships);
    // A lighter takes its cargo from a ship that is still there.
    for (const s of plan.ships)
      if (s.cargo?.sourceShipId && !plan.ships.some(o => o.id === s.cargo!.sourceShipId)) delete s.cargo;
    if (validateVectorHarbor(doc).length) throw Error("ship-water");
    const houses = vectorOccupiedSites(doc, "site");
    if (plan.ships.some(s => regionsOverlap([vectorShipFootprint(s)], houses, 1e-5))) throw Error("ship-water");
  });
}

const checkLength = (type: ShipType, length: number) => {
  const d = SHIP_DIMENSIONS[type];
  if (!Number.isFinite(length) || length < d.minSizeMeters || length > d.maxSizeMeters) throw Error("ship-length");
};

/** Moves, turns, resizes or restyles one ship of the harbour. */
export function setVectorShip(source: VectorCityDocument, id: string, change: VectorShipChange): VectorCityDocument {
  const ship = source.environment?.harbor?.ships.find(s => s.id === id);
  if (!ship) throw Error("ship-required");
  if (change.point && !change.point.every(Number.isFinite)) throw Error("ship-transform");
  if (change.rotation !== undefined && !Number.isFinite(change.rotation)) throw Error("ship-transform");
  if (change.length !== undefined) checkLength(ship.type, change.length);
  return editShips(source, ships => {
    const s = ships.find(s => s.id === id)!,
      moved =
        (change.point && (change.point[0] !== s.point[0] || change.point[1] !== s.point[1])) ||
        (change.rotation !== undefined && change.rotation !== s.rotation) ||
        (change.length !== undefined && change.length !== s.length);
    if (change.point) s.point = [change.point[0], change.point[1]];
    if (change.rotation !== undefined) s.rotation = change.rotation;
    if (change.length !== undefined) s.length = change.length;
    if (change.state) s.state = { sails: change.state.sails, gunports: change.state.gunports };
    if (moved) delete s.cargo;
  });
}

/** Places a ship on the harbour's water, in the water body under its centre, moored to the nearest land. */
export function addVectorShip(
  source: VectorCityDocument,
  ship: { type: ShipType; point: Point; rotation: number; length: number; state?: ShipDisplayState }
): { document: VectorCityDocument; shipId: string } {
  const plan = source.environment?.harbor;
  if (!plan) throw Error("ship-harbor-required");
  if (!Object.hasOwn(SHIP_DIMENSIONS, ship.type)) throw Error("ship-type");
  if (!ship.point.every(Number.isFinite) || !Number.isFinite(ship.rotation)) throw Error("ship-transform");
  checkLength(ship.type, ship.length);
  const water = plan.navigation.depths.find(d => containsRegion([d.polygon], ship.point));
  if (!water || !plan.lands.length) throw Error("ship-water");
  const land = plan.lands
    .map(l => ({ id: l.id, dist: nearestOnPolyline(ship.point, [...l.polygon.outer, l.polygon.outer[0]]).dist }))
    .sort((a, b) => a.dist - b.dist)[0];
  let n = 1;
  while (plan.ships.some(s => s.id === `${VECTOR_SHIP_PREFIX}${n}`)) n++;
  const shipId = `${VECTOR_SHIP_PREFIX}${n}`;
  const document = editShips(source, ships => {
    ships.push({
      id: shipId,
      type: ship.type,
      point: [ship.point[0], ship.point[1]],
      rotation: ship.rotation,
      length: ship.length,
      state: { ...(ship.state ?? BRUSH_SHIP_STATE) },
      landId: land.id,
      waterId: water.id
    });
  });
  return { document, shipId };
}

/** Removes one ship of the harbour. */
export function removeVectorShip(source: VectorCityDocument, id: string): VectorCityDocument {
  if (!source.environment?.harbor?.ships.some(s => s.id === id)) throw Error("ship-required");
  return editShips(source, ships => {
    ships.splice(
      ships.findIndex(s => s.id === id),
      1
    );
  });
}
