import type { BVFacilityRequest } from "@/city-editor/generators/allocateBVFacilities";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { facilityLines } from "./facilityLines";
import { type FacilityDemand, type FacilityFit, type LotGround, WASTE_GOOD_ENOUGH_M2 } from "./facilityLotSteps/fit";
import { createKeptFits } from "./facilityLotSteps/keptFits";
import { createFacilityLots, type FacilityLot } from "./facilityLotSteps/lots";
import type { FacilityLotResult } from "./facilityLotSteps/result";
import { seedFrame } from "./facilityLotSteps/seedFrame";
import { createSeedOrder } from "./facilityLotSteps/seeds";
import { createSiteTests } from "./facilityLotSteps/siteTests";
import { boxOf } from "./perimeterPlan/boxes";
import type { VectorPerimeterPlan } from "./perimeterPlan/types";
import { connectTanneryRow } from "./tanneryRowSteps/doors";
import { isWetTannery } from "./tanneryRowSteps/wetTannery";

/** Seeds that take the building compared for the least waste. */
const SEEDS_COMPARED = 3;

/**
 * Population facilities on the CE street-block layout (gate-ribbon plan, facility mode): a facility takes a run of
 * neighbouring lots of one street block, its front on the street those lots face, and its parcel runs out to the lot
 * lines of every lot its site touches. The houses then fill every other lot, so a facility closes up to its neighbours
 * lot line to lot line, as a house does, with no remnant of a cut lot between them. Lots are tried in their CE occupancy draw order,
 * so facilities spread through the town the way vacant lots do; commerce takes the lots nearest the centre first and a
 * riverside works the lots nearest the water.
 */
export function placeFacilitiesOnLots(
  doc: VectorCityDocument,
  plan: VectorPerimeterPlan,
  requests: readonly BVFacilityRequest[],
  inside: (p: Point) => boolean,
  /** Yards of the tanners' row, reserved before the street plan (`reserveTanneryRow`). */
  rowIds: readonly string[] = [],
  /** Street blocks kept free of facilities: a park ward becomes the park's lawn after the houses. */
  barredCell: (cellId: string) => boolean = () => false,
  /** Experimental compact-v2 packing limits (docs/plan/ce-meshless-compact-block-improvements.md Task E-2). */
  options?: {
    compactV2?: boolean;
    /** Land beyond the core that takes the shops and workshops the core has no room for (an unwalled town's edge). */
    spill?: (p: Point) => boolean;
  }
): FacilityLotResult {
  const result: FacilityLotResult = { placed: [], unplaced: [], cells: new Set() };
  if (!requests.length || !doc.site) return result;
  const compactV2 = !!options?.compactV2,
    lines = facilityLines(doc, plan),
    lots = createFacilityLots(doc, plan, lines, inside, barredCell, compactV2),
    ground: LotGround = { doc, plan, lines, lots, tests: createSiteTests(doc, plan, lines), compactV2 },
    seedOrder = createSeedOrder(lots, doc.site.center, options?.spill);
  // The tanners' row was reserved on the bank before the street plan; each yard now opens onto the street, lane or
  // road before its door, or gives its bank back.
  const row = connectTanneryRow(doc, rowIds, lines);
  result.placed.push(...row.placed);
  result.unplaced.push(...row.unplaced);
  /** Seed lots that took no site, by asset model. Taking a lot can only shrink the room around a seed, so a failed
   * seed never succeeds later for the same model. */
  const failed = new Map<string, Set<number>>();
  // Shops and workshops the core has no room for stand on the edge of an unwalled town after all the others.
  const fits = createKeptFits(ground);
  const queue = requests.map(request => ({ request, spilt: false }));
  for (const { request, spilt } of queue) {
    // A wet tannery stands only in the tanners' row, reserved on the bank before the street plan. One the row did
    // not take (an edit keeps the row as it was, and lays no new one) is reported, not dropped.
    if (isWetTannery(request)) {
      if (!rowIds.includes(`urban:${request.id}`)) result.unplaced.push({ id: request.id, reason: "river" });
      continue;
    }
    const { asset } = request,
      entrance = asset.entrances.find(e => e.required) ?? asset.entrances[0];
    if (!entrance) {
      result.unplaced.push({ id: request.id, reason: "space" });
      continue;
    }
    const failedHere = failed.get(asset.id) ?? new Set<number>();
    failed.set(asset.id, failedHere);
    const seeds = seedOrder.seedsFor(request, spilt, failedHere),
      { chosen, tried } = leastWasteful(ground, fits, { request, entrance, spilt }, seeds, failedHere);
    if (chosen) {
      const { fit, cellId } = chosen;
      doc.placements[fit.placement.id] = fit.placement;
      lots.take(fit.under, cellId);
      const siteBox = boxOf(fit.site.outer);
      ground.tests.occupied.insert({ ...siteBox, polygon: fit.site });
      fits.taken(siteBox, cellId);
      seedOrder.record(request, fit.placement, fit.site, cellId);
      result.cells.add(cellId);
      result.placed.push(fit.placement.id);
      continue;
    }
    const wantsWater = request.riverbankMaxDistanceMeters !== undefined,
      outskirts = request.zone === "outskirts";
    if (options?.spill && !spilt && !outskirts && !wantsWater) queue.push({ request, spilt: true });
    else
      result.unplaced.push({
        id: request.id,
        reason: wantsWater && !tried ? "river" : outskirts ? "district" : "space"
      });
  }
  return result;
}

/** A few seeds that take the building are compared, and the one wasting least land wins (U3). A seed that takes none
 * joins `failed`. */
function leastWasteful(
  ground: LotGround,
  fits: ReturnType<typeof createKeptFits>,
  demand: FacilityDemand,
  seeds: Iterable<FacilityLot>,
  failed: Set<number>
): { chosen?: { fit: FacilityFit; cellId: string }; tried: number } {
  let chosen: { fit: FacilityFit; cellId: string } | undefined,
    taken = 0,
    tried = 0;
  for (const seed of seeds) {
    tried++;
    const front = ground.lots.frontOf(seed),
      frame = front && seedFrame(demand.request.asset, demand.entrance, seed, front);
    if (!frame) continue;
    const fit = fits.fitOf(demand, frame, chosen?.fit.area ?? Infinity);
    if (!fit) {
      failed.add(seed.i);
      continue;
    }
    if (!chosen || fit.area < chosen.fit.area) chosen = { fit, cellId: seed.cellId };
    if (fit.area < WASTE_GOOD_ENOUGH_M2 || ++taken >= SEEDS_COMPARED) break;
  }
  return { chosen, tried };
}
