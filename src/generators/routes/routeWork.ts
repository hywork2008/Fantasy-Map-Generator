import type { WorldContext } from "@/context/worldContext";
import type { BankRouteGraph } from "@/services/bankRouteGraph";
import type { HarbourLanes } from "@/services/harbourLanes";
import type { RiverCourses } from "./riverCourses";

/**
 * What the parts of route generation share: the world, the river geometry and, only while a run needs
 * them, the harbour lanes and the bank graph.
 */
export interface RouteWork {
  readonly worldContext: WorldContext;
  readonly rivers: RiverCourses;
  /** Sea quays lanes end at (harbour-model maps, H4); null on older maps and between generations. */
  harbourLanes: HarbourLanes | null;
  /** Land roads keep the river banks apart (harbour-model maps, H5); null on older maps and between generations. */
  bankGraph: BankRouteGraph | null;
}
