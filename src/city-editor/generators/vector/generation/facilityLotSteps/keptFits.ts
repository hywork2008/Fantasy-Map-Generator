import { facilityUseOf } from "@/city-editor/generators/facilityUses";
import { type Box, boxesMeet } from "@/city-editor/generators/vector/generation/perimeterPlan/boxes";
import { bestFit, type FacilityDemand, type FacilityFit, facilityId, type LotGround } from "./fit";
import { type SeedFrame, slidesBox } from "./seedFrame";

interface KeptFit {
  asset: FacilityDemand["request"]["asset"];
  fit: FacilityFit;
  /** No slide wastes less than this, but for `fit` itself. */
  limit: number;
  cellId: string;
  /** All the land its slides can reach. */
  reach: Box;
}

/**
 * The fits of seeds that took a facility but lost to a better seed. The next facility of the same model tries the same
 * seeds first, and finds the same fits unless land near them, or a lot of their street block, was taken meanwhile.
 */
export function createKeptFits(ground: LotGround) {
  const kept = new Map<string, KeptFit>();
  return {
    /** `bestFit`, from the kept ones where they still hold. */
    fitOf(demand: FacilityDemand, frame: SeedFrame, limit: number): FacilityFit | undefined {
      const { request, entrance, spilt } = demand,
        key = `${frame.seed.i}|${spilt}|${facilityUseOf(request)}|${request.riverbankMaxDistanceMeters}|${entrance.id}|${request.asset.id}`,
        known = kept.get(key);
      if (known?.asset === request.asset && (known.fit.area < known.limit || limit <= known.limit)) {
        const { fit } = known;
        return { ...fit, placement: { ...fit.placement, id: facilityId(ground.doc, request) } };
      }
      const fit = bestFit(ground, demand, frame, limit);
      if (fit)
        kept.set(key, { asset: request.asset, fit, limit, cellId: frame.seed.cellId, reach: reachOf(ground, frame) });
      return fit;
    },
    /** Drops the fits that a facility taking `site` in a street block may change. */
    taken(site: Box, cellId: string): void {
      for (const [key, { cellId: own, reach }] of kept) if (own === cellId || boxesMeet(reach, site)) kept.delete(key);
    }
  };
}

/** The land the slides of a frame can reach, with the lots they may take leftovers of. */
function reachOf({ lots }: LotGround, frame: SeedFrame): Box {
  const slides = slidesBox(frame),
    own = lots.within(slides).filter(l => l.cellId === frame.seed.cellId);
  return {
    minX: Math.min(slides.minX, ...own.map(l => l.box.minX)),
    minY: Math.min(slides.minY, ...own.map(l => l.box.minY)),
    maxX: Math.max(slides.maxX, ...own.map(l => l.box.maxX)),
    maxY: Math.max(slides.maxY, ...own.map(l => l.box.maxY))
  };
}
