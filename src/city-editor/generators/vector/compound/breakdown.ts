import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorCompoundGroup } from "./pipeline";

/** The core roles of each compound group, as its two shelters (docs/plan/ce-meshless-burg-group-generation.md §4.3 (3)):
 * the core proper first, then its annex or camp. */
export const COMPOUND_CORE_ROLES: Readonly<Record<VectorCompoundGroup, readonly [string, string]>> = {
  fort: ["castle", "camp"],
  monastery: ["monasteryInner", "monasteryCuria"],
  caravanserai: ["caravanseraiMain", "caravanseraiAnnex"],
  trading_post: ["stockade", "seasonalCamp"]
};

export interface VectorCompoundBreakdown {
  group: VectorCompoundGroup;
  total: number;
  /** People in the core proper and in its annex or camp. */
  core: number;
  annex: number;
  /** People in the support huts. */
  support: number;
  unplaced: number;
  /** People housed beyond the map's edge. */
  outsideMap: number;
}

/** Where a compound's people live, by shelter (plan §4.3 (3)); undefined for a town or village. */
export function vectorCompoundBreakdown(doc: Readonly<VectorCityDocument>): VectorCompoundBreakdown | undefined {
  const u = doc.urban,
    compound = u?.compound;
  if (!u || !compound || !(compound.group in COMPOUND_CORE_ROLES)) return undefined;
  const group = compound.group as VectorCompoundGroup,
    [main] = COMPOUND_CORE_ROLES[group],
    housed = (core: boolean) =>
      compound.entries.filter(e => (e.role === main) === core).reduce((n, e) => n + e.housed, 0);
  return {
    group,
    total: u.report.targetPopulation,
    core: housed(true),
    annex: housed(false),
    support: u.report.assignedPopulation,
    unplaced: u.report.unplacedPopulation,
    outsideMap: u.report.outsideMapPopulation ?? 0
  };
}
