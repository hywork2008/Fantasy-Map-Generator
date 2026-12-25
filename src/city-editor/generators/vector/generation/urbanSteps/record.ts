import { vectorAbsorbedBlocks, vectorGrowthRecord } from "@/city-editor/generators/vector/generation/growthPlan";
import { isRearWorks } from "@/city-editor/generators/vector/generation/rearWorksAssets";
import type { allocateVectorResidents } from "@/city-editor/generators/vector/generation/urbanCapacity";
import { vectorPlacementDwellings } from "@/city-editor/generators/vector/generation/urbanCapacity";
import type { UrbanSearchStats } from "@/city-editor/generators/vector/generation/urbanPacking";
import { vectorUrbanAlgorithm, vectorUrbanFingerprint } from "@/city-editor/generators/vector/generation/urbanState";
import { streetBlockOf } from "@/city-editor/generators/vector/generation/wards";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorBlock } from "@/city-editor/types/vector/generation";
import type { VectorGrowthRecord, VectorUrban, VectorUrbanReport } from "@/city-editor/types/vector/urban";
import { MAX_PACKED_PLACEMENTS, type UrbanPacker } from "./facilities";
import type { HousingResult, TownGrowth } from "./housing";
import type { VectorUrbanProfile } from "./run";
import type { UrbanTown } from "./town";

type Allocation = ReturnType<typeof allocateVectorResidents>;

/** Adds to the town's reasons why it fell short of its programme. `packers` are those of a town of straight lanes. */
export function noteShortfalls(
  { doc, source, reasons, ownedPlacements, unplacedFacilities }: UrbanTown,
  allocation: Allocation,
  housingStop: HousingResult["stop"],
  packers: readonly UrbanPacker[]
): void {
  const missed = (...of: VectorUrbanReport["unplacedFacilities"][number]["reason"][]) =>
    unplacedFacilities.some(item => of.includes(item.reason));
  if (allocation.unplacedDwellings)
    reasons.push(
      housingStop === "budget" || housingStop === "placement-cap"
        ? "housing-search-budget"
        : "housing-capacity-shortfall"
    );
  if (missed("space", "river", "district")) reasons.push("facility-space-shortfall");
  if (missed("budget", "unsearched")) reasons.push("facility-search-starved");
  if (source.manual.some(id => !doc.placements[id].building && doc.placements[id].display?.dwellings === undefined))
    reasons.push("manual-capacity-unverified");
  if (packers.some(p => p.budgetExceeded()) || (packers.length && ownedPlacements.length >= MAX_PACKED_PLACEMENTS))
    reasons.push("placement-budget");
}

/** Fills in the caller's profile with the counts of the finished searches. */
export function fillProfile(
  profile: VectorUrbanProfile,
  { unplacedFacilities }: UrbanTown,
  facilityAttempts: number,
  housing: HousingResult,
  stats: UrbanSearchStats
): void {
  profile.facilityAttempts = facilityAttempts;
  profile.housingAttempts = housing.attempts;
  profile.regionMs = stats.regionMs;
  profile.curveMs = stats.curveMs;
  profile.starvedFacilities = unplacedFacilities.filter(item => item.reason === "unsearched").length;
  profile.cappedFacilities = unplacedFacilities.filter(item => item.reason === "budget").length;
  profile.housingStop = housing.stop;
}

function growthRecord(
  doc: VectorCityDocument,
  { plan, budget }: TownGrowth,
  districts: VectorUrban["districts"]
): VectorGrowthRecord {
  const absorbed = vectorAbsorbedBlocks(
      doc,
      districts.filter(d => d.id === streetBlockOf(d.id))
    ),
    record = vectorGrowthRecord(plan, budget, absorbed.ids);
  return absorbed.reason ? { ...record, reasons: [...record.reasons, absorbed.reason] } : record;
}

