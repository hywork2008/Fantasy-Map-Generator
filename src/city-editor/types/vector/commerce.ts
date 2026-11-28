import type { StorageForm } from "../contracts/burgSiteEconomy";
import type { Id, Point } from "../document";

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

export interface VectorCommerceWorks {
  yards: VectorCommerceYard[];
}
