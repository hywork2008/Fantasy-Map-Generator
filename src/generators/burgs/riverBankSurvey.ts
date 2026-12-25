import type { WorldContext } from "@/context/worldContext";
import type { dualPortShore } from "@/services/dualPortShore";
import type { RiverPoint } from "@/services/riverGeometry";
import type { PhysicalWaterPolygon } from "@/services/riverPhysicalGeometry";
import type { SettlementGeometrySession } from "@/services/settlementGeometrySession";
import type { RiverGeometryBounds } from "@/services/worldRiverGeometry";
import type { Burg, River } from "@/types/models";
import type { Point } from "../voronoi";

/** The surveyed ground around a town's stretch of river (metres unless said otherwise). */
export interface RiverBankSurvey {
  readonly world: WorldContext;
  readonly cellId: number;
  readonly burg: Burg | undefined;
  readonly river: River;
  /** Where the town stands before the search (map units). */
  readonly source: Point;
  /** Metres per map unit. */
  readonly scale: number;
  /** The radius reserved for the town. */
  readonly radius: number;
  readonly harbourModel: boolean;
  /** The town cell's outline (map units). */
  readonly polygon: readonly Point[];
  readonly shore: ReturnType<typeof dualPortShore>;
  readonly session: SettlementGeometrySession;
  readonly bounds: RiverGeometryBounds;
  /** The surveyed area was cut down to leave a folded bend out. */
  readonly narrowed: boolean;
  readonly water: PhysicalWaterPolygon;
  readonly otherWater: readonly PhysicalWaterPolygon[];
  /** Where another river's water could not be resolved. */
  readonly unresolvedBounds: readonly RiverGeometryBounds[];
  /** Rivers with water inside the bounds, by id. */
  readonly nearby: readonly number[];
  readonly terrain: ReturnType<SettlementGeometrySession["terrain"]>;
}

export function insideSurvey({ bounds }: RiverBankSurvey, p: RiverPoint, margin = 0): boolean {
  return (
    p[0] - margin >= bounds.minX &&
    p[0] + margin <= bounds.maxX &&
    p[1] - margin >= bounds.minY &&
    p[1] + margin <= bounds.maxY
  );
}

export function onMap({ world, scale }: RiverBankSurvey, p: RiverPoint): boolean {
  return p[0] >= 0 && p[1] >= 0 && p[0] <= world.graphWidth * scale && p[1] <= world.graphHeight * scale;
}
