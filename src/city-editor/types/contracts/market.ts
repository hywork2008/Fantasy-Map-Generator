import type { Point } from "@/city-editor/types/primitives";

/** Saved reservations; each stall's pose and BV tier remain on its CityElement. */
export interface MarketSite {
  version: 1;
  id: string;
  setting: "plaza" | "river-port" | "sea-port" | "street" | "hall-front" | "freeform";
  anchorElementId?: string;
  /** Missing on earlier maps means market-day. Individual locked stalls keep their own state. */
  activity?: "market-day" | "closed";
  boundary: Point[];
  accessPaths: Point[][];
  reservedAreas: Point[][];
  stallElementIds: string[];
  /** Protected freight routes, separate from the four-metre customer aisles. */
  cargoAccessPaths?: Point[][];
}
