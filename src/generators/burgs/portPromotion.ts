import { updateBurgWaterAccess } from "@/services/burgWaterAccess";
import { harbourModelEnabled } from "@/services/harbourSiting";
import { settlementGeometrySession } from "@/services/settlementGeometrySession";
import { mapSetting } from "@/simulation/mapOptions";
import type { Burg } from "@/types/models";
import { NON_NAVIGABLE_LAKE_GROUPS } from "../features";
import { Rivers } from "../river-generator";
import {
  countLakePorts,
  getLakePortCapacity,
  isRiverPortBesideSmallLake,
  resolveLakePortFeature
} from "./lakePortRules";
import type { PlacementWork } from "./placementWork";
import { elevationAllowsFormalHarbor, type PortCandidate } from "./portCandidates";
import { shiftTowardsRiverBankSteps } from "./riverBankSearch";
import { resiteOnRiverBankSteps } from "./riverTownResiting";
import { getCloseToEdgePoint, getCoastalBurgPosition, sitedHarbourTown } from "./shorePosition";

function promoteToPort(
  work: PlacementWork,
  candidate: PortCandidate,
  riversById: Map<number, { i: number; cells: number[] }>
): void {
  for (const _ of promoteToPortSteps(work, candidate, riversById)) {
    /* synchronous compatibility */
  }
}

export function* promoteToPortSteps(
  work: PlacementWork,
  candidate: PortCandidate,
  riversById: Map<number, { i: number; cells: number[] }>
): Generator<void> {
  const { burg, haven, portFeatureId } = candidate;
  burg.port = portFeatureId;
  updateBurgWaterAccess(burg, work.worldContext.pack);
  if (haven !== null && burg.i && work.landmassPortBurgIds.has(burg.i)) {
    const [x, y] = getCoastalBurgPosition(work, burg.cell, haven);
    burg.x = x;
    burg.y = y;
    return;
  }
  if (haven !== null && harbourModelEnabled(work.worldContext)) {
    const sited = sitedHarbourTown(work, burg, haven);
    if (sited) {
      [burg.x, burg.y] = sited;
      return;
    }
  }
  const [x, y] =
    haven !== null
      ? getCloseToEdgePoint(work, burg.cell, haven)
      : yield* shiftTowardsRiverBankSteps(work, burg.cell, riversById);
  burg.x = x;
  burg.y = y;
}

/**
 * Builds a port at one already-established burg when its coast or river is
 * navigable. Unlike `shift`, this preserves every existing port assignment.
 */
export function developPort(work: PlacementWork, burg: Burg): boolean {
  if (!burg.i || burg.removed || burg.port) return false;
  const { cells, features } = work.worldContext.pack;
  const haven = cells.haven[burg.cell];

  if (haven && !isRiverPortBesideSmallLake(work.worldContext, burg.cell)) {
    const feature = features[cells.f[haven]];
    if (!cells.harbor[burg.cell] || !feature || feature.cells <= 1 || NON_NAVIGABLE_LAKE_GROUPS.has(feature.group)) {
      return false;
    }
    if (work.worldContext.grid.cells.temp[cells.g[burg.cell]] <= 0) return false;
    if (!elevationAllowsFormalHarbor(work.worldContext, burg.cell)) return false;
    if (feature.type === "lake" && getLakePortCapacity(work.worldContext, feature) === 0) return false;
    if (
      feature.type === "lake" &&
      countLakePorts(work.worldContext, feature.i) >= getLakePortCapacity(work.worldContext, feature)
    )
      return false;
    const portFeatureId = feature.type === "lake" ? resolveLakePortFeature(work.worldContext, feature.i) : feature.i;
    const prior = burg.riverSiteStatus?.status === "placed" ? { ...burg } : null;
    promoteToPort(
      work,
      {
        burg,
        haven,
        portFeatureId,
        landFeature: cells.f[burg.cell],
        waterKind: feature.type === "lake" ? "lake" : "sea",
        preferred: cells.harbor[burg.cell] === 1
      },
      new Map(work.worldContext.pack.rivers.map(river => [river.i, river]))
    );
    // The coast edge of a river cell can be the estuary itself: a placed river
    // town takes the dry bank nearest that edge, or stays on its bank.
    if (prior) {
      const river = {
        ...burg,
        x: prior.x,
        y: prior.y,
        riverPlacement: prior.riverPlacement,
        riverSiteStatus: prior.riverSiteStatus
      };
      const session = settlementGeometrySession(work.worldContext);
      session.prepare(work.worldContext, mapSetting("distanceUnit", work.worldContext));
      const steps = resiteOnRiverBankSteps(work, river, [burg.x, burg.y], session);
      let step = steps.next();
      while (!step.done) step = steps.next();
      const site = step.value ?? river;
      burg.x = site.x;
      burg.y = site.y;
      burg.riverPlacement = site.riverPlacement;
      burg.riverSiteStatus = site.riverSiteStatus;
      updateBurgWaterAccess(burg, work.worldContext.pack);
    }
    return true;
  }

  if (!Rivers.isNavigable(burg.cell)) return false;
  const portFeatureId = Rivers.resolveDrainFeature(burg.cell);
  if (!portFeatureId) return false;
  promoteToPort(
    work,
    {
      burg,
      haven: null,
      portFeatureId,
      landFeature: cells.f[burg.cell],
      waterKind: "river",
      preferred: true
    },
    new Map(work.worldContext.pack.rivers.map(river => [river.i, river]))
  );
  return true;
}
