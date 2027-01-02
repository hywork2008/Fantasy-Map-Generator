import {
  type AerialOpenSite,
  placeGallowsOnApproach,
  windmillCountFor
} from "@/city-editor/generators/aerialLandmarks";
import { requestedFacilityCounts } from "@/city-editor/generators/facilitySettings";
import { polygonCentroid } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { leperHospitalYard, validateVectorOpenLandmarks } from "@/city-editor/generators/vector/landmark";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorBlock } from "@/city-editor/types/vector/generation";
import type { VectorOpenLandmarks } from "@/city-editor/types/vector/landmark";
import { HISTORICAL_PERIODS } from "@/types/historicalPeriod";
import { getUrbanDwellings } from "@/utils/urbanDwellings";
import { GALLOWS_TO_MILL_METERS, gallowsCommon, gallowsSurroundings, gallowsYard } from "./gallowsWaste";
import { vectorWorksSite } from "./guilds";
import { leperHospitalsWanted, placeLeperHospital } from "./leperHospital";
import { onReachableLand, vectorReachableLand } from "./reachability";
import { isNaturalRiverPath } from "./townMoat";
import { placeWindmillsByWays } from "./windmillPlacement";
import { vectorWindmillSiting } from "./windmillSiting";

/** The mesh editor builds no permanent gallows below this many buildings unless a count is set. */
const GALLOWS_MIN_BUILDINGS = 400;
/** Town land the surroundings of the gallows may take in before houses count as standing round them. */
const MOST_TOWN_LAND_M2 = 1;

export interface VectorOpenLandmarksResult {
  document: VectorCityDocument;
  wanted: number;
  placed: number;
  /**
   * Of those not placed, how many would stand beyond the map's edge: the map ends before their distance from the town
   * (the user's decision 2026-12-05, docs/analytics/ce-meshless-fmg-20261205.md). Not a shortcoming of the town.
   */
  beyondFrame: number;
  /** Why the others were not placed: `windmill:<reason>`, `gallows:<reason>` and `leper-hospital:<reason>`, joined by `/` (a diagnostic's reason
   * is an identifier, which takes no comma). */
  reason?: string;
}

/** The reason most candidates were turned down for, the spacing between mills aside (it follows from those placed). */
function mainReason(tally: Record<string, number>): string | undefined {
  return Object.entries(tally)
    .filter(([reason]) => reason !== "spacing")
    .sort((a, b) => b[1] - a[1])[0]?.[0];
}

/**
 * The windmills and the gallows of a town by the mesh editor's rules (P6f): high and middle medieval post mills, and
 * tower mills from the late period, in a yard by a road out of the town or by a river
 * (docs/plan/ce-windmill-siting.md §6), as many as the FMG economy's wind-mill capacity or, without one, about one per 1,400 buildings, fewer on a river; all facing into the
 * FMG prevailing wind, or one seeded facing. The gallows mound stands beside an approach road 130-520 m out from a
 * town of 400 buildings or more, in
 * untended grass with a rough common round it (docs/plan/ce-gallows-waste.md). They stand on open ground; the urban land is not grown. The site is flat until P8, so elevation scores nothing.
 * Neither stands on ground cut off from the town centre by a gateless wall or an unbridged river (U5).
 */
