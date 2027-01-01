/**
 * Where a Japanese hill castle goes on natural ground (docs/plan/ce-meshless-japanese-hill-castles.md §4): a height
 * whose ridge holds its wards, with a way up to the gate of its lowest front ward.
 */
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import { castleTierLevelAt, distanceToRing } from "./castleTierPlan";
import { cellAt, readFortLand, WAY_WATER_METERS } from "./fortLand";
import { type HillCastlePlan, planHillCastle } from "./hillCastlePlan";
import {
  cellsWithin,
  findGate,
  type NaturalFortSite,
  type NaturalFortSiteInput,
  rateWard,
  SEARCH_RADIUS_METERS
} from "./naturalFortSite";

/** Summits are looked for on this lattice: none of the ground about one stands higher. */
const SUMMIT_STEP_METERS = 10;
const SUMMIT_REACH_METERS = [14, 28];
/** Ridges whose way up is worked out, the best first. */
const RIDGES_TRIED = 5;
/** A castle has at least this much floor, on this many wards (§3). */
const LEAST_AREA_M2 = 1500;
const LEAST_WARDS = 3;
/** The castle stands this far over the lowest ground within reach: a hill castle, not a castle on a knoll. */
const LEAST_HEIGHT_METERS = 70;
const HEIGHT_REACH_METERS = 400;
/** The steepest the path up is searched under: people and pack horses climb it, not carts. */
const TRAIL_GRADE = 0.34;
/** A gate opens in a ward's own edge. */
const GATE_EDGE_METERS = 4;

export type HillCastleSite = NaturalFortSite & { hill: HillCastlePlan };

export function findHillCastleSite(
  input: NaturalFortSiteInput,
  castle: { seed: string; areaM2: number; stone: boolean }
): HillCastleSite | undefined {
  const land = readFortLand(input.heightAt, input.wetAt, input.extentMeters, input.waterPolygons),
    keepShore = Math.max(input.precinctMeters + 8, WAY_WATER_METERS),
    edge = land.half - 70,
    allowed = (p: Point) => Math.max(Math.abs(p[0]), Math.abs(p[1])) < edge && land.shore[cellAt(land, p)] >= keepShore,
    reach = Math.min(SEARCH_RADIUS_METERS, land.half * 0.45),
    found: { hill: HillCastlePlan; worth: number }[] = [];
  for (let x = -reach; x <= reach; x += SUMMIT_STEP_METERS)
    for (let y = -reach; y <= reach; y += SUMMIT_STEP_METERS) {
      const summit: Point = [x, y],
        top = input.heightAt(summit);
      if (Math.hypot(x, y) > reach || !allowed(summit) || !isSummit(input.heightAt, summit, top)) continue;
      if (top - lowestNear(input.heightAt, summit, land.half) < LEAST_HEIGHT_METERS) continue;
      const hill = planHillCastle({ heightAt: input.heightAt, allowed, ...castle }, summit);
      if (!hill || hill.areaM2 < LEAST_AREA_M2 || hill.tiers.length < LEAST_WARDS) continue;
      found.push({
        hill,
        worth:
          Math.min(1, hill.areaM2 / castle.areaM2) +
          0.08 * hill.tiers.length +
          0.04 * hill.ditches.length +
          flanksHeld(input.heightAt, hill)
      });
    }
  found.sort((a, b) => b.worth - a.worth);
  const tried: Point[] = [];
  for (const { hill } of found) {
    if (tried.length >= RIDGES_TRIED) break;
    const centre = polygonCentroid(hill.ring);
    if (tried.some(p => Math.hypot(p[0] - centre[0], p[1] - centre[1]) < 25)) continue;
    tried.push(centre);
    // The lowest front ward's gate, else the next one's up the ridge.
    for (const n of hill.gateTiers) {
      const ward = hill.tiers[n],
        door = findGate(land, input, hill.ring, TRAIL_GRADE, {
          opens: gate => distanceToRing(gate, ward.outline) < GATE_EDGE_METERS,
          levelAt: () => ward.levelMeters
        });
      if (!door) continue;
      const rated = rateWard(land, cellsWithin(land, hill.ring), p => pointInPolygon(p, hill.ring), false);
      return { ...door, wayGrade: TRAIL_GRADE, score: rated.score, measures: rated.measures, hill };
    }
  }
  return undefined;
}

/** How steeply the ground falls about the castle: the share of its line with ground 15 m lower 40 m out. */
function flanksHeld(heightAt: (p: Point) => number, { ring, tiers }: HillCastlePlan): number {
  const centre = polygonCentroid(ring),
    level = tiers.reduce((n, t) => n + t.levelMeters, 0) / tiers.length,
    falls = ring.filter(p => {
      const d = Math.hypot(p[0] - centre[0], p[1] - centre[1]) || 1;
      return heightAt([p[0] + ((p[0] - centre[0]) / d) * 40, p[1] + ((p[1] - centre[1]) / d) * 40]) < level - 15;
    });
  return falls.length / ring.length;
}

function isSummit(heightAt: (p: Point) => number, [x, y]: Point, top: number): boolean {
  for (const reach of SUMMIT_REACH_METERS)
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6;
      if (heightAt([x + Math.cos(a) * reach, y + Math.sin(a) * reach]) > top + 0.3) return false;
    }
  return true;
}

function lowestNear(heightAt: (p: Point) => number, [x, y]: Point, half: number): number {
  let lowest = Infinity;
  for (let dx = -HEIGHT_REACH_METERS; dx <= HEIGHT_REACH_METERS; dx += 40)
    for (let dy = -HEIGHT_REACH_METERS; dy <= HEIGHT_REACH_METERS; dy += 40)
      if (Math.max(Math.abs(x + dx), Math.abs(y + dy)) <= half) lowest = Math.min(lowest, heightAt([x + dx, y + dy]));
  return lowest;
}

/** The floor at a point of the castle (its nearest ward's). */
export const hillFloorAt = (hill: HillCastlePlan, p: Point) => castleTierLevelAt(hill.tiers, p);
