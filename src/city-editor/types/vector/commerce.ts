import type { StorageForm } from "@/city-editor/types/contracts/burgSiteEconomy";
import type { Id, Point } from "@/city-editor/types/document";

/** A cargo gate work of a town with approach commerce (approach-commerce-quarters.md §6.3, P9f-2): a livestock
 * market outside its gate, a grain market and granary inside it, or the retail court by the plaza. */
export interface VectorCommerceYard {
  id: Id;
  form: StorageForm;
  name: string;
  areaM2: number;
  year: number;
  /** Beyond the town (a livestock market) or inside it. */
  outside: boolean;
  polygon: Point[];
}

/** A port warehouse of the FMG economy's port profile on the quays (port-freight-queue-and-warehouses.md §6, P9g-2):
 * a gabled row, a merchants' compound, a storehouse (on a cut led in from the water) or a dock warehouse. */
export interface VectorQuayWarehouse {
  id: Id;
  layout: "quayRow" | "compound" | "stateStore" | "dock";
  name: string;
  footprint: Point[];
  ridge?: [Point, Point];
  court?: Point[];
  cut?: Point[];
  areaM2: number;
  storeys: number;
  mainGoods: string[];
  queuedSlots: number;
  year: number;
}

export interface VectorCommerceWorks {
  yards: VectorCommerceYard[];
  /** The port's warehouses on its quays (P9g-2). */
  warehouses?: VectorQuayWarehouse[];
}