export function raiseVectorOpenLandmarks(
  doc: VectorCityDocument,
  blocks: VectorBlock[],
  /** Re-siting the mills once the tanneries stand (P9i-3): their outlines, and the gallows already placed. */
  resite?: { stench: Point[][] }
): VectorOpenLandmarksResult {
  const site = doc.site!,
    descriptor = site.descriptor,
    isIsolatedFort = doc.context.settlementGroup === "fort",
    buildings = getUrbanDwellings(doc.context.targetPopulation ?? 0),
    rivers = Object.values(doc.paths).some(isNaturalRiverPath),
    // An isolated fort has no rural village or judicial town around it: skip windmills and permanent gallows unless
    // explicitly requested in settings.
    // No windmill turned in Japan, and the town's gallows is a European one.
    japan = plotRegionOf(doc.context.requestedSettings?.plotFabric) === "japan",
    count =
      isIsolatedFort || japan
        ? 0
        : windmillCountFor(buildings, doc.context.historicalPeriod, rivers, descriptor?.economy?.mills?.wind),
    // A gallows count set in the city settings (0 or 1) overrides the size rule, as in the mesh editor (P9i-2).
    gallowsSet = requestedFacilityCounts(doc.context.requestedSettings).gallows,
    gallowsWanted = resite
      ? 0
      : (gallowsSet ?? (!isIsolatedFort && !japan && buildings >= GALLOWS_MIN_BUILDINGS ? 1 : 0)),
    hospitalsWanted = resite ? 0 : leperHospitalsWanted(doc),
    // What stands already when the mills alone are sited again.
    kept = {
      gallows: doc.environment?.landmarks?.gallows ?? [],
      ...(doc.environment?.landmarks?.leperHospitals
        ? { leperHospitals: doc.environment.landmarks.leperHospitals }
        : {})
    };
  if (resite && doc.environment?.landmarks)
    doc = { ...doc, environment: { ...doc.environment, landmarks: { windmills: [], ...kept } } };
  if (!count && !gallowsWanted && !hospitalsWanted) return { document: doc, wanted: 0, placed: 0, beyondFrame: 0 };
  const { view, town, roads } = vectorWorksSite(doc, blocks),
    // Upwind of nothing that takes the wind, never downwind of a tannery, on high ground (ce-windmill-siting.md).
    siting = vectorWindmillSiting(doc, resite?.stench);
  if (town.length < 3)
    return {
      document: doc,
      wanted: count + gallowsWanted + hospitalsWanted,
      placed: 0,
      beyondFrame: 0,
      reason: "no-town"
    };
  // Only ground a carter reaches from the town centre through the gates and over the bridges (U5).
  const reach = vectorReachableLand(doc, polygonCentroid(town));
  const open: AerialOpenSite = {
    ...view,
    hitsBlocked: polygon => view.hitsBlocked(polygon) || !onReachableLand(reach, polygon),
    walled: Object.values(doc.paths).some(p => p.role === "wall"),
    roads: roads.map(r => samplePath(r).map(s => s.point)),
    elevation: siting.ground,
    buildingsIn: () => [],
    farmsIn: () => []
  };
  const seed = doc.recipe.seed,
    gates = Object.values(doc.connections.gates).flatMap((g): Point[] => {
      const wall = doc.paths[g.wallPathId];
      return wall && g.kind === "passage" ? [evaluateAnchor(wall, g.anchor)] : [];
    });
  // As in the mesh editor, the gallows claim their mound before the mills look for ground.
  let gallowsReason: string | undefined;
  const gallows = gallowsWanted
    ? placeGallowsOnApproach(
        open,
        makeRng(`${seed}:gallows`),
        reason => (gallowsReason = reason),
        gallowsYard,
        (center, foot) =>
          regionsOverlap([{ outer: gallowsSurroundings(center, foot), holes: [] }], site.domain, MOST_TOWN_LAND_M2)
      ).map(g => ({
        ...g,
        yard: gallowsYard(g.center, g.path[0]),
        common: gallowsCommon(g.center, g.path[0], open.roads, makeRng(`${seed}:gallows-common`))
      }))
    : [];
  const standing = resite ? kept.gallows : gallows;
  // Neither the hospital nor a mill stands on the common round them.
  for (const { common } of standing) if (common) open.claim(common);
  // The leper hospital next: it needs the road's side, a mill does not.
  let hospitalReason: string | undefined;
  const hospitals = hospitalsWanted
    ? placeLeperHospital(open, open.walled ? gates : [], seed, reason => (hospitalReason = reason))
    : [];
  for (const hospital of hospitals) open.claim(leperHospitalYard(hospital));
  const millTally: Record<string, number> = {};
  let windmills: VectorOpenLandmarks["windmills"] = [];
  const siteMills = (fits: (center: Point) => boolean) => {
    const rng = makeRng(`${seed}:windmill`);
    // The seeded facing is drawn first, as in the mesh editor (`vectorWindFacing` draws the same one).
    rng.range(0, Math.PI * 2);
    return placeWindmillsByWays(
      doc,
      open,
      {
        count,
        towerMills:
          HISTORICAL_PERIODS.indexOf(doc.context.historicalPeriod ?? "ageOfExploration") >=
          HISTORICAL_PERIODS.indexOf("lateMedieval"),
        gates,
        facing: siting.facing,
        accepts: (center, kind, lowHouses) => fits(center) && siting.accepts(center, kind, lowHouses),
        hillUpwind: siting.hillUpwind
      },
      rng,
      reason => {
        millTally[reason] = (millTally[reason] ?? 0) + 1;
      }
    );
  };
  if (count) {
    const apart = (center: Point) =>
      standing.every(
        g => !g.common || Math.hypot(center[0] - g.center[0], center[1] - g.center[1]) >= GALLOWS_TO_MILL_METERS
      );
    windmills = siteMills(apart);
    // A mill near the gallows rather than a town without one.
    if (!windmills.length && standing.some(g => g.common)) windmills = siteMills(() => true);
  }
  const wanted = count + gallowsWanted + hospitalsWanted,
    placed = windmills.length + gallows.length + hospitals.length,
    millReason = windmills.length < count ? mainReason(millTally) : undefined,
    beyondFrame =
      (millReason === "frame" ? count - windmills.length : 0) +
      (gallowsReason === "frame" ? gallowsWanted - gallows.length : 0) +
      (hospitalReason === "frame" ? hospitalsWanted - hospitals.length : 0),
    reason =
      [
        millReason && millReason !== "frame" ? `windmill:${millReason}` : "",
        gallowsReason && gallowsReason !== "frame" ? `gallows:${gallowsReason}` : "",
        hospitalReason && hospitalReason !== "frame" ? `leper-hospital:${hospitalReason}` : ""
      ]
        .filter(Boolean)
        .join("/") || undefined,
    outcome = { beyondFrame, ...(reason ? { reason } : {}) };
  if (resite)
    return {
      document: {
        ...doc,
        environment: { features: {}, hidden: [], ...doc.environment, landmarks: { windmills, ...kept } }
      },
      wanted,
      placed,
      ...outcome
    };
  if (!placed) return { document: doc, wanted, placed, ...outcome };
  // Open ground: the site's urban land is not grown to take them, so no housing is laid round them.
  const next: VectorCityDocument = {
    ...doc,
    environment: {
      features: {},
      hidden: [],
      ...doc.environment,
      landmarks: { windmills, gallows, ...(hospitals.length ? { leperHospitals: hospitals } : {}) }
    }
  };
  return validateVectorOpenLandmarks(next).length
    ? { document: doc, wanted, placed: 0, beyondFrame: 0, reason: "invalid" }
    : { document: next, wanted, placed, ...outcome };
}
