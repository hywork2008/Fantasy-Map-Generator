import type { WorldContext } from "@/context/worldContext";
import { updateBurgWaterAccess } from "@/services/burgWaterAccess";
import { dualPortHaven } from "@/services/dualPortShore";
import type { RiverPoint } from "@/services/riverGeometry";
import { pointInWater } from "@/services/riverPhysicalGeometry";
import type { SettlementGeometrySession } from "@/services/settlementGeometrySession";
import type { Burg } from "@/types/models";
import { mapUnitMeters } from "@/utils/mapUnitMeters";
import type { Point } from "../voronoi";
import type { PlacementWork } from "./placementWork";
import { riverBankSteps, shiftTowardsRiverBankSteps } from "./riverBankSearch";

/** Re-run river-bank placement for loaded burgs whose river geometry was repaired. Returns moved burg ids. */
export function resiteRiverBurgs(work: PlacementWork, burgIds: Iterable<number>): number[] {
  const { pack } = work.worldContext;
  const moved: number[] = [];
  for (const id of burgIds) {
    const burg = pack.burgs[id];
    if (!burg?.i || burg.removed || burg.lock || !pack.cells.r[burg.cell]) continue;
    const steps = shiftTowardsRiverBankSteps(work, burg.cell, new Map(), [burg.x, burg.y]);
    let step = steps.next();
    while (!step.done) step = steps.next();
    if (burg.riverSiteStatus?.status !== "placed") continue;
    [burg.x, burg.y] = step.value;
    moved.push(id);
  }
  return moved;
}

/** Detached proposals: loading/editing can cancel a yielded search without live writes. */
export function* dualPortPlacementSteps(
  work: PlacementWork,
  burg: Readonly<Burg>,
  session: SettlementGeometrySession
): Generator<void, Burg | null> {
  if (!burg.i || burg.removed || burg.lock || dualPortHaven(work.worldContext, burg) === null) return null;
  const draft = { ...burg } as Burg;
  const steps = riverBankSteps(work, burg.cell, new Map(), [burg.x, burg.y], draft, session);
  const point = yield* steps;
  if (!draft.riverPlacement?.coastConstrained || draft.riverSiteStatus?.status !== "placed") return null;
  draft.x = point[0];
  draft.y = point[1];
  const access = updateBurgWaterAccess(draft, work.worldContext.pack);
  if (!access.port.river || !access.port.sea) return null;
  return draft;
}

/** Dry bank site nearest `origin` (map units) on the town's own river. Null keeps the town. */
export function* resiteOnRiverBankSteps(
  work: PlacementWork,
  burg: Readonly<Burg>,
  origin: Point,
  session: SettlementGeometrySession
): Generator<void, Burg | null> {
  if (!burg.i || burg.removed || burg.lock || !work.worldContext.pack.cells.r[burg.cell]) return null;
  const draft = { ...burg } as Burg;
  const point = yield* riverBankSteps(work, burg.cell, new Map(), origin, draft, session, true);
  if (draft.riverSiteStatus?.status !== "placed") return null;
  draft.x = point[0];
  draft.y = point[1];
  updateBurgWaterAccess(draft, work.worldContext.pack);
  return draft;
}

/** A placed river town that a coast promotion moved off its surveyed
 * footprint onto the river's own water (the estuary). A town moved onto dry
 * coast keeps its position. */
export function isStrandedOnRiver(
  world: WorldContext,
  burg: Readonly<Burg>,
  session: SettlementGeometrySession,
  unit: string
): boolean {
  const footprint = burg.riverPlacement?.footprintMeters;
  const scale = mapUnitMeters(world.distanceScale, unit);
  if (burg.riverSiteStatus?.status !== "placed" || footprint?.length !== 4 || !(scale > 0)) return false;
  const point: RiverPoint = [burg.x * scale, burg.y * scale];
  if (pointInWater(point, { id: -1, rings: [footprint as RiverPoint[]] })) return false;
  const river = world.pack.rivers.find(r => r.i === burg.riverPlacement!.riverId);
  if (!river) return false;
  const bounds = { minX: point[0] - 1, maxX: point[0] + 1, minY: point[1] - 1, maxY: point[1] + 1 };
  const resolved = session.resolve(world, river, unit, bounds);
  return "geometry" in resolved && pointInWater(point, resolved.geometry.water);
}
