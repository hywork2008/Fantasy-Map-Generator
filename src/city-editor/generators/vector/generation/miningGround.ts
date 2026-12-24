import {
  MINING_YARD,
  type MiningTownProgramme,
  miningTownProgramme,
  miningWorkCounts
} from "@/city-editor/generators/miningTownProgramme";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/** The ground a mining town's works take (docs/plan/ce-meshless-mining-town.md §3), apart from their siting so that the
 * site's sizing may read it. */

/** Ground kept round a yard, and between its gate and the lane's edge. */
export const YARD_MARGIN_METERS = 1;
export const PLOT_WIDTH = MINING_YARD.width + 2 * YARD_MARGIN_METERS;
export const PLOT_DEPTH = MINING_YARD.depth + 2 * YARD_MARGIN_METERS;
/** Kept between the works and the map's edge. */
export const MAP_MARGIN_METERS = 4;

/** Ground a plot takes on the map with its share of the lanes, the roads and what cannot be built on. Provisional. */
const GROUND_PER_PLOT_M2 = PLOT_WIDTH * PLOT_DEPTH * 3;
/** The works' ground reaches at least this far out of the town. */
const LEAST_GROUND_METERS = 150;

/** The crews of a document's town where it is a mining town. */
export const vectorMiningTown = (
  doc: Pick<VectorCityDocument, "context" | "site">,
  population = doc.context.targetPopulation ?? 0
): MiningTownProgramme | undefined =>
  doc.context.settlementGroup === "mining_town"
    ? miningTownProgramme(population, doc.site?.descriptor?.economy)
    : undefined;

/** The side of the map that shows a mining town of this radius with its works round it. */
export function miningMapMeters(radius: number, programme: MiningTownProgramme): number {
  const plots = Object.values(miningWorkCounts(programme)).reduce((n, k) => n + k, 0);
  return (
    2 *
    (Math.max(radius + LEAST_GROUND_METERS, Math.sqrt(radius ** 2 + (plots * GROUND_PER_PLOT_M2) / Math.PI)) +
      MAP_MARGIN_METERS)
  );
}
