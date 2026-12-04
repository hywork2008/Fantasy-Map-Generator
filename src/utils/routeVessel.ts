import type { Route } from "../types/models";

export type RouteVessel = "sea" | "river";

/**
 * The vessel that sails a water lane, or null for a land route (docs/plan/fmg-harbour-model.md
 * §6.3, H5). Lanes generated from stage H4 carry `vessel`; older maps mark river lanes with
 * `navigation: "river"` and every other water lane is a sea lane.
 */
export function routeVessel(route: Pick<Route, "group" | "vessel" | "navigation">): RouteVessel | null {
  if (route.vessel) return route.vessel;
  if (route.navigation === "river") return "river";
  return route.group === "searoutes" ? "sea" : null;
}

export const isRiverLane = (route: Pick<Route, "group" | "vessel" | "navigation">): boolean =>
  routeVessel(route) === "river";

export const isSeaLane = (route: Pick<Route, "group" | "vessel" | "navigation">): boolean =>
  routeVessel(route) === "sea";
