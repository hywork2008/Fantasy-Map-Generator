import { WATER_POINT_NAMES, WELL_RADIUS_METERS } from "@/city-editor/generators/domesticWater";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorWaterPoint } from "@/city-editor/types/vector/urban";

/**
 * The town's water points as they are shown. Japanese towns of the 1500s drew their water from wells, with no stone
 * cistern or basin on record (docs/city-editor/domestic-water.md): the ones in a town saved before the generator knew
 * that are shown as wells. The saved document is not changed.
 */
export function shownWaterPoints(doc: Pick<VectorCityDocument, "urban">): VectorWaterPoint[] {
  const points = doc.urban?.wells ?? [];
  if (plotRegionOf(doc.urban?.settings.plotFabric) !== "japan") return points;
  return points.map(w =>
    w.kind === "cistern" || w.kind === "publicBasin"
      ? { ...w, kind: "well", name: WATER_POINT_NAMES.well, radius: WELL_RADIUS_METERS }
      : w
  );
}
