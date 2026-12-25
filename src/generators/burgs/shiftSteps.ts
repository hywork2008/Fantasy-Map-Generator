import { updateAllBurgWaterAccess } from "@/services/burgWaterAccess";
import { harbourModelEnabled, reservationRadiusMeters, settleHarbourPorts } from "@/services/harbourSiting";
import { SettlementGeometrySession } from "@/services/settlementGeometrySession";
import { mapSetting } from "@/simulation/mapOptions";
import { generationRequestStore } from "@/state/generationRequestStore";
import { MIN_NAVIGABLE_FLUX } from "../river-generator";
import { resiteGiantWaterworksSettlements } from "./giantWaterworksResite";
import type { PlacementWork } from "./placementWork";
import { collectPortCandidates, getLockedLakePorts } from "./portCandidates";
import { promoteToPortSteps } from "./portPromotion";
import { selectPorts } from "./portSelection";
import { shiftTowardsRiverBankSteps } from "./riverBankSearch";
import { provisionalPopulation } from "./settlementScore";
import { ensureStateLandmassPorts } from "./stateLandmassPorts";

export type BurgShiftOptions = {
  /**
   * After states own territory, a polity that already has towns on two or more
   * sea landmasses (continent / island / isle) must also have a sea port on
   * each of those landmasses so intra-state searoutes can form.
   */
  connectStateLandmasses?: boolean;
  geometrySession?: SettlementGeometrySession;
  signal?: AbortSignal;
};

export function* shiftSteps(work: PlacementWork, options: BurgShiftOptions): Generator<void> {
  work.shiftPhase = "prepare";
  if (options.connectStateLandmasses) ensureStateLandmassPorts(work);

  // States are known on the second shift during generation. Giant settlements retain their
  // distinct highland ecology, but a gravity-fed Roman aqueduct may not cross an uncuttable
  // ridge. Resite only the waterworks placement; never use human food or climate suitability.
  resiteGiantWaterworksSettlements(work.worldContext);

  const { cells, burgs } = work.worldContext.pack;
  for (const id of work.gateOnlyReservations) {
    delete burgs[id]?.siteRadiusMeters;
    delete burgs[id]?.sitePopulation;
  }
  work.gateOnlyReservations.clear();
  const riversById = new Map(work.worldContext.pack.rivers.map(river => [river.i, river]));
  work.geometrySession = options.geometrySession ?? new SettlementGeometrySession();
  work.reservedRiverSites.clear();
  for (const burg of burgs) {
    if (burg.i && burg.riverPlacement && burg.riverSiteStatus?.status === "placed")
      work.reservedRiverSites.set(burg.i, [burg.x, burg.y]);
  }
  try {
    yield* work.geometrySession.prepareSteps(work.worldContext, mapSetting("distanceUnit", work.worldContext));
    const harbourModel = harbourModelEnabled(work.worldContext);
    for (const burg of burgs) {
      if (!burg.i || burg.lock) continue;
      delete burg.port;
      // Harbour-model frontage drops (settleHarbourPorts) belong to the previous pass.
      if (harbourModel) {
        delete burg.seaPort;
        delete burg.riverPort;
      }
    }

    work.shiftPhase = "ports";
    const candidatesByWater = collectPortCandidates(work.worldContext, burgs);
    if (harbourModel) {
      // Medieval estuaries: the large town keeps the sea, a small one the river (§16.4).
      const people = [...candidatesByWater.values()]
        .flat()
        .map(c => provisionalPopulation(work.worldContext, c.burg))
        .sort((a, b) => b - a);
      work.largePortPopulation = people.length ? people[Math.ceil(people.length / 3) - 1] : Infinity;
    }
    for (const candidates of candidatesByWater.values()) {
      if (!candidates.length) continue;
      const lockedLakePorts =
        candidates[0].waterKind === "lake" ? getLockedLakePorts(work.worldContext, candidates[0].haven) : [];
      for (const candidate of selectPorts(work.worldContext, candidates, lockedLakePorts, {
        byState: Boolean(options.connectStateLandmasses)
      })) {
        yield* promoteToPortSteps(work, candidate, riversById);
        yield;
      }
    }

    // Pinned coast shapes depend on the complete set of selected sea ports.
    work.shoreShapes.clear();
    // Position river towns on the actual local bank, including river/estuary ports.
    for (const burg of burgs) {
      if (!burg.i || burg.lock || !cells.r[burg.cell]) continue;
      // A harbour on an unnavigable stream keeps its shore: the stream runs
      // through the town, it does not pull the town off the coast.
      if (burg.port && cells.haven[burg.cell] && !(cells.fl[burg.cell] >= MIN_NAVIGABLE_FLUX)) {
        delete burg.riverPlacement;
        delete burg.riverSiteStatus;
        continue;
      }
      const [x, y] = yield* shiftTowardsRiverBankSteps(work, burg.cell, riversById, [burg.x, burg.y]);
      burg.x = x;
      burg.y = y;
      yield;
    }

    work.shiftPhase = "water-access";
    updateAllBurgWaterAccess(work.worldContext.pack);
    // A river site kept from an earlier pass was reserved for that pass's radius: the town's
    // reserved radius is its footprint's, whichever pass placed it.
    if (harbourModel)
      for (const burg of burgs) {
        const footprint = burg.i && burg.riverSiteStatus?.status === "placed" && burg.riverPlacement?.footprintMeters;
        if (footprint && footprint.length === 4)
          burg.siteRadiusMeters = Math.hypot(footprint[1][0] - footprint[0][0], footprint[1][1] - footprint[0][1]) / 2;
      }
    // Harbour model (H3): a frontage without a quay in reach is dropped; nothing moves the town.
    if (harbourModel) {
      work.worldContext.pack.harbourSiting = settleHarbourPorts(
        work.worldContext,
        mapSetting("distanceUnit", work.worldContext)
      );
      // Every town reserves Rres (§4.1): its land roads meet it at gates on that circle (H5).
      for (const burg of burgs) {
        if (!burg.i || burg.removed || (burg.siteRadiusMeters ?? 0) > 0) continue;
        const people = provisionalPopulation(work.worldContext, burg);
        burg.siteRadiusMeters = reservationRadiusMeters(
          work.worldContext.pack,
          burg,
          people,
          generationRequestStore.getState().initialPopulationSaturation
        );
        burg.sitePopulation = people;
        work.gateOnlyReservations.add(burg.i);
      }
    }
    work.landmassPortBurgIds.clear();
  } finally {
    work.geometrySession = undefined;
    work.reservedRiverSites.clear();
  }
}
