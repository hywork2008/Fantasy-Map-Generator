import type { ResidentialHeightKind } from "@/city-editor/generators/buildingHeightPolicy";
import { polygonCentroid } from "@/city-editor/generators/geom";
import type { TownOutskirts } from "@/city-editor/generators/vector/generation/townOutskirts";
import type { Point } from "@/city-editor/types/document";
import type { VectorFabricDetachedLine } from "@/city-editor/types/vector/fabric";
import { packedRing, roundedOrigin } from "./records";
import type { VectorPerimeterPlan } from "./types";

/** What decides which lots are built, and what the record keeps besides their houses. */
export interface HouseRules {
  /** Dwellings to house. */
  required: number;
  inside: (p: Point) => boolean;
  /** Lots drawn at or below this value are adopted even past `required` (an edit keeps the old vacancy). */
  keepDraw?: number;
  /** Per street block id: draws of lots the user cleared. They stay empty and stay recorded. */
  cleared?: Record<string, number[]>;
  /** Per district or street block id: lines the user moved to paths. */
  detachedLines: Record<string, VectorFabricDetachedLine[]>;
  /** CE lot occupancy: lots drawn at or above it stay unbuilt, as in CE's mesh editor. */
  lotOccupancy: number;
  /** The height kind of a street block's ward (P6g). */
  heightKind: (cellId: string) => ResidentialHeightKind;
  /** Street blocks built up whatever the demand: the mesh editor's shanty cells always hold houses (P6h). */
  alwaysBuilt: (cellId: string) => boolean;
  /** Whether a lot beyond the town keeps its house (P7a): as roadside ribbon first, then, while the ribbon leaves
   * people unhoused, as a residential suburb (the mesh editor's residential outskirts). */
  keepsLot: (cellId: string, polygon: Point[], residential: boolean, spare?: boolean) => boolean;
  /** Street blocks a facility stands in: recorded even beyond the wall with no house, so its door keeps its line. */
  facilityCells: ReadonlySet<string>;
  /** An FMG burg's growth beyond its town (P9e-2): the region a lot there belongs to, and each region's dwellings
   * left, spent as its houses are built. Its lots are built first, whatever the demand, up to the budget; the town
   * then houses the rest. `spare` also takes the rows the plan leaves open at first; `reach` is how far a lot stands
   * from the town. */
  growth?: {
    region: (polygon: Point[], spare?: boolean) => string | undefined;
    budget: Record<string, number>;
    reach: (polygon: Point[]) => number;
  };
  /** The edge of an unwalled town in uneven blocks (docs/plan/ce-meshless-unwalled-irregular-town.md §5.6): its build
   * order, and its street blocks without a house, which are not recorded; `keepsCell` names those kept all the same
   * (a park). */
  outskirts?: TownOutskirts & { keepsCell: (cellId: string) => boolean };
}

export type PlannedHouse = VectorPerimeterPlan["houses"][number];

/** A street block as the record keeps it. */
export interface TownCell {
  origin: Point;
  ring: number[];
  inside: boolean;
}
export type TownCells = ReadonlyMap<string, TownCell>;

/** The street blocks the record can keep, by id: one that cannot keep its outline at centimetre precision holds no
 * houses. */
export function townCells(plan: VectorPerimeterPlan, inside: HouseRules["inside"]): TownCells {
  const cells = new Map<string, TownCell>();
  for (const { id, ring: outline } of plan.districts.flatMap(d => d.cells)) {
    const origin = roundedOrigin(outline),
      ring = packedRing(outline, origin);
    if (ring) cells.set(id, { origin, ring, inside: inside(polygonCentroid(outline)) });
  }
  return cells;
}
