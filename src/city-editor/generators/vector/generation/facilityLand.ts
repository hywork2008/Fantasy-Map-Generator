import RBush from "rbush";
import { gateOpening, junctionSurface, riverBridgeDecks } from "@/city-editor/generators/vector/geometry/network";
import { gallowsCommons, openLandmarkReservations } from "@/city-editor/generators/vector/landmark";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { type Box, boxOf } from "./perimeterPlan/boxes";

/** Land a facility keeps off: occupied sites, the yards of the windmills, the gallows and the leper hospital, the
 * common round the gallows, gate openings and junction discs. */
export function facilityLand(doc: VectorCityDocument) {
  const occupied = new RBush<Box & { polygon: VectorPolygon }>();
  occupied.load(
    [...vectorOccupiedSites(doc, "reserved"), ...openLandmarkReservations(doc), ...gallowsCommons(doc)].map(
      polygon => ({
        ...boxOf(polygon.outer),
        polygon
      })
    )
  );
  // Gate openings, junction discs and bridges are kept clear exactly as validation tests them, as the houses keep them.
  const protectedLand = new RBush<Box & { polygon: VectorPolygon }>();
  protectedLand.load(
    [
      ...Object.values(doc.connections.gates).map(g => ({ outer: gateOpening(doc, g), holes: [] })),
      ...Object.keys(doc.connections.nodes).flatMap(id => {
        const junction = junctionSurface(doc, id);
        return junction ? [junction] : [];
      }),
      ...riverBridgeDecks(doc)
    ].map(polygon => ({ ...boxOf(polygon.outer), polygon }))
  );
  return { occupied, protectedLand };
}
