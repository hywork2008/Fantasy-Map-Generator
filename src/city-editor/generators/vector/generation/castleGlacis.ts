/** The open ground kept around the castle. */

import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { vectorFortApproachPlan } from "./castleApproach";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { castleLandformFootprint } from "./castleLandform";
import { CASTLE_GLACIS_METERS, vectorCastleProfile } from "./castleProfile";

const ESPLANADE = { share: 0.5, min: 30, max: 100 };

/** How wide the open ground before a castle's precinct is: a bastioned citadel's esplanade grows with its size. */
export function castleGlacisWidth(side: number, bastioned: boolean): number {
  return bastioned ? Math.min(ESPLANADE.max, Math.max(ESPLANADE.min, side * ESPLANADE.share)) : CASTLE_GLACIS_METERS;
}

/**
 * The open ground about the castle's precinct (castle overhaul, 2026-11-27), for the urban stage to keep its blocks,
 * lots and houses off: the streets laid before it still cross it.
 */
export function vectorCastleGlacis(doc: VectorCityDocument): VectorPolygon[] {
  const feature = doc.environment?.features[CASTLE_FEATURE_ID],
    settings = doc.generation?.settings;
  if (!feature || !settings?.castle) return [];
  const site = feature.boundary.outer,
    side = Math.sqrt(Math.abs(regionArea({ outer: site, holes: [] }))),
    curtain = doc.paths[`${CASTLE_FEATURE_ID}:curtain`],
    apart = (!!curtain && !pathIsClosed(curtain)) || settings.castle.placement === "detached",
    width = castleGlacisWidth(side, vectorCastleProfile(doc, settings, apart).profile.style === "bastion-citadel");
  const outerPolys: VectorPolygon[] = [];
  try {
    outerPolys.push({ outer: offsetRing(site, width), holes: [] });
  } catch {
    // ignore invalid offset
  }
  // For any castle with its own hill/cliff landform (detached castles, forts, etc.), keep all urban blocks, lanes,
  // camp buildings and suburbs outside the entire foot of the landform so they never climb onto the castle's slopes.
  const landform = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform");
  if (landform?.kind === "castle-landform") {
    outerPolys.push(castleLandformFootprint(landform, 4));
  }
  const approachPlan = vectorFortApproachPlan(doc);
  if (approachPlan) {
    outerPolys.push(approachPlan.reserve);
    if (approachPlan.ditch) outerPolys.push(approachPlan.ditch.footprint);
  }
  if (!outerPolys.length) return [];
  try {
    const combined = outerPolys.length > 1 ? regionBoolean([outerPolys[0]], outerPolys.slice(1), "union") : outerPolys;
    return regionBoolean(combined, [{ outer: site, holes: [] }], "difference");
  } catch {
    return [];
  }
}
