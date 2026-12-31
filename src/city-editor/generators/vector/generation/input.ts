import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { joinFixedBridges, layFixedBridges } from "./siteInput/fmgBridges";
import { openDescriptorInput } from "./siteInput/fmgInput";
import { endRoadsAtFerries, endRoadsAtShores, layFmgRoads } from "./siteInput/fmgRoads";
import { layBankRivers, layCrossedRivers, layRivers, layStandingWater } from "./siteInput/fmgWaters";
import { seal } from "./siteInput/seal";

export { filletCourse, siteDisk, withoutShortEnds, withoutSpikes } from "./siteInput/courses";
export { SHORE_ROAD_PREFIX } from "./siteInput/fmgRoads";
export { syntheticVectorInput, unavailableRoadBearings } from "./siteInput/synthetic";

export function vectorInputFromDescriptor(
  descriptor: BurgSiteDescriptor,
  /** Draw unsurveyed rivers as smooth curves through their course points (a synthesized meshless site). */
  options: { curvedRivers?: boolean } = {}
): VectorCityDocument {
  const input = openDescriptorInput(descriptor),
    { d, fixed, site } = input;
  layCrossedRivers(input);
  layRivers(input, options);
  layBankRivers(input);
  layStandingWater(input);
  layFmgRoads(input);
  endRoadsAtFerries(input);
  endRoadsAtShores(input);
  layFixedBridges(input);
  const doc = joinFixedBridges(input);
  const bounds = fixed?.requiredBounds ?? d.frame.requiredBounds;
  if (bounds)
    doc.frame.extentMeters = Math.max(
      doc.frame.extentMeters,
      2 * Math.max(Math.abs(bounds.minX), Math.abs(bounds.maxX), Math.abs(bounds.minY), Math.abs(bounds.maxY)) + 20
    );
  site.fixedPaths = Object.values(doc.paths).map(p => structuredClone(p));
  return seal(doc, site);
}
