import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { CityDocument } from "@/city-editor/types/document";
import {
  FIXED_SITE_CROSSING_BUDGETS,
  fixedCrossingsMatchFrame,
  validFixedBurgCrossings
} from "@/services/fixedBurgCrossingContract";
import { requiredSiteExtent } from "@/utils/requiredSiteBounds";

/** Preserve source geometry as read-only import data, independently of the editable mesh. */
export function applyImportedFixedCrossings(document: CityDocument, site?: BurgSiteDescriptor): void {
  const source = site?.fixedCrossings ?? document.importedFixedCrossings;
  if (source?.schemaVersion === 3 || source?.schemaVersion === 4) {
    const b = source.coverageBounds,
      half = document.frame.extentMeters / 2;
    if (!b || b.minX > -half || b.minY > -half || b.maxX < half || b.maxY < half)
      throw new RangeError("Regional river coverage does not contain the city frame");
  }
  if (!site) {
    if (
      document.importedFixedCrossings &&
      (!validFixedBurgCrossings(document.importedFixedCrossings, FIXED_SITE_CROSSING_BUDGETS) ||
        !Number.isFinite(document.frame.extentMeters) ||
        requiredSiteExtent(document.importedFixedCrossings.requiredBounds) > document.frame.extentMeters)
    )
      throw new RangeError("City frame does not contain imported fixed crossings");
    return;
  }
  const payload = site.fixedCrossings;
  if (!payload) {
    delete document.importedFixedCrossings;
    return;
  }
  if (!validFixedBurgCrossings(payload, FIXED_SITE_CROSSING_BUDGETS) || !fixedCrossingsMatchFrame(payload, site.frame))
    throw new RangeError("Invalid imported fixed crossings");
  if (
    !Number.isFinite(document.frame.extentMeters) ||
    document.frame.extentMeters <= 0 ||
    requiredSiteExtent(payload.requiredBounds) > document.frame.extentMeters
  )
    throw new RangeError("City frame does not contain imported fixed crossings");
  document.importedFixedCrossings = structuredClone(payload);
}
