import { facilityLodging, requestedFacilityCounts } from "@/city-editor/generators/facilitySettings";
import { placeInnsOnApproach } from "@/city-editor/generators/gateInnPlacement";
import { regionBoolean, regionsExceed } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { validateVectorInns } from "@/city-editor/generators/vector/inn";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorBlock, VectorPolygon } from "@/city-editor/types/vector/generation";
import { vectorCommerceInn } from "./commerce";
import { vectorWorksSite } from "./guilds";
import { joinedLand } from "./joinedLand";

/**
 * The wayside inns and caravanserais of an FMG town's economy on its busiest approach (P6e), by the mesh editor's
 * rules (`placeInnsOnApproach`): the largest yard first, just beyond the town edge beside the road, the next beyond
 * it. The approach is the FMG road with the most recorded traffic; with none, as in the mesh editor, no inn is
 * built. The site grows to take the inns placed beyond it.
 */
export function raiseVectorInns(
  doc: VectorCityDocument,
  blocks: VectorBlock[]
): { document: VectorCityDocument; wanted: number; placed: number } {
  const site = doc.site!,
    economy = site.descriptor?.economy,
    roads = site.descriptor?.roads ?? [],
    // With approach commerce one wayside inn outside the land main gate, its court sized by the gate's wagons,
    // replaces the economy's wayside inns; caravanserais stay (approach-commerce-quarters.md §6.2, P9f-2).
    commerce = vectorCommerceInn(doc),
    // The counts set in the city settings replace the economy's lodgings kind by kind (P9i-2).
    economic = facilityLodging(
      economy?.facilities ?? [],
      requestedFacilityCounts(doc.context.requestedSettings)
    ).filter(item => item.count > 0),
    wanted = commerce ? [commerce.lodging, ...economic.filter(item => item.kind !== "inn")] : economic;
  if (!wanted.length) return { document: doc, wanted: 0, placed: 0 };
  const busiest = commerce
    ? { path: commerce.path }
    : roads
        .map((road, i) => ({ road, path: doc.paths[`fmg-road:${road.routeId}:${i}`] }))
        .filter(r => r.path && (r.road.traffic ?? 0) > 0)
        .sort(
          (a, b) =>
            (b.road.traffic ?? 0) - (a.road.traffic ?? 0) || (b.road.trafficRank ?? 0) - (a.road.trafficRank ?? 0)
        )[0];
  // No approach with recorded traffic: the mesh editor builds no inn either, so none is missing.
  if (!busiest) return { document: doc, wanted: 0, placed: 0 };
  const { view, insideTown } = vectorWorksSite(doc, blocks);
  let points: Point[] = samplePath(busiest.path).map(s => s.point);
  // Townward end first.
  if (!insideTown(points[0]) && insideTown(points.at(-1)!)) points = [...points].reverse();
  const inns = placeInnsOnApproach(
    view,
    wanted,
    economy?.year ?? 0,
    {
      points,
      roadHalf: Math.max(busiest.path.width.leftMeters, busiest.path.width.rightMeters),
      groupId: busiest.path.id
    },
    commerce ? { admission: commerce.admission, seat: commerce.seat } : undefined
  );
  if (!inns.length) return { document: doc, wanted: wanted.length, placed: 0 };
  const outside = inns
    .map((inn): VectorPolygon => ({ outer: inn.footprint, holes: [] }))
    .filter(r => regionsExceed([r], site.domain, 1e-3));
  const next: VectorCityDocument = {
    ...doc,
    site: outside.length ? { ...site, domain: joinedLand(regionBoolean(site.domain, outside, "union")) } : site,
    environment: { features: {}, hidden: [], ...doc.environment, inns }
  };
  return validateVectorInns(next).length
    ? { document: doc, wanted: wanted.length, placed: 0 }
    : { document: next, wanted: wanted.length, placed: inns.length };
}
