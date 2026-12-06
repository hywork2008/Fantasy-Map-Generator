import type { Point } from "@/city-editor/types/document";

/** Each footprint's occupancy draw (see `BuildingLot.occupancyDraw`); absent when occupancy cannot remove it. */
export const occupancyDraws = new WeakMap<Point[], number>();
