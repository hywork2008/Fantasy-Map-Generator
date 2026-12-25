import { DEFAULT_ROUTE_GRADE_THRESHOLDS } from "@/services/routeGrade";
import { pow } from "@/simulation/deterministicMath";

/**
 * Land-route pathfinding elevation aversion (docs/plan/land-route-elevation-cost.md §2.2,
 * revised per §"wagon-plausibility review" to grade the climb term in real terrain, not the
 * raw pack height index — see `landRouteSlopeModifier`).
 *
 * Goals (default aversion = 1):
 * - Mild hills / short mid-ridge (~h 50, ~500 m) may stay if far shorter than a valley loop.
 * - High peaks (h ≥ ~52, ≳600 m; e.g. 1227 m cells) lose to longer lowland corridors.
 * - Sole mountain passes still connect (cost is large but finite).
 *
 * Peak term is uncapped so a single 1000 m+ cell can outweigh a long planar detour.
 */
export type LandRouteMode = "roads" | "trails";

/** Soft height bias starts above this pack height index (~116 m at exp 1.8). */
const LAND_ROUTE_ELEVATION_H0 = 32;

const LAND_ROUTE_HEIGHT_SOFT = 1.2;

/** Climb (grade) scale — same shape as before, re-based onto a physical unit (see below). */
const LAND_ROUTE_SLOPE_S = 1.4;

const LAND_ROUTE_SLOPE_Q = 1.3;

/**
 * Hard peak barrier starts strictly above this height. At heightExponent 1.8:
 * h=55 ≈665 m is still allowed as a short local ridge (Nesia 5100–5101–5102–5272);
 * h=70 ≈1227 m (cell 5271) is heavily penalized so it is not used as a shortcut.
 */
const LAND_ROUTE_PEAK_H0 = 55;

const LAND_ROUTE_PEAK_K = 20;

const LAND_ROUTE_PEAK_REF = 10;

const LAND_ROUTE_PEAK_P = 2.5;

/** Trails tolerate steeper / higher ground better than roads. */
const LAND_ROUTE_TRAILS_SENSITIVITY = 0.6;

/**
 * Clamp generation aversion strength. 0 disables height/slope penalties;
 * 1 matches the plan defaults; values above 1 amplify them.
 */
export function clampLandRouteElevationAversion(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) return 1;
  return Math.min(3, Math.max(0, raw));
}

/** Soft absolute-height factor (exported for unit tests). */
export function landRouteElevationModifier(h: number, sensitivity = 1, aversion = 1): number {
  const span = 100 - LAND_ROUTE_ELEVATION_H0;
  const base = Math.max(0, h - LAND_ROUTE_ELEVATION_H0) / span;
  return 1 + LAND_ROUTE_HEIGHT_SOFT * sensitivity * aversion * base;
}

/**
 * Climb-only slope multiplier, driven by real grade (rise/run — the same `grade` quantity
 * `sampleEdgeGrade()` computes for travel time in `src/services/routeGrade.ts`), not the raw
 * pack height-index difference. `heightToMeters` is convex, so an equal index-Δh represents a
 * far larger real climb at high altitude than at low altitude; keying the slope term to the raw
 * index conflated "how much the abstract index changed" with "how hard this specific climb was"
 * for a laden wagon. Grading it in real terrain also lets this term and the travel-side
 * hardPass/wagonHard classification (`DEFAULT_ROUTE_GRADE_THRESHOLDS.G_hard`, 15%) agree on what
 * counts as a rough climb, instead of a road being drawn through a hop the travel model then
 * independently flags as too steep for a cart.
 *
 * `grade` is signed (positive = uphill); descents (`grade <= 0`) get no bonus or extra penalty —
 * gravity assists a laden wagon downhill even though braking/control is a real, separate concern
 * this model does not represent.
 */
export function landRouteSlopeModifier(grade: number, sensitivity = 1, aversion = 1): number {
  if (grade <= 0) return 1;
  return (
    1 +
    LAND_ROUTE_SLOPE_S * sensitivity * aversion * pow(grade / DEFAULT_ROUTE_GRADE_THRESHOLDS.G_hard, LAND_ROUTE_SLOPE_Q)
  );
}

/** Uncapped peak multiplier for heights above LAND_ROUTE_PEAK_H0. */
export function landRoutePeakMultiplier(hTo: number, sensitivity = 1, aversion = 1): number {
  const peak = Math.max(0, hTo - LAND_ROUTE_PEAK_H0);
  if (peak === 0) return 1;
  return 1 + LAND_ROUTE_PEAK_K * sensitivity * aversion * pow(peak / LAND_ROUTE_PEAK_REF, LAND_ROUTE_PEAK_P);
}

/** Combined terrain multiplier (no low cap — high peaks may be arbitrarily expensive). */
export function landRouteTerrainMultiplier(hTo: number, grade: number, sensitivity = 1, aversion = 1): number {
  return (
    landRouteElevationModifier(hTo, sensitivity, aversion) *
    landRouteSlopeModifier(grade, sensitivity, aversion) *
    landRoutePeakMultiplier(hTo, sensitivity, aversion)
  );
}

export function landRouteSensitivity(mode: LandRouteMode): number {
  return mode === "trails" ? LAND_ROUTE_TRAILS_SENSITIVITY : 1;
}
