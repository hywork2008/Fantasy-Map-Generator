import { SHIP_DIMENSIONS } from "@/city-editor/data/ships";
import { resolveShipDisplayState } from "@/city-editor/generators/shipDisplayState";
import { normalizeShipType } from "@/city-editor/generators/ships";
import type { CityDocument, Point } from "@/city-editor/types/document";
import type { ShipDisplayState, ShipType } from "@/city-editor/types/ships";
import { shipHasHarborLand } from "./harborPierFacts";

export interface ShipSite {
  id: string;
  point: Point;
  type: ShipType;
  length: number;
  rotation: number;
  state?: ShipDisplayState;
}

/** Match the SVG's visibility, type aliases and default size. Angles are CCW from plan +Y. */
export function collectShipSites(city: CityDocument): ShipSite[] {
  return city.elements.flatMap(element => {
    if (element.kind !== "ship" || !element.point || !shipHasHarborLand(city, element)) return [];
    const type = normalizeShipType(element.shipType);
    return [
      {
        id: element.id,
        point: element.point,
        type,
        length:
          element.sizeMeters && element.sizeMeters > 0 ? element.sizeMeters : SHIP_DIMENSIONS[type].defaultSizeMeters,
        rotation: element.rotation ?? 0,
        state: resolveShipDisplayState(element)
      }
    ];
  });
}
