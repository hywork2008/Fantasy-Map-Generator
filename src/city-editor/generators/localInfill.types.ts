import type { InfillLane } from "@/city-editor/types/contracts/localInfill";
import type { FarmPlot } from "@/city-editor/types/contracts/ruralFields";
import type { Id, Point } from "@/city-editor/types/primitives";
import type { BuildingLot } from "./buildingLots.types";

export type { FarmPlot } from "@/city-editor/types/contracts/ruralFields";

export interface CityFabric {
  parcels?: import("./parcelTypes").ParcelPlan[];
  openSpaces?: import("@/city-editor/types/contracts/parcelTypes").OpenSpace[];
  harbor?: import("./harborFabric").HarborPlan;
  farms?: FarmPlot[];
  parks?: import("./parkFabric").ParkLawn[];
  watermills?: import("./watermillFabric").WatermillPlan;
  buildings: BuildingLot[];
  lanes: InfillLane[];
  /** Portals shared by adjacent faces, or opening onto a major road. */
  entrances: Map<Id, Point[]>;
}
