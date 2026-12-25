/** The movement plan of a caravan and its progress along it. */

import { getSimulationMonth, getWorldContext } from "@/extensions/economy/economyContext";
import type { WorldContext } from "@/extensions/hostCore";
import { mapSetting } from "@/extensions/hostCore";
import { landTravelLegSpeeds } from "@/services/routeGrade";
import { normalizeHeightExponent } from "@/utils/height";
import type { CaravanMovementSettings } from "../caravanMovement";
import { CaravanMovement, DEFAULT_DRAFT_ANIMAL_ID, getDraftAnimalType } from "../caravanMovement";
import type { Caravan, TradeRouteSegment } from "../marketTypes";
import { getSurfaceSpeedMultiplier, getWaterSegmentSpeedKmPerDay } from "../tradeRouteDuration";
import { ARRIVAL_DISTANCE_EPSILON_KM } from "./epsilons";

export type CaravanTravelLeg = { endKm: number; speedKmPerDay: number };

/**
 * Bake planar legs + speeds at spawn so tick-time advance does not re-sample grade
 * (or re-read sea current). `currentDistance` remains cumulative planar km (plan A).
 * `worldContext`, if given, resolves each sea leg's real per-cell ocean current at its starting
 * cell; omit it (as existing callers/tests do) to keep the coarse seasonal-only fallback.
 */
export function bakeCaravanTravelLegs(
  segments: readonly TradeRouteSegment[],
  distanceScale: number,
  draftAnimalId: string,
  movement: CaravanMovementSettings,
  month: number,
  heights: ArrayLike<number> | null,
  heightExponent: number,
  worldContext?: WorldContext | null
): CaravanTravelLeg[] {
  const animal = getDraftAnimalType(draftAnimalId);
  const legs: CaravanTravelLeg[] = [];
  let cursorKm = 0;

  for (const seg of segments) {
    if (seg.points.length < 2) continue;

    if (seg.type === "water" || seg.type === "sea" || seg.type === "river") {
      let runKm = 0;
      for (let i = 0; i < seg.points.length - 1; i++) {
        const [x1, y1] = seg.points[i];
        const [x2, y2] = seg.points[i + 1];
        runKm += Math.hypot(x2 - x1, y2 - y1) * distanceScale;
      }
      if (runKm <= 0) continue;
      // Same speed calculateRouteDurationDays quotes, so a caravan arrives when it was promised.
      const speed = getWaterSegmentSpeedKmPerDay(seg, month, movement, worldContext);
      cursorKm += runKm;
      legs.push({ endKm: cursorKm, speedKmPerDay: Math.max(speed, 1e-6) });
      continue;
    }

    // Land: per-hop grade-adjusted speeds when cells + heights are available.
    // The paved-surface multiplier is applied to the baked speeds too, so a caravan actually
    // travels at the pace calculateRouteDurationDays quoted it (economy-coupling-audit.md L8-2).
    const surface = getSurfaceSpeedMultiplier(seg.pavedShare);
    if (heights && movement.gradeEffectStrength > 0) {
      const { legs: landLegs } = landTravelLegSpeeds(seg.points, {
        distanceScale,
        heightExponent,
        heights,
        landKmPerDay: movement.landKmPerDay,
        draftSpeedMultiplier: animal.speedMultiplier,
        gradeEffectStrength: movement.gradeEffectStrength,
        sensitivity: animal.gradeSensitivity,
        routePreference: "preferSpeed"
      });
      for (const hop of landLegs) {
        if (hop.runKm <= 0) continue;
        cursorKm += hop.runKm;
        legs.push({ endKm: cursorKm, speedKmPerDay: hop.speedKmPerDay * surface });
      }
    } else {
      let runKm = 0;
      for (let i = 0; i < seg.points.length - 1; i++) {
        const [x1, y1] = seg.points[i];
        const [x2, y2] = seg.points[i + 1];
        runKm += Math.hypot(x2 - x1, y2 - y1) * distanceScale;
      }
      if (runKm <= 0) continue;
      const speed = movement.landKmPerDay * animal.speedMultiplier * surface;
      cursorKm += runKm;
      legs.push({ endKm: cursorKm, speedKmPerDay: Math.max(speed, 1e-6) });
    }
  }

  return legs;
}

function resolveBakeContext(month: number): {
  movement: CaravanMovementSettings;
  heights: ArrayLike<number> | null;
  heightExponent: number;
  month: number;
} {
  return {
    movement: CaravanMovement.getOptions(),
    heights: getWorldContext().pack?.cells?.h ?? null,
    heightExponent: normalizeHeightExponent(mapSetting("heightExponent")),
    month
  };
}

/** Bakes a new caravan's legs with today's month, movement settings and terrain. */
export function bakeDepartureLegs(
  routeSegments: readonly TradeRouteSegment[],
  world: WorldContext
): CaravanTravelLeg[] {
  const bake = resolveBakeContext(getSimulationMonth());
  return bakeCaravanTravelLegs(
    routeSegments,
    world.distanceScale,
    DEFAULT_DRAFT_ANIMAL_ID,
    bake.movement,
    bake.month,
    bake.heights,
    bake.heightExponent,
    world
  );
}

/**
 * Walks currentDistance forward by deltaDays along baked (or fallback) planar legs.
 * Each leg consumes the day budget at its own speed so grade slows progress without
 * changing totalDistance (planar km).
 */
export function advanceCaravan(
  caravan: Caravan,
  deltaDays: number,
  distanceScale: number,
  month: number,
  movement: CaravanMovementSettings
): void {
  let legs = caravan.travelLegs;
  if (!legs?.length) {
    // Legacy caravans / tests without baked legs: bake once and cache on the instance.
    const world = getWorldContext();
    const heights = world.pack?.cells?.h ?? null;
    legs = bakeCaravanTravelLegs(
      caravan.routeSegments,
      distanceScale,
      caravan.draftAnimalId,
      movement,
      month,
      heights,
      normalizeHeightExponent(mapSetting("heightExponent")),
      world
    );
    caravan.travelLegs = legs;
  }
  if (!legs.length) return;

  let remainingDays = deltaDays;
  let legIndex = legs.findIndex(leg => caravan.currentDistance < leg.endKm);
  if (legIndex === -1) legIndex = legs.length - 1;

  while (remainingDays > 0 && legIndex < legs.length) {
    const leg = legs[legIndex];
    const speed = leg.speedKmPerDay;
    if (speed <= 0) break;

    const remainingInLeg = Math.max(0, leg.endKm - caravan.currentDistance);
    const daysToFinish = remainingInLeg / speed;

    if (daysToFinish <= remainingDays) {
      caravan.currentDistance = leg.endKm;
      remainingDays -= daysToFinish;
      legIndex++;
    } else {
      caravan.currentDistance += speed * remainingDays;
      remainingDays = 0;
    }
  }
}

/**
 * Travel legs are the authoritative movement plan after departure. Their measured terminal
 * distance can differ slightly from route geometry used for `totalDistance`, especially on
 * grade-split land legs. Never strand a caravan at 100%/ETA 0 on that rounding difference.
 */
export function hasCaravanArrived(caravan: Caravan): boolean {
  const terminalDistance = caravan.travelLegs?.[caravan.travelLegs.length - 1]?.endKm;
  if (terminalDistance !== undefined && terminalDistance > 0) {
    return caravan.currentDistance + ARRIVAL_DISTANCE_EPSILON_KM >= terminalDistance;
  }
  return caravan.currentDistance + ARRIVAL_DISTANCE_EPSILON_KM >= caravan.totalDistance;
}
