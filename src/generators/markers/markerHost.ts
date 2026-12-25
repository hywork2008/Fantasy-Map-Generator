import type { AppServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";

/**
 * What the marker parts read from the `Markers` module. The module replaces every one of these fields
 * (`generate()` takes new contexts, a placement run ends with an empty `occupied`), so a part reads them
 * from the host each time and never keeps a copy.
 */
export interface MarkerHost {
  worldContext: WorldContext;
  viewContext: Readonly<ViewContext>;
  appServices: AppServices;
  /** Cells that already hold a marker; the candidate lists skip them. */
  occupied: boolean[];
}