function urbanReport(
  { doc, settings, programme, ground, ownedPlacements, unplacedFacilities, reasons }: UrbanTown,
  allocation: Allocation,
  all: readonly string[],
  facilities: readonly string[]
): VectorUrbanReport {
  const { inside } = ground,
    { required, requests } = programme,
    cells = Object.values(doc.fabric?.cells ?? {}),
    // A shop-house's rear works is its facility's second building, reported once (docs/plan/ce-town-trade-rear-works.md).
    reported = facilities.filter(id => !isRearWorks(doc.placements[id])),
    dwellings = (ids: readonly string[]) => ids.reduce((n, id) => n + vectorPlacementDwellings(doc.placements[id]), 0),
    fabricDwellings = (inner: boolean) =>
      cells
        .filter(c => !!c.inside === inner)
        .reduce((n, c) => n + c.houses.dwellings.reduce((m, d, i) => m + (c.detached.includes(i) ? 0 : d), 0), 0);
  return {
    targetPopulation: settings.population,
    requiredDwellings: required,
    capacityDwellings: allocation.capacity,
    assignedDwellings: allocation.assignedDwellings,
    unplacedDwellings: allocation.unplacedDwellings,
    assignedPopulation: allocation.assignedPopulation,
    unplacedPopulation: allocation.unplacedPopulation,
    mixedDwellings: dwellings(facilities),
    capacityInside: dwellings(all.filter(id => inside(doc.placements[id].position))) + fabricDwellings(true),
    capacityOutside: dwellings(all.filter(id => !inside(doc.placements[id].position))) + fabricDwellings(false),
    // A facility kept from an edit of a town planned with an earlier request set (another staffing) still counts.
    requiredFacilities: requests.length + reported.filter(id => !requests.some(r => `urban:${r.id}` === id)).length,
    placedFacilities: reported.length,
    provisionalFacilities: reported.filter(id => doc.placements[id].building!.provenance === "provisional").length,
    unplacedFacilities,
    housingBuildings:
      ownedPlacements.length -
      facilities.length +
      cells.reduce((n, c) => n + c.houses.offsets.length - c.detached.length, 0),
    reasons
  };
}

/** What the finished town's record holds besides the town itself. */
export interface FinishedTown {
  /** Blocks shared with the plan cache are copied for the document. */
  blocks: VectorBlock[];
  sharedBlocks: boolean;
  districts: VectorUrban["districts"];
  residualLand: VectorUrban["residualLand"];
  parks: NonNullable<VectorUrban["parks"]>;
  wells: NonNullable<VectorUrban["wells"]>;
  growth?: TownGrowth;
  checkpoints: VectorUrban["checkpoints"];
  allocation: Allocation;
  /** Every placement, the town's own and the others, those inside the town first. */
  all: readonly string[];
  facilities: readonly string[];
}

/** Writes the town's record into its document, at the document's next revision. */
export function recordTown(town: UrbanTown, finished: FinishedTown): void {
  const { doc, source, settings, domain, ownedPaths, ownedPlacements } = town,
    { blocks, districts, parks, wells, growth, allocation } = finished;
  doc.revision++;
  doc.generation = { ...doc.generation!, blocks, inputRevision: doc.revision };
  doc.urban = {
    algorithm: vectorUrbanAlgorithm(settings),
    inputRevision: doc.revision,
    settings: structuredClone(settings),
    baseGeneration: source.baseGeneration,
    baseConnections: source.baseConnections,
    baseContext: source.baseContext,
    domain,
    laneBlocks: finished.sharedBlocks ? structuredClone(blocks) : blocks,
    residualLand: finished.residualLand,
    districts,
    ...(parks.length ? { parks } : {}),
    ...(wells.length ? { wells } : {}),
    ...(growth ? { growth: growthRecord(doc, growth, districts) } : {}),
    ownedPaths,
    ownedPlacements,
    adoptedFingerprint: vectorUrbanFingerprint(doc),
    checkpoints: finished.checkpoints,
    assignments: allocation.assignments,
    report: urbanReport(town, allocation, finished.all, finished.facilities)
  };
}
