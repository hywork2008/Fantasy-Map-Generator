/**
 * The bridge over the ditch before a fort's gate as a dry bridge of the document (docs/plan/ce-meshless-dry-bridge.md
 * §5): it stands from the ditch's outer lip to the gate, or to the drawbridge's leaf, which stays a part of the castle.
 */
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { bridgeGeometry, distance, nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import {
  DRY_BRIDGE_CLEARANCE_METERS,
  invalidateVectorTerrain,
  vectorTerrain
} from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { CASTLE_FEATURE_ID, FORT_GATE_BRIDGE_ID } from "./castleIds";
import type { FortApproachPlan } from "./fortApproach";
import { openRoadbed } from "./fortRoads";

/** The bridge's end keeps this far off the curtain's face. */
const WALL_CLEAR_METERS = 0.3;

/** Takes the gate's bridge away, before the works it stands among are laid again. */
export function removeFortGateBridge(doc: VectorCityDocument) {
  delete doc.connections.bridges[FORT_GATE_BRIDGE_ID];
  invalidateVectorTerrain(doc);
}

/**
 * Lays the bridge of `plan` on the approach, whose height is settled already: its deck runs straight between the
 * road's heights at its two ends, and the road's bed leaves off there. Where it cannot be laid nothing is changed, and
 * the castle draws the plan's own bridge.
 */
export function layFortGateBridge(doc: VectorCityDocument, plan: FortApproachPlan | undefined, wallHalfMeters: number) {
  const span = plan?.viaduct,
    path = doc.paths[`${CASTLE_FEATURE_ID}:approach`];
  if (!plan || !span || !plan.ditch || !path) return;
  const { gatePoint, outward } = plan,
    reach = Math.max(distance(gatePoint, span.stoneTo), wallHalfMeters + WALL_CLEAR_METERS),
    ends: [Point, Point] = [span.stoneFrom, [gatePoint[0] + outward[0] * reach, gatePoint[1] + outward[1] * reach]],
    [from, to] = ends.map(p => nearestRoadAnchor(path, p));
  // The road turned before the ditch's far lip: the bridge would not lie along it.
  if ([from, to].some((a, i) => distance(evaluateAnchor(path, a), ends[i]) > 0.05)) return;
  const { roadLevelAt } = vectorTerrain(doc),
    levels = ends.map(roadLevelAt);
  if (levels.some(level => level === null)) return;
  const r2 = (v: number) => Math.round(v * 100) / 100,
    deckMeters: [number, number] = [r2(levels[0]!), r2(levels[1]!)],
    before = doc.environment!.relief!.earthworks;
  doc.connections.bridges[FORT_GATE_BRIDGE_ID] = {
    id: FORT_GATE_BRIDGE_ID,
    roadPathId: path.id,
    from,
    to,
    deckMeters,
    structure: "stone",
    dryLandingMeters: 1,
    editPolicy: "editable"
  };
  try {
    bridgeGeometry(doc, doc.connections.bridges[FORT_GATE_BRIDGE_ID], vectorWaterSurfaces(doc));
    if (!openRoadbed(doc, path.id, ends, deckMeters)) throw new Error("bridge-reference");
    const laid = vectorTerrain(doc).dryBridges.find(b => b.id === FORT_GATE_BRIDGE_ID);
    if (!laid || Math.min(...deckMeters) - laid.lowestMeters < DRY_BRIDGE_CLEARANCE_METERS)
      throw new Error("dry-bridge-low");
  } catch {
    doc.environment!.relief!.earthworks = before;
    removeFortGateBridge(doc);
  }
}
