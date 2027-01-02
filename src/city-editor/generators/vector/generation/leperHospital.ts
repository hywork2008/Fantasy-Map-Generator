import type { AerialOpenSite } from "@/city-editor/generators/aerialLandmarks";
import { requestedFacilityCounts } from "@/city-editor/generators/facilitySettings";
import { LEPER_HOSPITAL_METERS, leperHospitalYard } from "@/city-editor/generators/vector/landmark";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { LeperHospital } from "@/city-editor/types/vector/landmark";
import { historicalPeriodIndex } from "@/types/historicalPeriod";
import { growthRandom } from "@/utils/urbanMorphology";
import { vectorCrossTown } from "./civicFurniture";
import { vectorTownProfile } from "./housingCulture";

/**
 * The leper hospital by a road out of a German or northern town (docs/plan/ce-meshless-european-waysides.md §5). Nearly
 * every town had one, but by a list of 119 in the south of Germany only some 40% of them stood within 300 m; the
 * others lie beyond the map, which is not widened for them.
 */
const SHARE_NEAR_TOWN = 0.4;
/** The smallest town given one. A hypothesis. */
const MIN_PEOPLE = 1000;
/** How far from the gate it stands, metres. */
const REACH_METERS = [150, 300] as const;
/** The most the ground may fall across its yard. */
const MAX_FALL_METERS = 2.5;
/** From the road's middle to the yard's wall: half the widest road and its verge. */
const SETBACK_METERS = 7;
const STEP_METERS = 8;

/** How many leper hospitals a town has on its map: the count set in the city settings, else none or one. */
export function leperHospitalsWanted(doc: VectorCityDocument): number {
  const set = requestedFacilityCounts(doc.context.requestedSettings).leperHospital;
  if (set !== undefined) return Math.min(1, set);
  const period = historicalPeriodIndex(doc.context.historicalPeriod ?? "lateMedieval");
  return doc.context.settlementGroup !== "fort" &&
    plotRegionOf(doc.context.requestedSettings?.plotFabric) === "europe" &&
    ["northern-urban", "northern-wooded"].includes(vectorTownProfile(doc)) &&
    period >= historicalPeriodIndex("highMedieval") &&
    period <= historicalPeriodIndex("maritimeEra") &&
    (doc.context.targetPopulation ?? 0) >= MIN_PEOPLE &&
    vectorCrossTown(doc) &&
    growthRandom(`${doc.recipe.seed}:leper-hospital`) < SHARE_NEAR_TOWN
    ? 1
    : 0;
}

/** Its place beside a road, 150-300 m from the gate the road leaves by (from the town's edge where it has no wall), its
 * gate to the road; by a fork if it can. */
export function placeLeperHospital(
  site: AerialOpenSite,
  gates: readonly Point[],
  seed: string,
  /** Why none was placed: `frame` when the roads leave the map before its distance, else the commonest hindrance. */
  why: (reason: string) => void
): LeperHospital[] {
  const from = (p: Point) =>
      gates.length ? Math.min(...gates.map(g => Math.hypot(p[0] - g[0], p[1] - g[1]))) : site.townDistance(p),
    ends = site.roads.flatMap(road => [road[0], road[road.length - 1]]),
    turned: Record<string, number> = {};
  let best: { score: number; center: Point; angle: number } | undefined;
  for (const road of site.roads)
    for (let i = 1; i < road.length; i++) {
      const [a, b] = [road[i - 1], road[i]],
        length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 1e-6) continue;
      const t: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      for (let s = 0; s < length; s += STEP_METERS) {
        const foot: Point = [a[0] + t[0] * s, a[1] + t[1] * s],
          away = from(foot);
        if (away < REACH_METERS[0] || away > REACH_METERS[1] || site.insideTown(foot)) continue;
        for (const side of [1, -1]) {
          const out: Point = [-t[1] * side, t[0] * side],
            off = SETBACK_METERS + LEPER_HOSPITAL_METERS.depth / 2,
            center: Point = [foot[0] + out[0] * off, foot[1] + out[1] * off],
            // The gate looks back along `out` to the road.
            angle = Math.atan2(-out[0], out[1]),
            yard = leperHospitalYard({ center, angle }),
            heights = [...yard, center].map(site.elevation);
          const hindrance = !site.inFrame(yard, 6)
            ? "frame"
            : site.hitsWater(yard, 6)
              ? "water"
              : site.hitsRoutes(yard, 1.5)
                ? "routes"
                : site.hitsBlocked(yard) || yard.some(site.insideTown)
                  ? "blocked"
                  : Math.max(...heights) - Math.min(...heights) > MAX_FALL_METERS
                    ? "slope"
                    : undefined;
          if (hindrance) {
            turned[hindrance] = (turned[hindrance] ?? 0) + 1;
            continue;
          }
          const fork = ends.some(e => Math.hypot(e[0] - foot[0], e[1] - foot[1]) < 60) ? 0.3 : 0,
            score = growthRandom(`${seed}:leper-hospital:${center.map(Math.round).join()}`) + fork;
          if (!best || score > best.score) best = { score, center, angle };
        }
      }
    }
  if (!best) {
    why(Object.entries(turned).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "frame");
    return [];
  }
  return [{ id: "leper-hospital:0", name: "Leper hospital", center: best.center, angle: best.angle }];
}
