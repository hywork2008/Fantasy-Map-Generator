import { HISTORICAL_PERIODS } from "../../../../types/historicalPeriod";
import { getUrbanDwellings } from "../../../../utils/urbanDwellings";
import type { Point } from "../../../types/primitives";
import type { VectorCityDocument } from "../../../types/vector/document";
import type { VectorBlock } from "../../../types/vector/generation";
import type { VectorOpenLandmarks } from "../../../types/vector/landmark";
import {
  type AerialOpenSite,
  placeGallowsOnApproach,
  placeWindmillsAroundTown,
  windmillCountFor
} from "../../aerialLandmarks";
import { requestedFacilityCounts } from "../../facilitySettings";
import { polygonCentroid } from "../../geom";
import { makeRng } from "../../prng";
import { evaluateAnchor } from "../geometry/curves";
import { samplePath } from "../geometry/sampling";
import { validateVectorOpenLandmarks } from "../landmark";
import { vectorWorksSite } from "./guilds";
import { onReachableLand, vectorReachableLand } from "./reachability";
import { vectorWindmillSiting } from "./windmillSiting";

/** The mesh editor builds no permanent gallows below this many buildings unless a count is set. */
const GALLOWS_MIN_BUILDINGS = 400;
/** Farthest out from the town edge a mill is tried (P9i-3): downwind of a walled town the biotope rule keeps a post
 * mill some 220 m from the walls and 250 m from the roofs. */
const MAX_MILL_REACH_METERS = 450;

/**
 * The windmills and the gallows of a town by the mesh editor's rules (P6f): high and middle medieval post mills, and
 * tower mills from the late period, just beyond the town edge (the walls' glacis when walled), as many as the FMG
 * economy's wind-mill capacity or, without one, about one per 1,400 buildings, fewer on a river; all facing into the
 * FMG prevailing wind, or one seeded facing. The gallows mound stands beside an approach road 130-520 m out from a
 * town of 400 buildings or more. They stand on open ground; the urban land is not grown. The site is flat until P8, so elevation scores nothing.
 * Neither stands on ground cut off from the town centre by a gateless wall or an unbridged river (U5).
 */
export function raiseVectorOpenLandmarks(
  doc: VectorCityDocument,
  blocks: VectorBlock[],
  /** Re-siting the mills once the tanneries stand (P9i-3): their outlines, and the gallows already placed. */
  resite?: { stench: Point[][] }
): { document: VectorCityDocument; wanted: number; placed: number } {
  const site = doc.site!,
    descriptor = site.descriptor,
    buildings = getUrbanDwellings(doc.context.targetPopulation ?? 0),
    rivers = Object.values(doc.paths).some(p => p.role === "river" && p.id !== "town-moat"),
    count = windmillCountFor(buildings, doc.context.historicalPeriod, rivers, descriptor?.economy?.mills?.wind),
    // A gallows count set in the city settings (0 or 1) overrides the size rule, as in the mesh editor (P9i-2).
    gallowsSet = requestedFacilityCounts(doc.context.requestedSettings).gallows,
    gallowsWanted = resite ? 0 : (gallowsSet ?? (buildings >= GALLOWS_MIN_BUILDINGS ? 1 : 0)),
    keptGallows = resite ? (doc.environment?.landmarks?.gallows ?? []) : [];
  if (resite && doc.environment?.landmarks)
    doc = { ...doc, environment: { ...doc.environment, landmarks: { windmills: [], gallows: keptGallows } } };
  if (!count && !gallowsWanted) return { document: doc, wanted: 0, placed: 0 };
  const { view, town, roads } = vectorWorksSite(doc, blocks),
    // Upwind of nothing that takes the wind, never downwind of a tannery, on high ground (ce-windmill-siting.md).
    siting = vectorWindmillSiting(doc, resite?.stench);
  if (town.length < 3) return { document: doc, wanted: count + gallowsWanted, placed: 0 };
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
  const seed = doc.recipe.seed;
  // As in the mesh editor, the gallows claim their mound before the mills look for ground.
  const gallows = gallowsWanted ? placeGallowsOnApproach(open, makeRng(`${seed}:gallows`)) : [];
  let windmills: VectorOpenLandmarks["windmills"] = [];
  if (count) {
    const rng = makeRng(`${seed}:windmill`);
    // The seeded facing is drawn first, as in the mesh editor (`vectorWindFacing` draws the same one).
    rng.range(0, Math.PI * 2);
    const gates = Object.values(doc.connections.gates).flatMap((g): Point[] => {
      const wall = doc.paths[g.wallPathId];
      return wall && g.kind === "passage" ? [evaluateAnchor(wall, g.anchor)] : [];
    });
    windmills = placeWindmillsAroundTown(
      open,
      {
        count,
        towerMills:
          HISTORICAL_PERIODS.indexOf(doc.context.historicalPeriod ?? "ageOfExploration") >=
          HISTORICAL_PERIODS.indexOf("lateMedieval"),
        gates,
        facing: siting.facing,
        // A mill downwind of the town stands far enough out that the walls and roofs leave it its wind.
        reach: [open.walled ? 22 : 25, MAX_MILL_REACH_METERS],
        accepts: siting.accepts
      },
      rng
    );
  }
  const wanted = count + gallowsWanted,
    placed = windmills.length + gallows.length;
  if (resite)
    return {
      document: {
        ...doc,
        environment: { features: {}, hidden: [], ...doc.environment, landmarks: { windmills, gallows: keptGallows } }
      },
      wanted,
      placed
    };
  if (!placed) return { document: doc, wanted, placed };
  // Open ground: the site's urban land is not grown to take them, so no housing is laid round them.
  const next: VectorCityDocument = {
    ...doc,
    environment: { features: {}, hidden: [], ...doc.environment, landmarks: { windmills, gallows } }
  };
  return validateVectorOpenLandmarks(next).length
    ? { document: doc, wanted, placed: 0 }
    : { document: next, wanted, placed };
}
