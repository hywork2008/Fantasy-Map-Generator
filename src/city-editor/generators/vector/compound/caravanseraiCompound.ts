import { stallMarks } from "@/city-editor/generators/gateInnPlacement";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { GateInn } from "@/city-editor/types/vector/inn";
import type { VectorUrbanCompoundEntry } from "@/city-editor/types/vector/urban";
import type { VectorCompoundContext, VectorCompoundPlan } from "./pipeline";
import { campGround, placeInCamp, rectangle, siteBesideRoad, takeIntoSite } from "./siting";
import { compoundAsset, compoundSupportDistrict, placeSupportHuts } from "./supportHuts";

/**
 * A han's sizes and the people each houses (docs/plan/ce-meshless-burg-group-generation.md §5.2.3 (b) 2): a small one,
 * a standard one, and a Sultan Han's 75 × 65 m.
 */
export const HAN_SIZES: readonly { width: number; depth: number; capacity: number }[] = [
  { width: 35, depth: 35, capacity: 80 },
  { width: 55, depth: 50, capacity: 200 },
  { width: 75, depth: 65, capacity: 380 }
];
/** The depth of a han's rooms, arcades and stores round its court (`gateInnPlacement`'s caravanserai ring). */
const HAN_RANGE_METERS = 7.5;
/** A caravan corral beside the han: its tents and tethered beasts (plan §5.2.3 (b) 3). */
export const CORRAL_CAPACITY = 40;
const CORRAL = compoundAsset("compound-facility.corral", "Caravan corral", 30, 20, 1.6, 2, 4);
/** Court ground a beast of burden stands on, for the han's stalls. */
const STALL_M2 = 40;

/** A han of `size`, fronting its road (plan §5.2.3 (b)): its rooms round its court, its one gate on the road. */
function han(
  doc: VectorCityDocument,
  id: string,
  name: string,
  size: (typeof HAN_SIZES)[number],
  near: Point
): GateInn | undefined {
  const site =
    siteBesideRoad(doc, size.width, size.depth, { near }) ??
    siteBesideRoad(doc, size.width, size.depth, { near, beyond: true });
  if (!site) return undefined;
  takeIntoSite(doc, site.footprint);
  const court = rectangle(
      site.center,
      site.along,
      site.away,
      size.width / 2 - HAN_RANGE_METERS,
      size.depth / 2 - HAN_RANGE_METERS
    ),
    mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    stableSpaces = Math.max(
      4,
      Math.round(((size.width - 2 * HAN_RANGE_METERS) * (size.depth - 2 * HAN_RANGE_METERS)) / STALL_M2)
    );
  return {
    id,
    kind: "caravanserai",
    name,
    stableSpaces,
    count: 1,
    year: doc.site?.descriptor?.economy?.year ?? 0,
    footprint: site.footprint,
    court,
    entrance: [mid(site.footprint[0], site.footprint[1]), mid(court[0], court[1])],
    stalls: stallMarks(court, stableSpaces)
  };
}

/** The han that houses `people`, or the largest; smaller ones where a larger finds no ground. */
function hanFor(doc: VectorCityDocument, id: string, name: string, people: number, near: Point) {
  const wanted = HAN_SIZES.findIndex(s => s.capacity >= people),
    sizes = HAN_SIZES.slice(0, (wanted < 0 ? HAN_SIZES.length - 1 : wanted) + 1).reverse();
  for (const size of sizes) {
    const built = han(doc, id, name, size, near);
    if (built) return { inn: built, capacity: size.capacity };
  }
  return undefined;
}

/**
 * A caravanserai (plan §5.2.3): a han on the road whatever the town's economy or traffic, a second han and caravan
 * corrals for a large one, and a few keepers' and tea-house huts. No street blocks, houses, plaza, church or market
 * cross. People the hans and corrals could not take stay unplaced (`compound-capacity`).
 */
export function planVectorCaravanserai(doc: VectorCityDocument, context: VectorCompoundContext): VectorCompoundPlan {
  const entries: VectorUrbanCompoundEntry[] = [],
    reasons: string[] = [],
    inns: GateInn[] = [...(doc.environment?.inns ?? [])],
    centre = doc.site!.center;
  let left = context.coreTargetPopulation;
  doc.environment ??= { features: {}, hidden: [] };
  // Step 2: the main han, the size its people call for.
  const main = hanFor(doc, "compound-han-0", "Caravanserai", left, centre);
  if (!main) {
    reasons.push("caravanserai-unplaced");
    return { placementIds: [], pathIds: [], entries, districts: [compoundSupportDistrict(doc)], reasons };
  }
  inns.push(main.inn);
  doc.environment.inns = inns;
  const mainHoused = Math.min(left, main.capacity);
  entries.push({ id: main.inn.id, role: "caravanseraiMain", capacity: main.capacity, housed: mainHoused });
  left -= mainHoused;
  const gate = main.inn.entrance[0];
  // Step 3: a second han for a large caravanserai, then corrals by the first.
  if (left > CORRAL_CAPACITY) {
    const second = hanFor(doc, "compound-han-1", "Second han", left, gate);
    if (second) {
      inns.push(second.inn);
      doc.environment.inns = inns;
      const housed = Math.min(left, second.capacity);
      entries.push({ id: second.inn.id, role: "caravanseraiAnnex", capacity: second.capacity, housed });
      left -= housed;
    }
  }
  const ground = campGround(doc, gate),
    placementIds: string[] = [];
  for (let n = 0; left > 0; n++) {
    const corral = placeInCamp(doc, context.settings, ground, [{ id: `compound:corral:${n}`, asset: CORRAL }]);
    if (!corral) break;
    const housed = Math.min(left, CORRAL_CAPACITY);
    entries.push({ id: corral.id, role: "caravanseraiAnnex", capacity: CORRAL_CAPACITY, housed });
    placementIds.push(corral.id);
    left -= housed;
  }
  if (left > 0) reasons.push("compound-camp-room");
  // Step 1: the keepers' and tea-house huts by the han's gate.
  const huts = placeSupportHuts(doc, context.settings, context.supportDwellings, gate, ground.land);
  return {
    placementIds: [...placementIds, ...huts],
    pathIds: ground.streets,
    entries,
    districts: [compoundSupportDistrict(doc)],
    reasons
  };
}
