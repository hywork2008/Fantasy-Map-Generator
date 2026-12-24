import { max as d3max, mean } from "d3";
import { type Quadtree, quadtree } from "d3-quadtree";
import type { AppServices } from "@/context/appServices";
import { appServices } from "@/context/appServices";
import { simulationContext } from "@/context/simulationContext";
import type { ViewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { worldContext } from "@/context/worldContext";
import {
  isArableBiome,
  isColdBiome,
  isDesertBiome,
  isForestBiome,
  isNomadicBiome,
  isSnowBiome
} from "@/data/biomeCatalog";
import { CHRISTIAN_FAITHS } from "@/data/civilizationTraditions";
import { getRaceById } from "@/data/races";
import { activeLabOptions } from "@/debug/riverPortLab/labOptions";
import { selectLabSites } from "@/debug/riverPortLab/selectLabSites";
import { isLichCultureId, MAX_LICHES_PER_MAP } from "@/extensions/characters/lichPolicy";
import { bindSimulationBurg } from "@/runtime/simulationBurgState";
import { countBurgRoadLegs } from "@/services/burgSiteDescriptor";
import { updateAllBurgWaterAccess, updateBurgWaterAccess } from "@/services/burgWaterAccess";
import { dualPortHaven, dualPortShore } from "@/services/dualPortShore";
import { cellAtPoint } from "@/services/harbourModel";
import {
  harbourModelEnabled,
  reservationRadiusMeters,
  settleHarbourPorts,
  sitedShoreTown
} from "@/services/harbourSiting";
import { lakePortCapacity, MIN_LAKE_PORTS } from "@/services/lakePorts";
import { drawnShorePortPosition, pinnedShorePortPosition } from "@/services/portShorePosition";
import { RegionalRiverGeometry } from "@/services/regionalRiverGeometry";
import { cutRiverAtCoast } from "@/services/riverCoastCut";
import type { RiverPoint } from "@/services/riverGeometry";
import { footprintTouchesWater, pointInWater } from "@/services/riverPhysicalGeometry";
import { SettlementGeometrySession, settlementGeometrySession } from "@/services/settlementGeometrySession";
import {
  coveredByTerrainCells,
  findRiverSettlementSiteSteps,
  type RiverSettlementSite
} from "@/services/settlementRiverSite";
import { findCell } from "@/services/worldCellLookup";
import { pow } from "@/simulation/deterministicMath";
import { mapSetting } from "@/simulation/mapOptions";
import { simulationView } from "@/simulation/viewPort";
import { generationRequestStore } from "@/state/generationRequestStore";
import type { Burg, Route } from "@/types/models";
import type { WorldState } from "@/types/WorldState";
import { each, gauss, minmax, normalize, P, rn } from "@/utils";
import type { FractalizedShape } from "@/utils/coastlineFractal";
import { burgLotOccupancy, occupancyRadiusMeters } from "@/utils/cultureLotOccupancy";
import { getReligionFaith, worldTraditionPeriod } from "@/utils/cultureTradition";
import { ERROR, TIME, WARN } from "@/utils/debug";
import { normalizeFrontierStartMode } from "@/utils/frontierStartMode";
import { heightToMeters, normalizeHeightExponent } from "@/utils/height";
import { isCapitalOnlyPolityRealm, normalizeInitialPolityRealmSize } from "@/utils/initialPolityScope";
import { capScopedCount, gridDensityCells, scopedStatesNumber } from "@/utils/mapScope";
import { mapUnitMeters } from "@/utils/mapUnitMeters";
import { populationWindowMeters } from "@/utils/requiredSiteBounds";
import { yieldToEventLoop } from "@/utils/yieldToEventLoop";
import { buildBurgDemographics, MINING_TOWN_GROUP } from "./burgDemographics";
import { allowsTowns, fitTownsToRegionPeople, getEarthRegionPeople } from "./earthRegionPeople";
import { COA, type Emblem } from "./emblem/generator";
import { NON_NAVIGABLE_LAKE_GROUPS } from "./features";
import {
  analyzeFrontiers,
  type FrontierSegment,
  getChronicleContestedBurgs,
  normalizeHabitability
} from "./frontierAnalysis";
import { selectFrontierStartCapitals } from "./frontierStartPlacement";
import { measureGenerationStep } from "./generationProfiler";
import { type GiantHighlandOikoumene, seedGiantHighlandOikoumene } from "./giantHighlandOikoumene";
import {
  chooseLowerGiantWaterworksSite,
  hasGiantGravityWaterRouteToCell,
  highestWaterSourceElevation,
  isGiantWaterworksState
} from "./giantWaterworksSiting";
import { evaluateHarborElevation } from "./harborSiteConditions";
import {
  collectStartingRealmCells,
  ensureMandatoryCapitals,
  getInitialPolityCapitalCount,
  selectInitialPolityCapitalNodes
} from "./initialPolities";
import { Names } from "./names-generator";
import { MIN_NAVIGABLE_FLUX, Rivers } from "./river-generator";
import { Routes } from "./routes-generator";
import { getSettlementBaseSize } from "./settlementSuitability";
import { getCellSubsistenceCapacity } from "./subsistenceCapacity";
import type { Point } from "./voronoi";

const MAX_STRATEGIC_CITADEL_BONUS = 0.5;
/**
 * Rural `cells.pop` units that make a burg-less state holding count as a
 * settled overseas landmass. Cell Info people = pop × populationRate
 * (default 1000), so 1 unit is about a hamlet.
 */
const MIN_OVERSEAS_RURAL_POP = 1;
/**
 * Keep a newly founded harbour town this many map units inland of the voronoi
 * shore. The SVG coastline is a smoothed path inside the raw cell edge; a
 * 95% slide puts the icon in the drawn sea on small isles, while leaving the
 * town at the centre of a large river cell that only nicks the ocean stretches
 * the port/searoute to a distant coastal neighbour.
 */
const MIN_PORT_INLAND_GAP = 2;
/** Bank sampling step for a river-mouth (sea and river) port site. */
const DUAL_PORT_ALONG_STEP_METERS = 20;
/** Grid of the dry-land search for a town that gives up its river (inland, §21.3): steps per cell side. */
const INLAND_GRID_STEPS = 24;

interface StrategicContext {
  frontiers: Map<number, FrontierSegment[]>;
  contestedBurgs: Set<number>;
  meanS: number;
  maxS: number;
}

type PortCandidate = {
  burg: Burg;
  haven: number | null; // adjacent water cell for coastal ports; null for river ports
  portFeatureId: number; // the water/drain feature the port trades on
  landFeature: number; // the landmass the burg sits on
  waterKind: "sea" | "lake" | "river";
  preferred: boolean; // safe harbour, capital harbour, or river port — promoted unconditionally
};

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

class BurgModule {
  worldContext: WorldContext = worldContext;
  // Set by generate(); the simulation core never imports the live view context (S1).
  viewContext?: Readonly<ViewContext>;
  appServices: AppServices = appServices;
  /** Burgs founded as overseas harbours: keep the town on the cell centre; the anchor sits at sea. */
  private landmassPortBurgIds = new Set<number>();
  private geometrySession?: SettlementGeometrySession;
  /** Part of shiftSteps now running; fmg:perf attributes each async step to it. */
  private shiftPhase = "prepare";
  /**
   * Harbour model (H3): provisional population at or above which an estuary town that cannot reach
   * both waters keeps its sea port (the upper third of this pass's port candidates; capitals always).
   */
  private largePortPopulation = Infinity;
  /** Positions of already placed river sites, taken before port promotion moves the burg to the coast. */
  private reservedRiverSites = new Map<number, Point>();
  /** Towns given Rres only for their road gates by the last shift (H5): a later shift siting them as
   * harbours reserves their radius anew, not from this one. */
  private gateOnlyReservations = new Set<number>();

  // Assign port feature ids to burgs and position them appropriately
  shift(options: BurgShiftOptions = {}) {
    for (const _ of this.shiftSteps(options)) {
      /* synchronous compatibility entry */
    }
  }

  /** Re-run river-bank placement for loaded burgs whose river geometry was repaired. Returns moved burg ids. */
  resiteRiverBurgs(burgIds: Iterable<number>): number[] {
    const { pack } = this.worldContext;
    const moved: number[] = [];
    for (const id of burgIds) {
      const burg = pack.burgs[id];
      if (!burg?.i || burg.removed || burg.lock || !pack.cells.r[burg.cell]) continue;
      const steps = this.shiftTowardsRiverBankSteps(burg.cell, new Map(), [burg.x, burg.y]);
      let step = steps.next();
      while (!step.done) step = steps.next();
      if (burg.riverSiteStatus?.status !== "placed") continue;
      [burg.x, burg.y] = step.value;
      moved.push(id);
    }
    return moved;
  }

  /** Detached proposals: loading/editing can cancel a yielded search without live writes. */
  *dualPortPlacementSteps(burg: Readonly<Burg>, session: SettlementGeometrySession): Generator<void, Burg | null> {
    if (!burg.i || burg.removed || burg.lock || dualPortHaven(this.worldContext, burg) === null) return null;
    const draft = { ...burg } as Burg;
    const steps = this.riverBankSteps(burg.cell, new Map(), [burg.x, burg.y], draft, session);
    const point = yield* steps;
    if (!draft.riverPlacement?.coastConstrained || draft.riverSiteStatus?.status !== "placed") return null;
    draft.x = point[0];
    draft.y = point[1];
    const access = updateBurgWaterAccess(draft, this.worldContext.pack);
    if (!access.port.river || !access.port.sea) return null;
    return draft;
  }

  /** A placed river town that a coast promotion moved off its surveyed
   * footprint onto the river's own water (the estuary). A town moved onto dry
   * coast keeps its position. */
  isStrandedOnRiver(burg: Readonly<Burg>, session: SettlementGeometrySession, unit: string): boolean {
    const world = this.worldContext;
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

  /** Dry bank site nearest `origin` (map units) on the town's own river. Null keeps the town. */
  *resiteOnRiverBankSteps(
    burg: Readonly<Burg>,
    origin: Point,
    session: SettlementGeometrySession
  ): Generator<void, Burg | null> {
    if (!burg.i || burg.removed || burg.lock || !this.worldContext.pack.cells.r[burg.cell]) return null;
    const draft = { ...burg } as Burg;
    const point = yield* this.riverBankSteps(burg.cell, new Map(), origin, draft, session, true);
    if (draft.riverSiteStatus?.status !== "placed") return null;
    draft.x = point[0];
    draft.y = point[1];
    updateBurgWaterAccess(draft, this.worldContext.pack);
    return draft;
  }

  async shiftAsync(options: BurgShiftOptions = {}): Promise<void> {
    const pack = this.worldContext.pack;
    const steps = this.shiftSteps(options);
    let start = performance.now();
    try {
      while (true) {
        if (options.signal?.aborted || this.worldContext.pack !== pack)
          throw new DOMException("Settlement placement cancelled", "AbortError");
        const step = measureGenerationStep(this.shiftPhase, () => steps.next());
        if (step.done) return;
        if (performance.now() - start < 8) continue;
        await yieldToEventLoop();
        start = performance.now();
      }
    } finally {
      steps.return(undefined);
    }
  }

  private *shiftSteps(options: BurgShiftOptions): Generator<void> {
    this.shiftPhase = "prepare";
    if (options.connectStateLandmasses) this.ensureStateLandmassPorts();

    // States are known on the second shift during generation. Giant settlements retain their
    // distinct highland ecology, but a gravity-fed Roman aqueduct may not cross an uncuttable
    // ridge. Resite only the waterworks placement; never use human food or climate suitability.
    this.resiteGiantWaterworksSettlements();

    const { cells, burgs } = this.worldContext.pack;
    for (const id of this.gateOnlyReservations) {
      delete burgs[id]?.siteRadiusMeters;
      delete burgs[id]?.sitePopulation;
    }
    this.gateOnlyReservations.clear();
    const riversById = new Map(this.worldContext.pack.rivers.map(river => [river.i, river]));
    this.geometrySession = options.geometrySession ?? new SettlementGeometrySession();
    this.reservedRiverSites.clear();
    for (const burg of burgs) {
      if (burg.i && burg.riverPlacement && burg.riverSiteStatus?.status === "placed")
        this.reservedRiverSites.set(burg.i, [burg.x, burg.y]);
    }
    try {
      yield* this.geometrySession.prepareSteps(this.worldContext, mapSetting("distanceUnit"));
      const harbourModel = harbourModelEnabled(this.worldContext);
      for (const burg of burgs) {
        if (!burg.i || burg.lock) continue;
        delete burg.port;
        // Harbour-model frontage drops (settleHarbourPorts) belong to the previous pass.
        if (harbourModel) {
          delete burg.seaPort;
          delete burg.riverPort;
        }
      }

      this.shiftPhase = "ports";
      const candidatesByWater = this.collectPortCandidates(burgs);
      if (harbourModel) {
        // Medieval estuaries: the large town keeps the sea, a small one the river (§16.4).
        const people = [...candidatesByWater.values()]
          .flat()
          .map(c => this.provisionalPopulation(c.burg))
          .sort((a, b) => b - a);
        this.largePortPopulation = people.length ? people[Math.ceil(people.length / 3) - 1] : Infinity;
      }
      for (const candidates of candidatesByWater.values()) {
        if (!candidates.length) continue;
        const lockedLakePorts = candidates[0].waterKind === "lake" ? this.getLockedLakePorts(candidates[0].haven) : [];
        for (const candidate of this.selectPorts(candidates, lockedLakePorts, {
          byState: Boolean(options.connectStateLandmasses)
        })) {
          yield* this.promoteToPortSteps(candidate, riversById);
          yield;
        }
      }

      // Pinned coast shapes depend on the complete set of selected sea ports.
      this.shoreShapes.clear();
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
        const [x, y] = yield* this.shiftTowardsRiverBankSteps(burg.cell, riversById, [burg.x, burg.y]);
        burg.x = x;
        burg.y = y;
        yield;
      }

      this.shiftPhase = "water-access";
      updateAllBurgWaterAccess(this.worldContext.pack);
      // A river site kept from an earlier pass was reserved for that pass's radius: the town's
      // reserved radius is its footprint's, whichever pass placed it.
      if (harbourModel)
        for (const burg of burgs) {
          const footprint = burg.i && burg.riverSiteStatus?.status === "placed" && burg.riverPlacement?.footprintMeters;
          if (footprint && footprint.length === 4)
            burg.siteRadiusMeters =
              Math.hypot(footprint[1][0] - footprint[0][0], footprint[1][1] - footprint[0][1]) / 2;
        }
      // Harbour model (H3): a frontage without a quay in reach is dropped; nothing moves the town.
      if (harbourModel) {
        this.worldContext.pack.harbourSiting = settleHarbourPorts(this.worldContext, mapSetting("distanceUnit"));
        // Every town reserves Rres (§4.1): its land roads meet it at gates on that circle (H5).
        for (const burg of burgs) {
          if (!burg.i || burg.removed || (burg.siteRadiusMeters ?? 0) > 0) continue;
          const people = this.provisionalPopulation(burg);
          burg.siteRadiusMeters = reservationRadiusMeters(
            this.worldContext.pack,
            burg,
            people,
            generationRequestStore.getState().initialPopulationSaturation
          );
          burg.sitePopulation = people;
          this.gateOnlyReservations.add(burg.i);
        }
      }
      this.landmassPortBurgIds.clear();
    } finally {
      this.geometrySession = undefined;
      this.reservedRiverSites.clear();
    }
  }

  private resiteGiantWaterworksSettlements(): void {
    const { pack } = this.worldContext;
    const { burgs, cells, cultures, races, states } = pack;
    const highestSourceElevation = highestWaterSourceElevation(cells);
    if (highestSourceElevation === null || !states?.length) return;

    const culturesSet = mapSetting("culturesSet", this.worldContext);
    for (const burg of burgs) {
      if (!burg.i || burg.removed || !burg.state) continue;
      if (
        !isGiantWaterworksState({
          stateId: burg.state,
          states,
          cultures,
          races,
          culturesSet
        })
      )
        continue;
      const stateId = burg.state;
      const hasGravityRoute = hasGiantGravityWaterRouteToCell({
        cells,
        stateId,
        targetCell: burg.cell
      });
      if (cells.h[burg.cell] < highestSourceElevation && hasGravityRoute) continue;

      const targetCell = chooseLowerGiantWaterworksSite({
        cells,
        stateId,
        fromCell: burg.cell,
        highestSourceElevation,
        isSiteEligible: cell =>
          !cells.burg[cell] && hasGiantGravityWaterRouteToCell({ cells, stateId, targetCell: cell })
      });
      if (targetCell === undefined) continue;

      cells.burg[burg.cell] = 0;
      burg.cell = targetCell;
      [burg.x, burg.y] = cells.p[targetCell];
      // The old river site belongs to the abandoned cell.
      delete burg.riverPlacement;
      delete burg.riverSiteStatus;
      burg.feature = cells.f[targetCell];
      cells.burg[targetCell] = burg.i;

      if (burg.capital) {
        const state = states[burg.state] ?? states.find(candidate => candidate?.i === burg.state);
        if (state) state.center = targetCell;
      }
    }
  }

  /**
   * Elevation Unsuitable gate (docs/plan/harbor-siting.md §3.1/§5.2): a burg cell whose land-side
   * elevation exceeds HARBOR_ELEVATION_UNSUITABLE_MIN_M (>100m) has no feasible footing for a
   * formal harbor/shipyard, regardless of coastalHabitat. Below that, elevation only degrades
   * capacity (`elevationFactor`, applied in portCapacity.ts) — it never excludes the candidate.
   */
  private elevationAllowsFormalHarbor(cellId: number): boolean {
    const heightExponent = normalizeHeightExponent(mapSetting("heightExponent"));
    const { tier } = evaluateHarborElevation(this.worldContext.pack.cells.h[cellId], heightExponent);
    return tier !== "unsuitable";
  }

  private collectPortCandidates(burgs: Burg[]): Map<number, PortCandidate[]> {
    const { cells, features } = this.worldContext.pack;
    const temp = this.worldContext.grid.cells.temp;

    const byWater = new Map<number, PortCandidate[]>();
    const addCandidate = (selectionFeatureId: number, candidate: PortCandidate) => {
      if (!byWater.has(selectionFeatureId)) byWater.set(selectionFeatureId, []);
      byWater.get(selectionFeatureId)!.push(candidate);
    };

    for (const burg of burgs) {
      if (!burg.i || burg.lock) continue;
      const haven = cells.haven[burg.cell];
      const landFeature = cells.f[burg.cell];

      if (haven && !this.isRiverPortBesideSmallLake(burg.cell)) {
        const harbor = cells.harbor[burg.cell];
        if (!harbor) continue;
        const featureId = cells.f[haven];
        const feature = features[featureId];
        if (!feature || feature.cells <= 1) continue;
        if (NON_NAVIGABLE_LAKE_GROUPS.has(feature.group)) continue;
        if (temp[cells.g[burg.cell]] <= 0) continue; // frozen
        if (!this.elevationAllowsFormalHarbor(burg.cell)) continue;

        const isLake = feature.type === "lake";
        if (isLake && this.getLakePortCapacity(feature) === 0) continue;

        const portFeatureId = isLake ? this.resolveLakePortFeature(featureId) : featureId;
        // River-Port Lab burgs exist to be ports, so they skip the per-landmass representative pick.
        const preferred = (harbor && Boolean(burg.capital)) || harbor === 1 || Boolean(burg.labSiteKind);
        // A lake must compete only with settlements on that lake. Grouping an
        // outlet lake under the ocean feature used to make every lake shore a
        // preferred ocean port.
        const selectionFeatureId = isLake ? -featureId : featureId;
        addCandidate(selectionFeatureId, {
          burg,
          haven,
          portFeatureId,
          landFeature,
          waterKind: isLake ? "lake" : "sea",
          preferred
        });
      } else {
        if (!Rivers.isNavigable(burg.cell)) continue;
        const portFeatureId = Rivers.resolveDrainFeature(burg.cell);
        if (!portFeatureId) continue;
        addCandidate(portFeatureId, {
          burg,
          haven: null,
          portFeatureId,
          landFeature,
          waterKind: "river",
          preferred: true
        });
      }
    }

    return byWater;
  }

  private getLockedLakePorts(haven: number | null): Burg[] {
    if (haven === null) return [];
    const { burgs, cells } = this.worldContext.pack;
    const lakeFeatureId = cells.f[haven];
    return burgs.filter(
      burg =>
        burg.i && burg.lock && burg.port && cells.haven[burg.cell] && cells.f[cells.haven[burg.cell]] === lakeFeatureId
    );
  }

  /**
   * A state that already holds two or more sea landmasses (continent, island,
   * or isle) needs a sea port on each settled one. Rural population is assigned
   * from habitability before burg placement, and states later flood-fill across
   * water, so a fertile island can be fully owned and populated with zero
   * towns. Those holdings still need a harbour or they stay off the searoute
   * network.
   */
  ensureStateLandmassPorts(): void {
    const { pack } = this.worldContext;
    const { burgs, cells, features } = pack;
    if (!burgs?.length || !cells.i?.length || !features?.length) return;

    const holdings = new Map<string, { stateId: number; landFeatureId: number; pop: number; hasBurg: boolean }>();
    const holdingKey = (stateId: number, landFeatureId: number) => `${stateId}:${landFeatureId}`;
    const addHolding = (stateId: number, landFeatureId: number) => {
      const key = holdingKey(stateId, landFeatureId);
      const existing = holdings.get(key);
      if (existing) return existing;
      const created = { stateId, landFeatureId, pop: 0, hasBurg: false };
      holdings.set(key, created);
      return created;
    };

    for (const cellId of cells.i) {
      if (cells.h[cellId] < 20) continue;
      const stateId = cells.state[cellId];
      if (!stateId) continue;
      const landFeatureId = this.getSeaLandmassId(cells.f[cellId]);
      if (landFeatureId === null) continue;
      addHolding(stateId, landFeatureId).pop += cells.pop?.[cellId] ?? 0;
    }

    for (const burg of burgs) {
      if (!burg.i || burg.removed || !burg.state) continue;
      const landFeatureId = this.getSeaLandmassId(cells.f[burg.cell]);
      if (landFeatureId === null) continue;
      addHolding(burg.state, landFeatureId).hasBurg = true;
    }

    const landFeaturesByState = new Map<number, Set<number>>();
    for (const holding of holdings.values()) {
      if (!holding.hasBurg && holding.pop < MIN_OVERSEAS_RURAL_POP) continue;
      const owned = landFeaturesByState.get(holding.stateId);
      if (owned) owned.add(holding.landFeatureId);
      else landFeaturesByState.set(holding.stateId, new Set([holding.landFeatureId]));
    }

    for (const [stateId, landFeatures] of landFeaturesByState) {
      if (landFeatures.size < 2) continue;
      for (const landFeatureId of landFeatures) {
        if (this.stateHasSeaPortCandidate(stateId, landFeatureId)) continue;
        const cell = this.pickBestStateHarborCell(stateId, landFeatureId);
        if (cell === null) continue;
        this.addGeneratedBurg(cell, stateId);
      }
    }
  }

  private getSeaLandmassId(featureId: number): number | null {
    const feature = this.worldContext.pack.features[featureId];
    if (feature?.type !== "island" || feature.group === "lake_island") return null;
    return feature.i ?? featureId;
  }

  private isViableSeaHarborCell(cellId: number): boolean {
    const { cells, features } = this.worldContext.pack;
    const haven = cells.haven[cellId];
    if (!haven || !cells.harbor[cellId]) return false;
    const feature = features[cells.f[haven]];
    if (feature?.type !== "ocean" || feature.cells <= 1) return false;
    if (this.worldContext.grid.cells.temp[cells.g[cellId]] <= 0) return false;
    return this.elevationAllowsFormalHarbor(cellId);
  }

  private stateHasSeaPortCandidate(stateId: number, landFeatureId: number): boolean {
    const { burgs, cells } = this.worldContext.pack;
    return burgs.some(burg => {
      if (!burg.i || burg.removed || this.getPortState(burg) !== stateId) return false;
      if (cells.f[burg.cell] !== landFeatureId) return false;
      if (burg.lock && burg.port && cells.haven[burg.cell]) {
        const water = this.worldContext.pack.features[cells.f[cells.haven[burg.cell]]];
        return water?.type === "ocean";
      }
      return this.isViableSeaHarborCell(burg.cell);
    });
  }

  private pickBestStateHarborCell(stateId: number, landFeatureId: number): number | null {
    const { cells } = this.worldContext.pack;
    let best: number | null = null;
    let bestHarbor = Number.POSITIVE_INFINITY;
    let bestShore = Number.POSITIVE_INFINITY;
    let bestSuitability = Number.NEGATIVE_INFINITY;
    for (const cellId of cells.i) {
      if (cells.state[cellId] !== stateId || cells.f[cellId] !== landFeatureId) continue;
      if (cells.burg[cellId] || cells.h[cellId] < 20) continue;
      if (!this.isViableSeaHarborCell(cellId)) continue;
      const harbor = cells.harbor[cellId];
      const shore = this.distanceFromCenterToHavenEdge(cellId);
      const suitability = cells.s?.[cellId] ?? 0;
      const betterHarbor = harbor < bestHarbor;
      const closerShore = harbor === bestHarbor && shore < bestShore;
      const betterSite = harbor === bestHarbor && shore === bestShore && suitability > bestSuitability;
      const earlierCell =
        harbor === bestHarbor && shore === bestShore && suitability === bestSuitability && cellId < (best ?? cellId);
      if (betterHarbor || closerShore || betterSite || earlierCell) {
        best = cellId;
        bestHarbor = harbor;
        bestShore = shore;
        bestSuitability = suitability;
      }
    }
    return best;
  }

  private addGeneratedBurg(cell: number, stateId: number): Burg {
    const { pack } = this.worldContext;
    const { cells } = pack;
    const [x, y] = cells.p[cell];
    const burgId = pack.burgs.length;
    const culture = cells.culture[cell] || pack.states[stateId]?.culture || 0;
    const name = Names.getCulture(culture);
    const burg: Burg = {
      cell,
      x,
      y,
      i: burgId,
      state: stateId,
      culture,
      name,
      feature: cells.f[cell],
      capital: 0,
      security: 50,
      sanitation: 50,
      medicalCare: 50,
      stateHistory: [stateId]
    };
    pack.burgs.push(burg);
    cells.burg[cell] = burgId;
    this.landmassPortBurgIds.add(burgId);
    return burg;
  }

  private selectPorts(
    candidates: PortCandidate[],
    lockedLakePorts: Burg[] = [],
    options: { byState?: boolean } = {}
  ): PortCandidate[] {
    const { cells } = this.worldContext.pack;
    const rank = (candidate: PortCandidate) =>
      (candidate.burg.capital ? -1000 : 0) + (candidate.haven !== null ? cells.harbor[candidate.burg.cell] : 0);

    if (candidates[0]?.waterKind === "lake") {
      return this.selectLakePorts(candidates, lockedLakePorts, rank);
    }

    const promoted = new Set<PortCandidate>();
    for (const c of candidates) if (c.preferred) promoted.add(c);

    const groups = new Map<string, PortCandidate[]>();
    for (const c of candidates) {
      const key = options.byState ? `${c.landFeature}:${this.getPortState(c.burg)}` : String(c.landFeature);
      const group = groups.get(key);
      if (group) group.push(c);
      else groups.set(key, [c]);
    }
    for (const group of groups.values()) {
      if (group.some(c => promoted.has(c))) continue; // landmass (or state+landmass) already has a port here
      promoted.add(group.reduce((best, c) => (rank(c) < rank(best) ? c : best)));
    }

    if (promoted.size < 2) {
      const rest = candidates.filter(c => !promoted.has(c)).sort((a, b) => rank(a) - rank(b));
      for (const c of rest) {
        promoted.add(c);
        if (promoted.size >= 2) break;
      }
    }

    if (promoted.size < 2) return []; // a sea route needs two endpoints; a lone port is useless

    return [...promoted];
  }

  /**
   * Lakes get a small, distributed set of representative ports. The capacity
   * scales with the lake's share of the map (2–6), then large multi-State
   * lakes reserve one suitable port for each unrepresented shore State.
   */
  private selectLakePorts(
    candidates: PortCandidate[],
    lockedPorts: Burg[],
    rank: (candidate: PortCandidate) => number
  ): PortCandidate[] {
    const { cells, features } = this.worldContext.pack;
    const haven = candidates[0]?.haven;
    if (haven === null || haven === undefined) return [];
    const lake = features[cells.f[haven]];
    if (!lake) return [];

    const capacity = this.getLakePortCapacity(lake);
    if (capacity === 0 || candidates.length + lockedPorts.length < MIN_LAKE_PORTS) return [];
    const slots = Math.max(0, capacity - lockedPorts.length);
    if (slots === 0) return [];

    const selected: PortCandidate[] = [];
    const occupiedStates = new Set(lockedPorts.map(port => this.getPortState(port)).filter(stateId => stateId !== 0));
    const candidatesByState = new Map<number, PortCandidate[]>();
    for (const candidate of candidates) {
      const stateId = this.getPortState(candidate.burg);
      if (!stateId || occupiedStates.has(stateId)) continue;
      if (!candidatesByState.has(stateId)) candidatesByState.set(stateId, []);
      candidatesByState.get(stateId)!.push(candidate);
    }

    const stateRepresentatives = [...candidatesByState.values()]
      .map(group => group.sort((a, b) => rank(a) - rank(b))[0])
      .sort((a, b) => rank(a) - rank(b));
    for (const representative of stateRepresentatives) {
      if (selected.length >= slots) break;
      const next = this.selectSpacedLakeCandidate([representative], selected, lockedPorts, lake.area, capacity, rank);
      if (next) selected.push(next);
    }

    while (selected.length < slots) {
      const remaining = candidates.filter(candidate => !selected.includes(candidate));
      const next = this.selectSpacedLakeCandidate(remaining, selected, lockedPorts, lake.area, capacity, rank);
      if (!next) break;
      selected.push(next);
    }

    return selected;
  }

  /**
   * A burg facing a lake too small for a lake port (no lake-crossing shuttle: unloading a wagon
   * onto a boat for a one-cell hop is never worth it) may still sit on a navigable river. It is
   * then a river port, judged like any river burg, as long as that river drains to the sea or
   * to a lake big enough for ports; a river ending in the small lake itself would only connect
   * burgs across that lake, which is exactly the shuttle the small-lake rule avoids.
   */
  private isRiverPortBesideSmallLake(cellId: number): boolean {
    const { cells, features } = this.worldContext.pack;
    const lake = features[cells.f[cells.haven[cellId]]];
    if (lake?.type !== "lake") return false;
    const smallLake =
      lake.cells <= 1 || NON_NAVIGABLE_LAKE_GROUPS.has(lake.group) || this.getLakePortCapacity(lake) === 0;
    if (!smallLake || !Rivers.isNavigable(cellId)) return false;
    const drain = features[Rivers.resolveDrainFeature(cellId) ?? 0];
    return drain?.type === "ocean" || (drain?.type === "lake" && this.getLakePortCapacity(drain) > 0);
  }

  private getLakePortCapacity(lake: { cells: number }): number {
    const { cells } = this.worldContext.pack;
    return lakePortCapacity(lake, cells.i?.length ?? cells.f.length);
  }

  private getPortState(burg: Burg): number {
    return burg.state || this.worldContext.pack.cells.state?.[burg.cell] || 0;
  }

  private selectSpacedLakeCandidate(
    candidates: PortCandidate[],
    selected: PortCandidate[],
    lockedPorts: Burg[],
    lakeArea: number,
    capacity: number,
    rank: (candidate: PortCandidate) => number
  ): PortCandidate | undefined {
    if (!candidates.length) return;
    const existingPorts = [...lockedPorts, ...selected.map(candidate => candidate.burg)];
    if (!existingPorts.length) return [...candidates].sort((a, b) => rank(a) - rank(b))[0];

    const minDistanceSquared = lakeArea > 0 ? lakeArea / pow(capacity, 2) : 0;
    const distanceToNearestPort = (candidate: PortCandidate) =>
      Math.min(...existingPorts.map(port => pow(candidate.burg.x - port.x, 2) + pow(candidate.burg.y - port.y, 2)));
    const spaced = candidates.filter(candidate => distanceToNearestPort(candidate) >= minDistanceSquared);
    if (spaced.length) return [...spaced].sort((a, b) => rank(a) - rank(b))[0];

    return [...candidates].sort((a, b) => {
      const distanceDifference = distanceToNearestPort(b) - distanceToNearestPort(a);
      return distanceDifference || rank(a) - rank(b);
    })[0];
  }

  private promoteToPort(candidate: PortCandidate, riversById: Map<number, { i: number; cells: number[] }>): void {
    for (const _ of this.promoteToPortSteps(candidate, riversById)) {
      /* synchronous compatibility */
    }
  }

  private *promoteToPortSteps(
    candidate: PortCandidate,
    riversById: Map<number, { i: number; cells: number[] }>
  ): Generator<void> {
    const { burg, haven, portFeatureId } = candidate;
    burg.port = portFeatureId;
    updateBurgWaterAccess(burg, this.worldContext.pack);
    if (haven !== null && burg.i && this.landmassPortBurgIds.has(burg.i)) {
      const [x, y] = this.getCoastalBurgPosition(burg.cell, haven);
      burg.x = x;
      burg.y = y;
      return;
    }
    if (haven !== null && harbourModelEnabled(this.worldContext)) {
      const sited = this.sitedHarbourTown(burg, haven);
      if (sited) {
        [burg.x, burg.y] = sited;
        return;
      }
    }
    const [x, y] =
      haven !== null
        ? this.getCloseToEdgePoint(burg.cell, haven)
        : yield* this.shiftTowardsRiverBankSteps(burg.cell, riversById);
    burg.x = x;
    burg.y = y;
  }

  /**
   * The people a town is sited for before roads and the final population exist: the same estimate
   * the river search reserves (settlement score / 5, × 1.5 for a capital), scaled to people.
   * Harbour-model maps record it (`burg.sitePopulation`).
   */
  private provisionalPopulation(burg: Burg): number {
    const world = this.worldContext;
    const { cells } = world.pack;
    const base = cells.capacity ? this.getSettlementScore(burg.cell, cells.s?.[burg.cell] ?? 0) / 5 : 0;
    const population = (burg.population ?? base * (burg.capital ? 1.5 : 1)) * world.populationRate * world.urbanization;
    return Number.isFinite(population) ? population : 50;
  }

  /** Harbour model: a capital or an upper-third town keeps its sea port when it cannot have both. */
  private prefersSeaPort(burg: Burg): boolean {
    return Boolean(burg.capital) || this.provisionalPopulation(burg) >= this.largePortPopulation;
  }

  /** Harbour model (H3): a sea or lake harbour town sited for its reserved radius (harbourSiting). */
  private sitedHarbourTown(burg: Burg, haven: number): Point | null {
    const world = this.worldContext;
    const { pack } = world;
    const edge = this.getSharedEdgeMidpoint(burg.cell, haven);
    const metersPerMapUnit = mapUnitMeters(world.distanceScale, mapSetting("distanceUnit"));
    if (!edge || !(metersPerMapUnit > 0)) return null;
    const people = this.provisionalPopulation(burg);
    const radius = reservationRadiusMeters(
      pack,
      burg,
      people,
      generationRequestStore.getState().initialPopulationSaturation
    );
    if (this.shoreShapesFeatures !== pack.features) {
      this.shoreShapes.clear();
      this.shoreShapesFeatures = pack.features;
    }
    const sited = sitedShoreTown(world, burg.cell, haven, edge, radius, metersPerMapUnit, this.shoreShapes);
    if (!sited) return null;
    burg.siteRadiusMeters = radius;
    burg.sitePopulation = people;
    return sited.point;
  }

  /**
   * Lake ports trade locally by default. They inherit a downstream sea feature
   * only when every land leg of the outlet chain is navigable, matching the
   * water route pathfinder's ability to sail that chain.
   */
  private resolveLakePortFeature(lakeFeatureId: number): number {
    const { cells, features, rivers } = this.worldContext.pack;
    const riverById = new Map(rivers.map(river => [river.i, river]));
    const visitedLakes = new Set<number>();
    let lake = features[lakeFeatureId];

    while (lake?.type === "lake" && lake.outlet && !visitedLakes.has(lake.i)) {
      visitedLakes.add(lake.i);
      const outlet = riverById.get(lake.outlet);
      if (!outlet) return lakeFeatureId;

      for (const cellId of outlet.cells) {
        if (cellId < 0) return lakeFeatureId;
        const feature = features[cells.f[cellId]];
        if (feature?.type !== "lake" && feature?.type !== "ocean" && !Rivers.isNavigable(cellId)) {
          return lakeFeatureId;
        }
      }

      const lastCell = outlet.cells[outlet.cells.length - 1];
      if (lastCell === undefined || lastCell < 0) return lakeFeatureId;
      const receivingFeature = features[cells.f[lastCell]];
      if (!receivingFeature) return lakeFeatureId;
      if (receivingFeature.type === "ocean") return receivingFeature.i;
      if (receivingFeature.type !== "lake") return lakeFeatureId;
      if (!receivingFeature.outlet) return receivingFeature.i;
      lake = receivingFeature;
    }

    return lakeFeatureId;
  }

  /**
   * Builds a port at one already-established burg when its coast or river is
   * navigable. Unlike `shift`, this preserves every existing port assignment.
   */
  developPort(burg: Burg): boolean {
    if (!burg.i || burg.removed || burg.port) return false;
    const { cells, features } = this.worldContext.pack;
    const haven = cells.haven[burg.cell];

    if (haven && !this.isRiverPortBesideSmallLake(burg.cell)) {
      const feature = features[cells.f[haven]];
      if (!cells.harbor[burg.cell] || !feature || feature.cells <= 1 || NON_NAVIGABLE_LAKE_GROUPS.has(feature.group)) {
        return false;
      }
      if (this.worldContext.grid.cells.temp[cells.g[burg.cell]] <= 0) return false;
      if (!this.elevationAllowsFormalHarbor(burg.cell)) return false;
      if (feature.type === "lake" && this.getLakePortCapacity(feature) === 0) return false;
      if (feature.type === "lake" && this.countLakePorts(feature.i) >= this.getLakePortCapacity(feature)) return false;
      const portFeatureId = feature.type === "lake" ? this.resolveLakePortFeature(feature.i) : feature.i;
      const prior = burg.riverSiteStatus?.status === "placed" ? { ...burg } : null;
      this.promoteToPort(
        {
          burg,
          haven,
          portFeatureId,
          landFeature: cells.f[burg.cell],
          waterKind: feature.type === "lake" ? "lake" : "sea",
          preferred: cells.harbor[burg.cell] === 1
        },
        new Map(this.worldContext.pack.rivers.map(river => [river.i, river]))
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
        const session = settlementGeometrySession(this.worldContext);
        session.prepare(this.worldContext, mapSetting("distanceUnit"));
        const steps = this.resiteOnRiverBankSteps(river, [burg.x, burg.y], session);
        let step = steps.next();
        while (!step.done) step = steps.next();
        const site = step.value ?? river;
        burg.x = site.x;
        burg.y = site.y;
        burg.riverPlacement = site.riverPlacement;
        burg.riverSiteStatus = site.riverSiteStatus;
        updateBurgWaterAccess(burg, this.worldContext.pack);
      }
      return true;
    }

    if (!Rivers.isNavigable(burg.cell)) return false;
    const portFeatureId = Rivers.resolveDrainFeature(burg.cell);
    if (!portFeatureId) return false;
    this.promoteToPort(
      {
        burg,
        haven: null,
        portFeatureId,
        landFeature: cells.f[burg.cell],
        waterKind: "river",
        preferred: true
      },
      new Map(this.worldContext.pack.rivers.map(river => [river.i, river]))
    );
    return true;
  }

  private countLakePorts(lakeFeatureId: number): number {
    const { burgs, cells } = this.worldContext.pack;
    return burgs.filter(
      burg => burg.i && burg.port && cells.haven[burg.cell] && cells.f[cells.haven[burg.cell]] === lakeFeatureId
    ).length;
  }

  private getSharedEdgeMidpoint(cell1: number, cell2: number): Point | null {
    const { cells, vertices } = this.worldContext.pack;
    const commonVertices = cells.v[cell1].filter((vertex: number) =>
      vertices.c[vertex].some((c: number) => c === cell2)
    );
    if (commonVertices.length < 2) return null;
    const [x1, y1] = vertices.p[commonVertices[0]];
    const [x2, y2] = vertices.p[commonVertices[1]];
    if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) return null;
    return [(x1 + x2) / 2, (y1 + y2) / 2];
  }

  private distanceFromCenterToHavenEdge(cellId: number): number {
    const { cells } = this.worldContext.pack;
    const haven = cells.haven[cellId];
    if (!haven) return 0;
    const edge = this.getSharedEdgeMidpoint(cellId, haven);
    if (!edge) return 0;
    const [x, y] = cells.p[cellId];
    return Math.hypot(x - edge[0], y - edge[1]);
  }

  /** Drawn coast shapes per feature, built once per generation pass. */
  private readonly shoreShapes = new Map<number, FractalizedShape | null>();
  private shoreShapesFeatures?: unknown;

  /** Sit a harbour on the coast the map draws, a fixed distance inland
   * (Options → Generation → Harbour placement). */
  private drawnShorePosition(cellId: number, haven: number, edge: Point): Point | null {
    const world = this.worldContext;
    const mode = world.options.portCoastPlacement;
    if (!mode) return null; // maps generated before the option keep the legacy slide
    const metersPerMapUnit = mapUnitMeters(world.distanceScale, mapSetting("distanceUnit"));
    if (!(metersPerMapUnit > 0)) return null;
    if (mode === "pinned") return pinnedShorePortPosition(world.pack.cells.p[cellId] as Point, edge, metersPerMapUnit);
    // The module is a singleton: drop shapes from a previous map or feature set.
    if (this.shoreShapesFeatures !== world.pack.features) {
      this.shoreShapes.clear();
      this.shoreShapesFeatures = world.pack.features;
    }
    return drawnShorePortPosition(world, cellId, haven, edge, metersPerMapUnit, this.shoreShapes);
  }

  private getCloseToEdgePoint(cell1: number, cell2: number): [number, number] {
    const { cells } = this.worldContext.pack;
    const [x0, y0] = cells.p[cell1];
    const edge = this.getSharedEdgeMidpoint(cell1, cell2);
    if (!edge) return [x0, y0];
    const drawn = this.drawnShorePosition(cell1, cell2, edge);
    if (drawn) return drawn;
    return [rn(x0 + 0.95 * (edge[0] - x0), 2), rn(y0 + 0.95 * (edge[1] - y0), 2)];
  }

  /**
   * Sit the town on land, just inland of the haven edge. Used for overseas
   * harbour foundations: cell-centre is wrong on a large river cell that only
   * nicks the ocean, and the legacy 95% slide is wrong on a tiny isle.
   */
  private getCoastalBurgPosition(cellId: number, haven: number): Point {
    const { cells } = this.worldContext.pack;
    const [x0, y0] = cells.p[cellId];
    const edge = this.getSharedEdgeMidpoint(cellId, haven);
    if (!edge) return [x0, y0];
    const drawn = this.drawnShorePosition(cellId, haven, edge);
    if (drawn) return drawn;
    const dx = edge[0] - x0;
    const dy = edge[1] - y0;
    const dist = Math.hypot(dx, dy);
    if (dist <= MIN_PORT_INLAND_GAP) return [x0, y0];
    const t = (dist - MIN_PORT_INLAND_GAP) / dist;
    return [rn(x0 + t * dx, 2), rn(y0 + t * dy, 2)];
  }

  private getSettlementScore(cellId: number, legacyScore: number): number {
    const { pack, grid } = this.worldContext;
    const culture = pack.cultures[pack.cells.culture[cellId]];
    const race = getRaceById(pack.races, culture?.race);
    // Specialized ecologies retain their established terrain ranking.
    if (race?.key && race.key !== "human") return legacyScore;
    return getSettlementBaseSize(pack.cells, cellId, grid.cells.temp, grid.cells.prec, pack.features);
  }

  private *shiftTowardsRiverBankSteps(
    cellId: number,
    riversById: Map<number, { i: number; cells: number[] }>,
    origin?: Point
  ): Generator<void, Point> {
    // Also reached from port promotion; timed as bank positioning either way.
    const previous = this.shiftPhase;
    this.shiftPhase = "river-bank";
    try {
      return yield* this.riverBankSteps(cellId, riversById, origin);
    } finally {
      this.shiftPhase = previous;
    }
  }

  private *riverBankSteps(
    cellId: number,
    _riversById: Map<number, { i: number; cells: number[] }>,
    origin?: Point,
    burgOverride?: Burg,
    sessionOverride?: SettlementGeometrySession,
    /** Roads are relinked to the new site with dry-checked links afterwards (relocatedBurgRoutes). */
    relinkRoutes = false
  ): Generator<void, Point> {
    const world = this.worldContext;
    const { pack } = world;
    const { cells } = pack;
    const source = origin ?? cells.p[cellId];
    const burg = burgOverride ?? pack.burgs.find(b => b?.i && b.cell === cellId);
    const river = pack.rivers.find(r => r.i === cells.r[cellId]);
    if (!river) return source;
    const unit = mapSetting("distanceUnit");
    const session = sessionOverride ?? this.geometrySession ?? new SettlementGeometrySession();
    if (!sessionOverride && !this.geometrySession) session.prepare(world, unit);
    const prepared = session.source(river.i);
    const unresolved = (reason: string): Point => {
      if (burg) {
        delete burg.riverPlacement;
        burg.riverSiteStatus = {
          riverId: river.i,
          status: "unresolved",
          reason
        };
      }
      return source;
    };
    if (!prepared) return unresolved("invalid-source");
    if (!(prepared instanceof RegionalRiverGeometry)) return unresolved(prepared.reason);
    const scale = mapUnitMeters(world.distanceScale, unit);
    // Population is still finalized once, after roads. Reserve a deterministic local core now.
    const base = cells.capacity ? this.getSettlementScore(cellId, cells.s?.[cellId] ?? 0) / 5 : 0;
    const population =
      (burg?.population ?? base * (burg?.capital ? 1.5 : 1)) * world.populationRate * world.urbanization;
    // Reserve the town City Editor will draw (Lot occupancy guide), so the bank
    // gap is not the difference between two radius models.
    // Harbour model (H3): reserve Rres, the provisional population × HARBOUR_RESERVATION_FACTOR,
    // and keep the town's centre inside its own cell (H1).
    const harbourModel = harbourModelEnabled(world);
    const radius = harbourModel
      ? reservationRadiusMeters(
          pack,
          burg ?? ({ cell: cellId, culture: cells.culture?.[cellId] } as Burg),
          Number.isFinite(population) ? population : 50,
          generationRequestStore.getState().initialPopulationSaturation
        )
      : occupancyRadiusMeters(
          Number.isFinite(population) ? population : 50,
          burgLotOccupancy(pack, burg ?? ({ cell: cellId, culture: cells.culture?.[cellId] } as Burg)),
          burg ?? {}
        );
    const polygon = (cells.v?.[cellId] ?? []).map(v => pack.vertices.p[v]);
    if (polygon.length < 3) return unresolved("missing-terrain");
    let maxMove = Math.max(radius * 3, ...polygon.map(p => Math.hypot(p[0] - source[0], p[1] - source[1]) * scale * 2));
    if (this.shoreShapesFeatures !== pack.features) {
      this.shoreShapes.clear();
      this.shoreShapesFeatures = pack.features;
    }
    const shore = burg ? dualPortShore(world, burg, scale, radius, maxMove, this.shoreShapes) : null;
    // Search river banks near the coast, rather than overwriting coast placement
    // with the bank nearest an unrelated cell centre. Terrain checks still apply.
    let originMeters: Point = shore ? [shore.origin[0], shore.origin[1]] : [source[0] * scale, source[1] * scale];
    const otherWater: import("@/services/riverPhysicalGeometry").PhysicalWaterPolygon[] = [];
    const unresolvedBounds: import("@/services/worldRiverGeometry").RiverGeometryBounds[] = [];
    let reach = maxMove + radius * 2 + 22;
    let bounds = {
      minX: originMeters[0] - reach,
      maxX: originMeters[0] + reach,
      minY: originMeters[1] - reach,
      maxY: originMeters[1] + reach
    };
    let target = yield* session.resolveSteps(world, river, unit, bounds);
    let narrowed = false;
    // A distant folded bend must not veto a usable local bank. Re-query a
    // smaller, complete domain rather than omitting invalid water from it.
    const minimumReach = populationWindowMeters(radius) / 2 + radius * 2 + 22;
    while ("reason" in target && target.reason === "folded-banks" && reach > minimumReach) {
      reach = Math.max(minimumReach, reach / 2);
      maxMove = Math.min(maxMove, reach - radius * 2 - 22);
      bounds = {
        minX: originMeters[0] - reach,
        maxX: originMeters[0] + reach,
        minY: originMeters[1] - reach,
        maxY: originMeters[1] + reach
      };
      narrowed = true;
      target = yield* session.resolveSteps(world, river, unit, bounds);
    }
    if (!("geometry" in target)) return unresolved(target.reason);
    const insideSurvey = (p: RiverPoint, margin = 0) =>
      p[0] - margin >= bounds.minX &&
      p[0] + margin <= bounds.maxX &&
      p[1] - margin >= bounds.minY &&
      p[1] + margin <= bounds.maxY;
    const mouth = shore?.mouth(target.geometry.water.rings);
    if (mouth) originMeters = [mouth[0], mouth[1]];
    const nearby = session.rivers(bounds);
    for (const otherId of nearby) {
      if (otherId === river.i) continue;
      const other = pack.rivers.find(r => r.i === otherId)!;
      const resolved = yield* session.resolveSteps(world, other, unit, bounds);
      if ("reason" in resolved && resolved.reason === "no-local-water") continue;
      if (!("geometry" in resolved)) {
        if (!resolved.bounds) return unresolved("unresolved-other-river");
        unresolvedBounds.push(resolved.bounds);
      } else otherWater.push(resolved.geometry.water);
    }
    const terrain = session.terrain(world, bounds);
    const onMap = (p: RiverPoint) =>
      p[0] >= 0 && p[1] >= 0 && p[0] <= world.graphWidth * scale && p[1] <= world.graphHeight * scale;
    const search = {
      geometry: target.geometry,
      origin: originMeters,
      radiusMeters: radius,
      bankGapMeters: 20,
      accessWidthMeters: 2,
      maxMoveMeters: maxMove,
      maxCandidates: 128,
      otherWater,
      supports: (footprint: readonly RiverPoint[], access: readonly RiverPoint[], point: RiverPoint) => {
        if (harbourModel && cellAtPoint(world, point[0] / scale, point[1] / scale, cellId) !== cellId) return false;
        // Cells along the border reach past it; the town and its reservation stay on the map.
        if (harbourModel && ![...footprint, point].every(onMap)) return false;
        if (
          narrowed &&
          (!insideSurvey(point, populationWindowMeters(radius) / 2) ||
            ![...footprint, ...access].every(p => insideSurvey(p, 2)))
        )
          return false;
        const b = {
          minX: Math.min(...footprint.map(p => p[0])),
          minY: Math.min(...footprint.map(p => p[1])),
          maxX: Math.max(...footprint.map(p => p[0])),
          maxY: Math.max(...footprint.map(p => p[1]))
        };
        if (unresolvedBounds.some(w => w.minX <= b.maxX && w.maxX >= b.minX && w.minY <= b.maxY && w.maxY >= b.minY))
          return false;
        // City Editor exports every river in the town window as canonical water;
        // an unresolved one there would leave the town unopenable.
        const window = populationWindowMeters(radius) / 2;
        if (
          unresolvedBounds.some(
            w =>
              w.minX <= point[0] + window &&
              w.maxX >= point[0] - window &&
              w.minY <= point[1] + window &&
              w.maxY >= point[1] - window
          )
        )
          return false;
        const covering = session
          .terrain(world, b)
          .filter(t => footprintTouchesWater(footprint, { id: t.id, rings: [t.ring] }));
        // A river-mouth site is held to the drawn coast CE imports (shore.supports);
        // a coarse ocean cell under that drawn land is not water there.
        const drawnLand = shore
          ? covering.filter(t => !(cells.h[t.id] < 20 && pack.features[cells.f[t.id]]?.type === "ocean"))
          : covering;
        // Wholly on drawn land beyond the cell coast: the town's own cell stands for its terrain.
        const touched = shore && !drawnLand.length ? [{ id: cellId, ring: [] as RiverPoint[] }] : drawnLand;
        if (
          !touched.length ||
          touched.some(
            t =>
              !Number.isFinite(cells.h[t.id]) ||
              cells.h[t.id] < 20 ||
              (cells.s && cells.s[t.id] <= 0) ||
              cells.f[t.id] !== cells.f[cellId] ||
              (cells.state && cells.state[t.id] !== cells.state[cellId])
          )
        )
          return false;
        if (![...footprint, point].every(p => covering.some(t => pointInWater(p, { id: t.id, rings: [t.ring] }))))
          return false;
        if (
          !coveredByTerrainCells(
            footprint,
            covering.map(t => t.ring),
            { nonConvex: harbourModel }
          )
        )
          return false;
        const elevations = touched.map(t =>
          heightToMeters(cells.h[t.id], normalizeHeightExponent(mapSetting("heightExponent")))
        );
        // Bounded terrain proxy: relief over the core and slopes to adjacent land centres.
        if ((Math.max(...elevations) - Math.min(...elevations)) / (2 * radius) > 0.15) return false;
        const exponent = normalizeHeightExponent(mapSetting("heightExponent"));
        return touched.every(t =>
          (cells.c?.[t.id] ?? []).every(next => {
            if (cells.h[next] < 20) return true;
            const distance =
              Math.hypot(cells.p[next][0] - cells.p[t.id][0], cells.p[next][1] - cells.p[t.id][1]) * scale;
            if (!distance) return true;
            return (
              Math.abs(heightToMeters(cells.h[next], exponent) - heightToMeters(cells.h[t.id], exponent)) / distance <=
              0.15
            );
          })
        );
      }
    };
    // Harbour model (§21.3 of docs/plan/fmg-harbour-model.md): a town that finds no bank in its own
    // cell gives up the river and stands on dry land in that cell, clear of the river water by
    // Rres + the bank gap, rather than staying on the centreline. Estuary towns (a coast to keep)
    // and re-sitings of existing towns keep the old outcome.
    const inland = (reason: string): Point | null => {
      if (!harbourModel || !burg || burgOverride || shore) return null;
      const waters = [target.geometry.water, ...otherWater];
      const clearance = radius + 20;
      const square = (p: RiverPoint, half: number): RiverPoint[] => [
        [p[0] - half, p[1] - half],
        [p[0] + half, p[1] - half],
        [p[0] + half, p[1] + half],
        [p[0] - half, p[1] + half]
      ];
      const onLand = (p: RiverPoint) => {
        const cell = cellAtPoint(world, p[0] / scale, p[1] / scale, cellId);
        return cell !== null && cells.h[cell] >= 20 && cells.f[cell] === cells.f[cellId];
      };
      // A river's head is dry physically (its width rounds to 0 near the source), but City Editor
      // draws every river line in the window at least RIVER_MIN_WIDTH_M wide: a town at a spring
      // would stand on that stream. Keep clear of the drawn centrelines too (the same line the
      // site descriptor exports), not only of the physical water.
      const centrelines = [river.i, ...nearby.filter(id => id !== river.i)].flatMap(id => {
        const line = pack.rivers.find(r => r.i === id);
        if (!line?.cells?.length) return [];
        const points = line.points?.length === line.cells.length ? line.points : null;
        const meandered = cutRiverAtCoast(world, line, Rivers.addMeandering(line.cells, points));
        return meandered.slice(1).map((q, k): [RiverPoint, RiverPoint] => [
          [meandered[k][0] * scale, meandered[k][1] * scale],
          [q[0] * scale, q[1] * scale]
        ]);
      });
      const nearLine = (p: RiverPoint) =>
        centrelines.some(([a, b]) => {
          const dx = b[0] - a[0],
            dy = b[1] - a[1],
            t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
          return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]) < clearance;
        });
      const dry = (p: RiverPoint) => {
        if (cellAtPoint(world, p[0] / scale, p[1] / scale, cellId) !== cellId) return false;
        if (narrowed && !insideSurvey(p, clearance)) return false;
        const b = { minX: p[0] - clearance, maxX: p[0] + clearance, minY: p[1] - clearance, maxY: p[1] + clearance };
        if (unresolvedBounds.some(w => w.minX <= b.maxX && w.maxX >= b.minX && w.minY <= b.maxY && w.maxY >= b.minY))
          return false;
        const reserved = square(p, clearance);
        if (waters.some(w => footprintTouchesWater(reserved, w))) return false;
        if (nearLine(p)) return false;
        return square(p, radius).every(q => onMap(q) && onLand(q));
      };
      const ring = polygon.map(([x, y]) => [x * scale, y * scale] as RiverPoint);
      const minX = Math.min(...ring.map(p => p[0])),
        maxX = Math.max(...ring.map(p => p[0])),
        minY = Math.min(...ring.map(p => p[1])),
        maxY = Math.max(...ring.map(p => p[1]));
      const step = Math.max(radius, Math.max(maxX - minX, maxY - minY) / INLAND_GRID_STEPS);
      const origin: RiverPoint = [source[0] * scale, source[1] * scale];
      const candidates: RiverPoint[] = [origin];
      for (let x = minX + step / 2; x < maxX; x += step)
        for (let y = minY + step / 2; y < maxY; y += step) candidates.push([x, y]);
      const distance = (p: RiverPoint) => Math.hypot(p[0] - origin[0], p[1] - origin[1]);
      candidates.sort((a, b) => distance(a) - distance(b));
      const site = candidates.find(dry);
      if (!site) return null;
      delete burg.riverPlacement;
      burg.riverSiteStatus = { riverId: river.i, status: "inland", reason };
      return [site[0] / scale, site[1] / scale];
    };
    const existingOrigin: Point = [source[0] * scale, source[1] * scale];
    const connectionSupported = (point: RiverPoint): boolean => {
      if (
        !burgOverride ||
        relinkRoutes ||
        // Only land routes that reconnectRelocatedBurgLandRoutes links straight to
        // the new site; sea lanes and registered connections are re-engineered.
        !pack.routes.some(
          route =>
            route.group !== "searoutes" &&
            route.registeredConnectionId === undefined &&
            route.points.some(p => p[2] === cellId && Math.hypot(p[0] - source[0], p[1] - source[1]) < 1e-7)
        )
      )
        return true;
      const dx = existingOrigin[0] - point[0],
        dy = existingOrigin[1] - point[1];
      const length = Math.hypot(dx, dy);
      if (length < 1e-7) return true;
      const nx = -dy / length,
        ny = dx / length;
      const corridor: Point[] = [
        [point[0] + nx, point[1] + ny],
        [existingOrigin[0] + nx, existingOrigin[1] + ny],
        [existingOrigin[0] - nx, existingOrigin[1] - ny],
        [point[0] - nx, point[1] - ny]
      ];
      const corridorBounds = {
        minX: Math.min(...corridor.map(p => p[0])),
        maxX: Math.max(...corridor.map(p => p[0])),
        minY: Math.min(...corridor.map(p => p[1])),
        maxY: Math.max(...corridor.map(p => p[1]))
      };
      if (narrowed && !corridor.every(p => insideSurvey(p))) return false;
      return (
        !unresolvedBounds.some(
          w =>
            w.minX <= corridorBounds.maxX &&
            w.maxX >= corridorBounds.minX &&
            w.minY <= corridorBounds.maxY &&
            w.maxY >= corridorBounds.minY
        ) &&
        ![target.geometry.water, ...otherWater].some(w => footprintTouchesWater(corridor, w)) &&
        (!shore || shore.supports(corridor)) &&
        coveredByTerrainCells(
          corridor,
          terrain
            .filter(
              t =>
                cells.h[t.id] >= 20 &&
                cells.f[t.id] === cells.f[cellId] &&
                (!cells.state || cells.state[t.id] === cells.state[cellId])
            )
            .map(t => t.ring),
          { nonConvex: harbourModel }
        )
      );
    };
    const result = yield* findRiverSettlementSiteSteps({
      ...search,
      ...(shore
        ? {
            admits: (point: RiverPoint) => shore.accepts(point),
            alongStepMeters: DUAL_PORT_ALONG_STEP_METERS
          }
        : {}),
      supports: (footprint, access, point) =>
        (!shore ||
          (shore.accepts(point) &&
            shore.supports(footprint) &&
            (cells.c?.[terrain.find(t => pointInWater(point, { id: t.id, rings: [t.ring] }))?.id ?? -1] ?? []).some(
              id => cells.h[id] < 20 && pack.features[cells.f[id]]?.type === "ocean"
            ))) &&
        connectionSupported(point) &&
        search.supports(footprint, access, point)
    });
    // No jointly supported site: preserve a valid existing reservation. For a
    // new town, retain ordinary river placement rather than inventing a coast.
    if (!("site" in result)) {
      // Harbour model: an estuary town that cannot reach both waters from its own cell keeps the sea
      // when it is large (a capital or an upper-third town), else the river (§16.4). A river site
      // that still reaches the coast keeps both; only a large town away from the coast gives up the
      // river.
      const large = Boolean(shore && harbourModel && burg && !burgOverride && this.prefersSeaPort(burg));
      const reachesCoast = (point: RiverPoint) => Boolean(shore?.accepts(point));
      const seaInstead = (): Point | null => {
        const haven = cells.haven[cellId];
        const sea = burg && haven ? this.sitedHarbourTown(burg, haven) : null;
        if (!sea || !burg) return null;
        burg.riverPort = false;
        delete burg.riverPlacement;
        delete burg.riverSiteStatus;
        return sea;
      };
      // Port promotion may already have moved `source` to the coast; the town stays on its reservation.
      if (shore && burg?.riverPlacement && burg.riverSiteStatus?.status === "placed") {
        const reserved = (burg.i && !burgOverride && this.reservedRiverSites.get(burg.i)) || source;
        if (!large || burg.riverPlacement.coastConstrained || reachesCoast([reserved[0] * scale, reserved[1] * scale]))
          return reserved;
      }
      let fallback: { site: RiverSettlementSite } | { reason: string } | null = null;
      if (shore) {
        // Nearest supported bank to the coast, not to the old town position.
        fallback = yield* findRiverSettlementSiteSteps({
          ...search,
          origin: originMeters
        });
        if ("site" in fallback && (!large || reachesCoast(fallback.site.point)))
          return (
            this.adoptRiverSite(fallback.site, terrain, burg, river.i, scale, false) ?? unresolved("missing-terrain")
          );
      }
      if (large) {
        const sea = seaInstead();
        if (sea) return sea;
      }
      if (fallback && "site" in fallback)
        return (
          this.adoptRiverSite(fallback.site, terrain, burg, river.i, scale, false) ?? unresolved("missing-terrain")
        );
      return inland(result.reason) ?? unresolved(result.reason);
    }
    return this.adoptRiverSite(result.site, terrain, burg, river.i, scale, !!shore) ?? unresolved("missing-terrain");
  }

  private adoptRiverSite(
    site: RiverSettlementSite,
    terrain: { id: number; ring: RiverPoint[] }[],
    burg: Burg | undefined,
    riverId: number,
    scale: number,
    coastConstrained: boolean
  ): Point | null {
    const point: Point = [site.point[0] / scale, site.point[1] / scale];
    const physicalCellId = terrain.find(t => pointInWater(site.point, { id: t.id, rings: [t.ring] }))?.id;
    if (physicalCellId === undefined) return null;
    if (burg) {
      burg.riverPlacement = {
        riverId,
        bank: site.bank,
        ...(coastConstrained ? { coastConstrained: true } : {}),
        widthMeters: site.widthMeters,
        physicalCellId,
        bankDistanceMeters: site.bankDistanceMeters,
        geometryVersion: site.geometryVersion,
        sourceSegmentId: site.sourceSegmentId,
        sourceParameter: site.sourceParameter,
        footprintMeters: site.footprint.map(p => [p[0], p[1]]),
        accessMeters: site.access.map(p => [p[0], p[1]]),
        accessWidthMeters: 2,
        accessFootprintMeters: site.accessFootprint.map(p => [p[0], p[1]])
      };
      burg.riverSiteStatus = { riverId, status: "placed" };
      // Harbour model (H3): the reserved radius the site was searched for (half the footprint side).
      if (harbourModelEnabled(this.worldContext)) {
        const [a, b] = site.footprint;
        burg.siteRadiusMeters = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
        burg.sitePopulation = this.provisionalPopulation(burg);
      }
    }
    // Keep full precision: rounding a tested footprint would invalidate its dry reservation.
    return point;
  }

  generate(
    worldContext: WorldContext,
    viewContext: Readonly<ViewContext>,
    appServices: AppServices,
    state: WorldState,
    options: {
      deferShift?: boolean;
      geometrySession?: SettlementGeometrySession;
    } = {}
  ) {
    this.worldContext = worldContext;
    this.viewContext = viewContext;
    this.appServices = appServices;
    this.gateOnlyReservations.clear();
    const { grid } = this.worldContext;
    const { pack } = state;
    TIME && console.time("generateBurgs");
    const { cells } = pack;

    let burgs: Burg[] = [0 as unknown as Burg]; // burgs[0] is a sentinel 0, array is 1-indexed
    cells.burg = new Uint16Array(cells.i.length);
    const giantHighlandOikoumene = seedGiantHighlandOikoumene(
      this.worldContext,
      mapSetting("culturesSet", this.worldContext),
      generationRequestStore.getState().initialPopulationSaturation / 100
    );

    // The Settlement Foundation owns non-standard Burg candidates. Standard
    // maps remain the legacy adapter, including their all-suitable-cell pool.
    const preservesLegacyCandidates = this.worldContext.options.initialSettlementPattern === "standard";
    const plannedNodes = preservesLegacyCandidates ? [] : (pack.settlementFoundation?.nodes ?? []);
    const plannedNodeByCell = new Map(plannedNodes.map(node => [node.cell, node]));
    const populatedCells = cells.i.filter(
      i =>
        cells.culture[i] &&
        allowsTowns(this.worldContext, i) &&
        (plannedNodeByCell.has(i) || cells.pop[i] > 0 || (preservesLegacyCandidates && cells.s[i] > 0))
    );
    if (!populatedCells.length) {
      ERROR && console.error("There is no populated cells with culture assigned. Cannot generate states");
      pack.burgs = burgs;
      return burgs;
    }

    let burgsQuadtree = quadtree();

    const generateCapitals = () => {
      if (plannedNodes.length) {
        const capitalsNumber = getInitialPolityCapitalCount(
          pack.settlementFoundation!,
          scopedStatesNumber(grid, generationRequestStore.getState().statesNumber)
        );
        // ensureMandatoryCapitals (docs/plan/underground-realm-and-supernatural-areas.md §3.4/
        // §7.3) guarantees the Dwarf hold's "mountain" region node is a capital even when it
        // loses farthest-point/frontier-start scoring — without it, a non-standard pattern could
        // reproduce the one-cell-enclave failure the design doc warns Giant's approach risks.
        const plannedCapitals = ensureMandatoryCapitals(
          pack.settlementFoundation!,
          this.worldContext.options.initialSettlementPattern === "frontier"
            ? selectFrontierStartCapitals({
                plan: pack.settlementFoundation!,
                pack,
                count: capitalsNumber,
                startMode: normalizeFrontierStartMode(this.worldContext.options.frontierStartMode),
                realmSize: normalizeInitialPolityRealmSize(this.worldContext.options.initialPolityRealmSize),
                spacing: this.worldContext.options.frontierPolitySpacing
              })
            : selectInitialPolityCapitalNodes(pack.settlementFoundation!, cells.p, capitalsNumber)
        );
        for (const node of plannedCapitals) {
          const cell = node.cell;
          const [x, y] = cells.p[cell];
          burgs.push({ cell, x, y });
        }
        burgs.forEach((burg, burgId) => {
          if (!burgId) return;
          burg.i = burgId;
          burg.state = burgId;
          burg.culture = cells.culture[burg.cell];
          burg.name = Names.getCultureShort(worldContext, viewContext, appServices, burg.culture);
          burg.feature = cells.f[burg.cell];
          burg.capital = 1;
          cells.burg[burg.cell] = burgId;
          markUndergroundSettlementSite(burg);
        });
        return;
      }

      const randomize = (score: number) => score * (0.5 + Math.random() * 0.5);
      const score = Float32Array.from(cells.s, (value, id) => randomize(this.getSettlementScore(id, value)));
      const sorted = populatedCells.filter(id => score[id] > 0).sort((a, b) => score[b] - score[a]);

      const capitalsNumber = getCapitalsNumber();
      let spacing = (worldContext.graphWidth + worldContext.graphHeight) / 2 / capitalsNumber; // min distance between capitals

      const cultureIsLich = (cultureId: number): boolean => isLichCultureId(pack.races, pack.cultures, cultureId);

      let attempts = 0;
      for (let i = 0; burgs.length <= capitalsNumber; i++) {
        if (i >= sorted.length - 1) {
          attempts++;
          if (attempts > 15 || spacing < 1) {
            WARN && console.warn("Cannot place more capitals even with reduced spacing. Stopping placement.");
            break;
          }
          WARN && console.warn("Cannot place capitals with current spacing. Trying again with reduced spacing");
          burgsQuadtree = quadtree();
          i = -1;
          burgs = [0 as unknown as Burg];
          spacing /= 1.2;
          continue;
        }

        const cell = sorted[i];
        const cultureId = cells.culture[cell];
        const isLich = cultureIsLich(cultureId);
        const currentLichCount = isLich
          ? burgs.filter(b => b?.cell !== undefined && cultureIsLich(cells.culture[b.cell])).length
          : 0;
        const hasCultureCapital = isLich
          ? burgs.some(b => b?.cell !== undefined && cells.culture[b.cell] === cultureId)
          : false;

        if (!isLich || (!hasCultureCapital && currentLichCount < MAX_LICHES_PER_MAP)) {
          const [x, y] = cells.p[cell];

          if (burgsQuadtree.find(x, y, spacing) === undefined) {
            burgs.push({ cell, x, y });
            burgsQuadtree.add([x, y]);
          }
        }
      }

      burgs.forEach((burg, burgId) => {
        if (!burgId) return;
        burg.i = burgId;
        burg.state = burgId;
        burg.culture = cells.culture[burg.cell];
        burg.name = Names.getCultureShort(worldContext, viewContext, appServices, burg.culture);
        burg.feature = cells.f[burg.cell];
        burg.capital = 1;
        cells.burg[burg.cell] = burgId;
        markUndergroundSettlementSite(burg);
      });
    };

    // A capital cell that is a Dwarf hold's entrance (docs/plan/
    // underground-realm-and-supernatural-areas.md §2.1, §7.5) is placed on the map at its surface
    // entrance, not "underground" spatially, but the settlement itself lives below. Covers both
    // the planned-Foundation path (mountain region capital) and the `standard` legacy path (won
    // via the `cells.s` strategic-score boost in seedDwarfHoldOikoumene instead).
    const dwarfHoldEntranceCells = new Set(
      (pack.subterraneanDomains ?? []).filter(domain => domain.kind === "dwarfHold").flatMap(domain => domain.entrances)
    );
    const markUndergroundSettlementSite = (burg: Burg): void => {
      if (!dwarfHoldEntranceCells.has(burg.cell)) return;
      burg.settlementSite = "underground";
      burg.entranceCell = burg.cell;
    };

    const generateTowns = (labOnly = false) => {
      const labPicks = this.placeLabSites(burgsQuadtree);
      const lab = activeLabOptions();
      const burgsNumber =
        labOnly || (lab && !lab.fillTowns)
          ? 0
          : lab
            ? Math.max(0, getTownsNumber() - labPicks.length)
            : getTownsNumber();
      const realmCells = getStartingRealmCellSet();
      const labKindByCell = new Map(labPicks.map(pick => [pick.cell, pick.kind]));
      for (const pick of labPicks) cells.burg[pick.cell] = -1; // reserve against placeTowns
      const ordinaryCells = plannedNodes.length
        ? [...plannedNodes]
            .filter(node => !cells.burg[node.cell] && (!realmCells || realmCells.has(node.cell)))
            .sort((a, b) => b.score - a.score)
            .slice(0, burgsNumber)
            .map(node => node.cell)
        : this.placeTowns(populatedCells, burgsNumber, burgsQuadtree);
      for (const pick of labPicks) cells.burg[pick.cell] = 0;
      const placedCells = [...labPicks.map(pick => pick.cell), ...ordinaryCells];

      for (const cell of placedCells) {
        const [x, y] = cells.p[cell];
        const burgId = burgs.length;
        const culture = cells.culture[cell];
        const name = Names.getCulture(culture);
        const feature = cells.f[cell];
        burgs.push({
          cell,
          x,
          y,
          i: burgId,
          state: 0,
          culture,
          name,
          feature,
          capital: 0,
          ...(labKindByCell.has(cell) ? { labSiteKind: labKindByCell.get(cell) } : {})
        });
        cells.burg[cell] = burgId;
      }
    };

    generateCapitals();
    ensureGiantSourceCapital(giantHighlandOikoumene);
    ensureLichCapitals();
    const capitalOnly =
      isCapitalOnlyPolityRealm(this.worldContext.options.initialPolityRealmSize) && !preservesLegacyCandidates;
    // River-Port Lab sites are placed even in a capital-only realm; ordinary towns are not.
    if (!capitalOnly || activeLabOptions()) generateTowns(capitalOnly);

    for (const burg of burgs) {
      if (!burg.i) continue;
      // Civic-condition simulation has not started yet; every new settlement begins neutral.
      burg.security = 50;
      burg.sanitation = 50;
      burg.waterSecurity = 50;
      // The live simulation clock does not exist yet at this point in generation
      // (initSimulationClock() runs after core generation); the world's declared
      // starting year is the correct "founded" date for every initial Burg.
      burg.foundedYear = worldContext.options.year ?? 0;
      burg.foundedSource = "initial";
    }

    pack.burgs = burgs;
    if (!options.deferShift) this.shift({ geometrySession: options.geometrySession });

    TIME && console.timeEnd("generateBurgs");

    function getCapitalsNumber() {
      let number = generationRequestStore.getState().statesNumber;
      if (grid.scope) return capScopedCount(grid.scope, "states", number, populatedCells.length);

      if (populatedCells.length < number * 10) {
        number = Math.floor(populatedCells.length / 10);
        WARN && console.warn(`Not enough populated cells. Generating only ${number} capitals/states`);
      }

      return number;
    }

    /** Keep the highest protected source in the Giant homeland's first polity. */
    function ensureGiantSourceCapital(giant: GiantHighlandOikoumene | null): void {
      if (!giant || cells.culture[giant.sourceCell] !== giant.cultureId) return;
      if (burgs.some(burg => burg.i && burg.capital && burg.cell === giant.sourceCell)) return;
      const displaced = burgs.at(-1);
      if (!displaced?.i) return;
      burgs.pop();
      cells.burg[displaced.cell] = 0;

      const [x, y] = cells.p[giant.sourceCell];
      burgs.push({
        i: displaced.i,
        state: displaced.i,
        cell: giant.sourceCell,
        x,
        y,
        culture: giant.cultureId,
        name: Names.getCultureShort(worldContext, viewContext, appServices, giant.cultureId),
        feature: cells.f[giant.sourceCell],
        capital: 1
      });
      cells.burg[giant.sourceCell] = displaced.i;
      burgsQuadtree = quadtree(burgs.filter(burg => burg.i).map(burg => [burg.x, burg.y] as [number, number]));
    }

    /** Ensure any Lich culture has a sovereign capital (docs/plan §Lich realms). */
    function ensureLichCapitals(): void {
      if (!pack.cultures?.length) return;
      const lichCultures = pack.cultures.filter(c => {
        if (!c.i || c.removed) return false;
        return isLichCultureId(pack.races, pack.cultures, c.i);
      });

      for (const culture of lichCultures) {
        const currentLichCapitals = burgs.filter(
          b => b.i && b.capital && isLichCultureId(pack.races, pack.cultures, cells.culture[b.cell])
        ).length;
        if (currentLichCapitals >= MAX_LICHES_PER_MAP) break;
        if (burgs.some(burg => burg.i && burg.capital && cells.culture[burg.cell] === culture.i)) continue;
        const centerCell = culture.center;
        if (centerCell === undefined || centerCell < 0) continue;

        const targetCell =
          cells.culture[centerCell] === culture.i
            ? centerCell
            : (populatedCells.find(i => cells.culture[i] === culture.i) ?? centerCell);

        if (burgs.some(burg => burg.i && burg.cell === targetCell)) {
          const existing = burgs.find(burg => burg.i && burg.cell === targetCell)!;
          existing.capital = 1;
          existing.culture = culture.i;
          continue;
        }

        const displaced = burgs.at(-1);
        const burgId = displaced?.i ?? burgs.length;
        if (displaced?.i) {
          burgs.pop();
          cells.burg[displaced.cell] = 0;
        }

        const [x, y] = cells.p[targetCell];
        burgs.push({
          i: burgId,
          state: burgId,
          cell: targetCell,
          x,
          y,
          culture: culture.i,
          name: Names.getCultureShort(worldContext, viewContext, appServices, culture.i),
          feature: cells.f[targetCell],
          capital: 1
        });
        cells.burg[targetCell] = burgId;
        burgsQuadtree = quadtree(burgs.filter(burg => burg.i).map(burg => [burg.x, burg.y] as [number, number]));
      }
    }

    function getTownsNumber() {
      const manors = generationRequestStore.getState().manors;
      const isAuto = manors === 1000; // 1000 is considered as auto
      if (isAuto) return rn(populatedCells.length / 5 / pow(gridDensityCells(grid) / 10000, 0.8));

      return Math.min(manors, populatedCells.length);
    }

    function getStartingRealmCellSet(): Set<number> | null {
      if (preservesLegacyCandidates || !pack.settlementFoundation) return null;
      const realmSize = normalizeInitialPolityRealmSize(worldContext.options.initialPolityRealmSize);
      if (realmSize <= 1) return new Set();
      const capitals = burgs.filter(burg => burg.i && burg.capital);
      if (!capitals.length) return null;
      const allowedByRegion = pack.settlementFoundation.regions.map(region => new Set(region.cells));
      const cellsInRealm = new Set<number>();
      for (const capital of capitals) {
        const allowed = allowedByRegion.find(region => region.has(capital.cell));
        for (const cellId of collectStartingRealmCells(cells, capital.cell, realmSize, allowed)) {
          cellsInRealm.add(cellId);
        }
      }
      return cellsInRealm;
    }
  }

  /**
   * Quadtree-spaced candidate selection shared by whole-map generation (generateTowns) and
   * scoped regeneration (regenerateInScope). Returns up to `count` cell ids from
   * `candidateCells`, spaced apart via the same shrinking-radius algorithm, without mutating
   * pack — callers are responsible for turning the returned cells into burgs.
   */
  /** River-Port Lab (docs/plan/river-port-lab.md §4.2): forced river/sea sites, or none when off. */
  private placeLabSites(burgsQuadtree: Quadtree<[number, number]>) {
    const lab = activeLabOptions();
    if (!lab) return [];
    const { pack, graphWidth, graphHeight } = this.worldContext;
    const { cells } = pack;
    const cellSpacing = Math.sqrt((graphWidth * graphHeight) / Math.max(1, cells.i.length));
    // Any land cell, not only cultured ones: a province map's cultures cover few cells, and the lab
    // wants every river/sea relation. River sites must be navigable so the burg can be a river port.
    const candidates = Array.from(cells.i).filter(
      cell => cells.h[cell] >= 20 && !cells.burg[cell] && (!cells.r[cell] || cells.fl[cell] >= MIN_NAVIGABLE_FLUX)
    );
    if (!Array.from(cells.culture).some(Boolean)) return []; // picks take the nearest culture
    const { picks, shortfall, supply } = selectLabSites(
      { cells, features: pack.features, rivers: pack.rivers ?? [] },
      candidates,
      lab.siteQuota,
      burgsQuadtree,
      cellSpacing * 1.8,
      Math.random
    );
    pack.riverPortLab = { options: structuredClone(lab), shortfall, supply };
    for (const { cell } of picks) if (!cells.culture[cell]) cells.culture[cell] = this.nearestCulture(cell);
    return picks;
  }

  /** Culture of the nearest cultured cell (breadth-first over neighbours). */
  private nearestCulture(start: number): number {
    const { cells } = this.worldContext.pack;
    const seen = new Set([start]);
    for (let queue = [start]; queue.length; ) {
      const next: number[] = [];
      for (const cell of queue) {
        for (const neighbour of cells.c[cell]) {
          if (seen.has(neighbour)) continue;
          if (cells.culture[neighbour]) return cells.culture[neighbour];
          seen.add(neighbour);
          next.push(neighbour);
        }
      }
      queue = next;
    }
    return 0;
  }

  private placeTowns(
    candidateCells: Iterable<number>,
    count: number,
    burgsQuadtree: Quadtree<[number, number]>
  ): number[] {
    const { cells } = this.worldContext.pack;
    const sorted = Array.from(candidateCells);
    const placed: number[] = [];
    if (!count || !sorted.length) return placed;

    const randomize = (score: number) => score * gauss(1, 3, 0, 20, 3);
    const score = Float32Array.from(cells.s, (value, id) => randomize(this.getSettlementScore(id, value)));
    for (let i = sorted.length - 1; i >= 0; i--) if (score[sorted[i]] <= 0) sorted.splice(i, 1);
    sorted.sort((a, b) => score[b] - score[a]);

    let spacing = (this.worldContext.graphWidth + this.worldContext.graphHeight) / 150 / (pow(count, 0.7) / 66);

    for (let added = 0; added < count && spacing > 1; ) {
      for (let i = 0; added < count && i < sorted.length; i++) {
        const cell = sorted[i];
        if (cells.burg[cell]) continue;
        const [x, y] = cells.p[cell];

        const minSpacing = spacing * gauss(1, 0.3, 0.2, 2, 2); // randomize to make placement not uniform
        if (burgsQuadtree.find(x, y, minSpacing) !== undefined) continue; // too close to existing burg

        placed.push(cell);
        burgsQuadtree.add([x, y]);
        added++;
      }

      spacing *= 0.5;
    }

    return placed;
  }

  /**
   * Regenerates non-locked, non-capital burgs within `cellIds` (e.g. one state or province):
   * removes them, places the same number of new burgs among the scope's free populated cells,
   * and rescales the new burgs' population so the scope's total urban population is preserved.
   * Capitals are left untouched — relocating them has much larger ripple effects (diplomacy,
   * state label anchor) than a plain town.
   */
  regenerateInScope(cellIds: Iterable<number>): {
    addedBurgIds: number[];
    removedBurgIds: number[];
  } {
    const { pack } = this.worldContext;
    const { cells } = pack;
    const scope = new Set(cellIds);

    const targetBurgs = pack.burgs.filter(b => b.i && !b.removed && !b.lock && !b.capital && scope.has(b.cell));
    if (!targetBurgs.length) return { addedBurgIds: [], removedBurgIds: [] };

    const oldUrbanTotal = targetBurgs.reduce((sum, b) => sum + (b.population ?? 0), 0);
    const removedBurgIds = targetBurgs.map(b => b.i as number);
    for (const burgId of removedBurgIds) this.remove(burgId);

    const candidateCells = Array.from(scope).filter(i => cells.s[i] > 0 && cells.culture[i] && !cells.burg[i]);
    const burgsQuadtree = quadtree<[number, number]>(
      pack.burgs.filter(b => b.i && !b.removed).map(b => [b.x, b.y] as [number, number])
    );
    const placedCells = this.placeTowns(candidateCells, removedBurgIds.length, burgsQuadtree);

    const addedBurgIds = placedCells.map(cell => this.add(cells.p[cell]).burgId);

    const rawSum = addedBurgIds.reduce((sum, id) => sum + (pack.burgs[id].population ?? 0), 0);
    if (rawSum > 0) {
      const scale = oldUrbanTotal / rawSum;
      for (const id of addedBurgIds) pack.burgs[id].population = rn((pack.burgs[id].population ?? 0) * scale, 3);
    }

    return { addedBurgIds, removedBurgIds };
  }

  getType(cellId: number, port?: number) {
    const { pack } = this.worldContext;
    const { cells, features } = pack;

    if (port) return "Naval";

    const haven = cells.haven[cellId];
    if (haven !== undefined && features[cells.f[haven]].type === "lake") return "Lake";

    if (cells.h[cellId] > 60) return "Highland";

    if (cells.r[cellId] && cells.fl[cellId] >= 100) return "River";

    const biome = cells.biomeCode[cellId];
    const population = cells.pop[cellId];
    const { biomesData } = this.worldContext;
    if (!cells.burg[cellId] || population <= 5) {
      if (population < 5 && isNomadicBiome(biomesData, biome)) return "Nomadic";
      if (isForestBiome(biomesData, biome)) return "Hunting";
    }

    return "Generic";
  }

  private definePopulation(burg: Burg) {
    const { pack } = this.worldContext;
    const cellId = burg.cell;
    let population = pack.cells.s[cellId] / 5;
    const terrainCapacity = pack.cells.capacity[cellId] ?? 0;
    const localFoodCapacity = getCellSubsistenceCapacity(pack.cells, cellId);
    // Cities begin as service centres of their local rural base. Trade can raise
    // their effective capacity later, but a food-poor cell must not start dense.
    if (terrainCapacity > 0) population *= localFoodCapacity / terrainCapacity;
    if (burg.capital) population *= 1.5;
    const connectivityRate = Routes.getConnectivityRate(cellId);
    if (connectivityRate) population *= connectivityRate;
    const culture = pack.cultures[burg.culture ?? 0];
    if (getRaceById(pack.races, culture?.race)?.key === "giant") {
      // The source cell has an elevated strategic score to guarantee a Giant capital; it must
      // not turn that score into human-scale population.
      population = Math.min(population, Math.max(localFoodCapacity, 0.01));
    }
    population *= gauss(1, 1, 0.25, 4, 5); // randomize
    population += (((burg.i as number) % 100) - (cellId % 100)) / 1000; // unround
    const capacity = rn(Math.max(population, 0.01), 3);

    const initialPopulationSaturation = generationRequestStore.getState().initialPopulationSaturation / 100;
    burg.population = rn(capacity * initialPopulationSaturation, 3);
    // Group is usually assigned later in defineGroup(); apply default shares first, then
    // applyDemographics() after the group is known so fort/monastery/etc. get the right mix.
    this.applyDemographics(burg, capacity);
  }

  /**
   * Rebuild age/sex buckets from total population using the burg group's demographic profile.
   * Preserves capacity when already present; pass `capacity` on first population definition.
   */
  applyDemographics(burg: Burg, capacity?: number): void {
    const population = burg.population ?? 0;
    const resolvedCapacity = capacity ?? burg.demographics?.capacity ?? population;
    const effectiveCapacity = burg.demographics?.effectiveCapacity ?? resolvedCapacity;
    const seedCapacity = burg.demographics?.seedCapacity ?? resolvedCapacity;
    burg.demographics = buildBurgDemographics(
      population,
      resolvedCapacity,
      burg.group,
      effectiveCapacity,
      seedCapacity
    );
  }

  private defineEmblem(burg: Burg) {
    const { pack } = this.worldContext;
    burg.type = this.getType(burg.cell, burg.port);

    const state = pack.states[burg.state as number];
    const stateCOA = state.coa;

    let kinship = 0.25;
    if (burg.capital) kinship += 0.1;
    else if (burg.port) kinship -= 0.1;
    if (burg.culture !== state.culture) kinship -= 0.25;

    const type = burg.capital && P(0.2) ? "Capital" : burg.type === "Generic" ? "City" : burg.type;
    burg.coa = COA.generate(stateCOA, kinship, null, type);
    burg.coa.shield = COA.getShield(burg.culture!, burg.state!);
  }

  /**
   * Precomputes the data needed to score how strategically important a burg's
   * location is: hostile-border proximity (from Relations History) and
   * agricultural potential ("breadbasket") derived from cell habitability
   * (`cells.s`), which is available long before the optional Economy
   * extension ever runs — see AGENTS.md §7 on not depending on extensions.
   */
  private computeStrategicContext(pack: WorldContext["pack"], currentYear: number): StrategicContext {
    const { cells } = pack;
    const frontiers = analyzeFrontiers(pack, currentYear);
    const contestedBurgs = getChronicleContestedBurgs(pack);

    const populatedScores = Array.from(cells.i)
      .filter(i => cells.pop[i] > 0)
      .map(i => cells.s[i]);
    const meanS = mean(populatedScores) ?? 0;
    const maxS = d3max(populatedScores) ?? 0;

    return { frontiers, contestedBurgs, meanS, maxS };
  }

  /** Combined [0, 1] bonus applied on top of the population-based citadel roll. */
  private getStrategicCitadelBonus(burg: Burg, context: StrategicContext): number {
    const { frontiers, contestedBurgs, meanS, maxS } = context;

    let frontierBonus = 0;
    if (contestedBurgs.has(burg.i ?? -1)) {
      frontierBonus = 1;
    } else {
      const segments = frontiers.get(burg.state ?? 0);
      const segment = segments?.find(s => s.cells.includes(burg.cell));
      if (segment) frontierBonus = minmax(segment.threatWeight, 0, 1);
    }

    const breadbasketBonus = normalizeHabitability(this.worldContext.pack.cells.s[burg.cell], meanS, maxS);

    return minmax(frontierBonus + breadbasketBonus, 0, 1);
  }

  private defineFeatures(burg: Burg, strategicContext: StrategicContext) {
    const { pack } = this.worldContext;
    const pop = burg.population as number;
    const baseCitadel = Boolean(burg.capital || (pop > 50 && P(0.75)) || (pop > 15 && P(0.5)) || P(0.1));
    const strategicBonus = this.getStrategicCitadelBonus(burg, strategicContext) * MAX_STRATEGIC_CITADEL_BONUS;
    burg.citadel = Number(baseCitadel || (strategicBonus > 0 && P(strategicBonus)));
    burg.plaza = Number(
      Routes.isCrossroad(burg.cell) || (Routes.hasRoad(burg.cell) && P(0.7)) || pop > 20 || (pop > 10 && P(0.8))
    );
    burg.walls = Number(burg.capital || pop > 30 || (pop > 20 && P(0.75)) || (pop > 10 && P(0.5)) || P(0.1));
    burg.shanty = Number(pop > 60 || (pop > 40 && P(0.75)) || (pop > 20 && burg.walls && P(0.4)));
    const religion = pack.cells.religion[burg.cell] as number;
    const theocracy = pack.states[burg.state as number].form === "Theocracy";
    // A Christian town always has its church, however small (CE sizes it by the population). The rolls come first,
    // so the random sequence of the other features is unchanged.
    burg.temple = Number(
      (religion && theocracy && P(0.5)) ||
        pop > 50 ||
        (pop > 35 && P(0.75)) ||
        (pop > 20 && P(0.5)) ||
        this.isChristianBurg(burg)
    );
  }

  /** The burg's faith (its religion, or its culture's church) is one of the Christian realms'. */
  private isChristianBurg(burg: Burg) {
    const { pack, options } = this.worldContext;
    const culture = pack.cultures?.[burg.culture ?? pack.cells.culture?.[burg.cell] ?? 0];
    if (!culture?.i) return false;
    const religion = pack.religions?.[pack.cells.religion?.[burg.cell] ?? 0];
    return CHRISTIAN_FAITHS.has(getReligionFaith(religion, pack.cultures, worldTraditionPeriod(options), culture));
  }

  getDefaultGroups() {
    return [
      {
        name: "capital",
        active: true,
        order: 9,
        features: { capital: true },
        preview: "watabou-city"
      },
      {
        name: "city",
        active: true,
        order: 8,
        percentile: 90,
        min: 5,
        preview: "watabou-city"
      },
      {
        name: "fort",
        active: true,
        features: { citadel: true, walls: false, plaza: false, port: false },
        order: 6,
        max: 1
      },
      {
        name: "monastery",
        active: true,
        features: { temple: true, walls: false, plaza: false, port: false },
        order: 5,
        max: 0.8
      },
      {
        name: "caravanserai",
        active: true,
        features: { port: false, plaza: true },
        order: 4,
        max: 0.8,
        biomeTags: ["desert", "nomadic", "scrub"]
      },
      {
        name: "trading_post",
        active: true,
        order: 3,
        features: { plaza: true },
        max: 0.8,
        biomeTags: ["forest", "wetland", "cold", "mountain"]
      },
      {
        name: MINING_TOWN_GROUP,
        active: true,
        order: 3,
        explicitOnly: true
      },
      {
        name: "village",
        active: true,
        order: 2,
        minZoom: 9.5,
        min: 0.1,
        max: 2,
        preview: "watabou-village"
      },
      {
        name: "hamlet",
        active: true,
        order: 1,
        features: { plaza: false },
        max: 0.1,
        preview: "watabou-village"
      },
      {
        name: "town",
        active: true,
        order: 7,
        isDefault: true,
        preview: "watabou-city"
      }
    ];
  }

  defineGroup(burg: Burg, populations: number[]) {
    const { options, pack } = this.worldContext;
    if (burg.group) {
      // locked burgs, and burgs of a group only given on purpose: don't change group if it still exists
      const group = options.burgs.groups.find(g => g.name === burg.group);
      if (group && (burg.lock || group.explicitOnly)) return;
    }

    const defaultGroup = options.burgs.groups.find(g => g.isDefault);
    if (!defaultGroup) {
      ERROR && console.error("No default group defined");
      return;
    }
    burg.group = defaultGroup.name;

    for (const group of options.burgs.groups) {
      if (!group.active || group.explicitOnly) continue;

      if (group.min) {
        const isFit = (burg.population as number) >= group.min;
        if (!isFit) continue;
      }

      if (group.max) {
        const isFit = (burg.population as number) <= group.max;
        if (!isFit) continue;
      }

      if (group.features) {
        const isFit = Object.entries(group.features as Record<string, boolean>).every(
          ([feature, value]) => Boolean(burg[feature as keyof Burg]) === value
        );
        if (!isFit) continue;
      }

      if (group.biomes) {
        const isFit = group.biomes.includes(pack.cells.biomeCode[burg.cell]);
        if (!isFit) continue;
      }

      if (group.biomeTags?.length) {
        const code = pack.cells.biomeCode[burg.cell];
        const tags = this.worldContext.biomesData.tags?.[code] ?? [];
        const isFit = group.biomeTags.some(t => tags.includes(t as (typeof tags)[number]));
        if (!isFit) continue;
      }

      if (group.percentile) {
        const index = populations.indexOf(burg.population as number);
        const isFit = index >= Math.floor((populations.length * group.percentile) / 100);
        if (!isFit) continue;
      }

      burg.group = group.name; // apply fitting group
      return;
    }
  }

  specify(worldContext: WorldContext, viewContext: Readonly<ViewContext>, appServices: AppServices, state: WorldState) {
    this.worldContext = worldContext;
    this.viewContext = viewContext;
    this.appServices = appServices;
    const { pack, options } = state;
    TIME && console.time("specifyBurgs");

    const strategicContext = this.computeStrategicContext(pack, options.year ?? 0);

    // A region with its own town sizes needs every town's people before their features are drawn.
    const fitsTowns = getEarthRegionPeople(worldContext) !== undefined;
    if (fitsTowns) {
      for (const burg of pack.burgs) if (burg.i && !burg.removed && !burg.lock) this.definePopulation(burg);
      fitTownsToRegionPeople(worldContext, (burg, factor) => {
        burg.population = rn((burg.population ?? 0) * factor, 3);
        const capacity = rn((burg.demographics?.capacity ?? 0) * factor, 3);
        delete burg.demographics;
        this.applyDemographics(burg, capacity);
      });
    }

    pack.burgs.forEach(burg => {
      if (!burg.i || burg.removed || burg.lock) return;
      if (!fitsTowns) this.definePopulation(burg);
      this.defineEmblem(burg);
      this.defineFeatures(burg, strategicContext);
    });

    const populations = pack.burgs
      .filter(b => b.i && !b.removed)
      .map(b => b.population as number)
      .sort((a: number, b: number) => a - b); // ascending

    pack.burgs.forEach(burg => {
      if (!burg.i || burg.removed) return;
      this.defineGroup(burg, populations);
      // Re-apply after group so fort / monastery / etc. get specialised age/sex shares.
      if (!burg.lock) this.applyDemographics(burg);
    });

    TIME && console.timeEnd("specifyBurgs");
  }

  private createWatabouCityLinks(burg: Burg) {
    const { pack, seed, populationRate, urbanization } = this.worldContext;
    const cells = pack.cells;
    const { i, name, population: burgPopulation, cell } = burg;
    const burgSeed = String(burg.MFCG ?? seed + String(burg.i).padStart(4, "0"));

    const sizeRaw = 2.13 * pow((burgPopulation! * populationRate) / worldContext.urbanDensity, 0.385);
    const size = minmax(Math.ceil(sizeRaw), 6, 100);
    const population = rn(burgPopulation! * populationRate * urbanization);

    const river = cells.r[cell] ? 1 : 0;
    const coast = Number((burg.port || 0) > 0);
    const sea = (() => {
      if (!coast || !cells.haven[cell]) return null;

      // calculate see direction: 0 = east, 0.5 = north, 1 = west, 1.5 = south
      const [x1, y1] = cells.p[cell];
      const [x2, y2] = cells.p[cells.haven[cell]];
      const deg = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;

      if (deg <= 0) return rn(normalize(Math.abs(deg), 0, 180), 2);
      return rn(2 - normalize(deg, 0, 180), 2);
    })();

    const biomeCode = cells.biomeCode[cell];
    const farms = +(
      isArableBiome(this.worldContext.biomesData, biomeCode) ||
      (river && isNomadicBiome(this.worldContext.biomesData, biomeCode))
    );

    const citadel = +(burg.citadel as number);
    const urban_castle = +(citadel && each(2)(i as number));

    const hub = Routes.isCrossroad(cell);
    const walls = +(burg.walls as number);
    const plaza = +(burg.plaza as number);
    const temple = +(burg.temple as number);
    const shantytown = +(burg.shanty as number);

    // pass the real number of land-route legs as the gate count; -1 lets watabou decide
    const gates = countBurgRoadLegs(burg) || -1;

    const style = "natural";

    const url = new URL("https://watabou.github.io/city-generator/");
    url.search = new URLSearchParams({
      name: name || "",
      population: population.toString(),
      size: size.toString(),
      seed: burgSeed,
      river: river.toString(),
      coast: coast.toString(),
      farms: farms.toString(),
      citadel: citadel.toString(),
      urban_castle: urban_castle.toString(),
      hub: hub.toString(),
      plaza: plaza.toString(),
      temple: temple.toString(),
      walls: walls.toString(),
      shantytown: shantytown.toString(),
      gates: gates.toString(),
      style
    }).toString();
    if (sea) url.searchParams.append("sea", sea.toString());

    const link = url.toString();
    return { link, preview: `${link}&preview=1` };
  }

  private createWatabouVillageLinks(burg: Burg) {
    const { pack, seed, populationRate, urbanization, grid } = this.worldContext;
    const { cells, features } = pack;
    const { i, population, cell } = burg;

    const burgSeed = seed + String(i).padStart(4, "0");
    const pop = rn(population! * populationRate * urbanization);
    const tags = [];

    if (cells.r[cell] && cells.haven[cell]) tags.push("estuary");
    else if (cells.haven[cell] && features[cells.f[cell]].cells === 1) tags.push("island,district");
    else if (burg.port) tags.push("coast");
    else if (cells.conf[cell]) tags.push("confluence");
    else if (cells.r[cell]) tags.push("river");
    else if (pop < 200 && each(4)(cell)) tags.push("pond");

    const connectivityRate = Routes.getConnectivityRate(cell);
    tags.push(connectivityRate > 1 ? "highway" : connectivityRate === 1 ? "dead end" : "isolated");

    const biome = cells.biomeCode[cell];
    const { biomesData } = this.worldContext;
    const arableHere = isArableBiome(biomesData, biome) || (cells.r[cell] && isNomadicBiome(biomesData, biome));
    if (!arableHere) tags.push("uncultivated");
    else if (each(6)(cell)) tags.push("farmland");

    const temp = grid.cells.temp[cells.g[cell]];
    if (temp <= 0 || temp > 28 || (temp > 25 && each(3)(cell))) tags.push("no orchards");

    if (!burg.plaza) tags.push("no square");
    if (burg.walls) tags.push("palisade");

    if (pop < 100) tags.push("sparse");
    else if (pop > 300) tags.push("dense");

    const width = (() => {
      if (pop > 1500) return 1600;
      if (pop > 1000) return 1400;
      if (pop > 500) return 1000;
      if (pop > 200) return 800;
      if (pop > 100) return 600;
      return 400;
    })();
    const height = rn(width / 2.05);

    const style = (() => {
      if (isDesertBiome(biomesData, biome)) return "sand";
      if (temp <= 5 || isColdBiome(biomesData, biome) || isSnowBiome(biomesData, biome)) return "snow";
      return "default";
    })();

    const url = new URL("https://watabou.github.io/village-generator/");
    url.search = new URLSearchParams({
      pop: pop.toString(),
      name: burg.name || "",
      seed: burgSeed,
      width: width.toString(),
      height: height.toString(),
      style,
      tags: tags.join(",")
    }).toString();

    const link = url.toString();
    return { link, preview: `${link}&preview=1` };
  }

  private createWatabouDwellingLinks(burg: Burg) {
    const { seed, populationRate, urbanization } = this.worldContext;
    const burgSeed = seed + String(burg.i).padStart(4, "0");
    const pop = rn(burg.population! * populationRate * urbanization);

    const tags = (() => {
      if (pop > 200) return ["large", "tall"];
      if (pop > 100) return ["large"];
      if (pop > 50) return ["tall"];
      if (pop > 20) return ["low"];
      return ["small"];
    })();

    const url = new URL("https://watabou.github.io/dwellings/");
    url.search = new URLSearchParams({
      pop: pop.toString(),
      name: "",
      seed: burgSeed,
      tags: tags.join(",")
    }).toString();

    const link = url.toString();
    return { link, preview: `${link}&preview=1` };
  }

  getPreview(burg: Burg): { link: string | null; preview: string | null } {
    const { options } = this.worldContext;
    const previewGeneratorsMap: Record<string, (burg: Burg) => { link: string | null; preview: string | null }> = {
      "watabou-city": (burg: Burg) => this.createWatabouCityLinks(burg),
      "watabou-village": (burg: Burg) => this.createWatabouVillageLinks(burg),
      "watabou-dwelling": (burg: Burg) => this.createWatabouDwellingLinks(burg)
    };
    if (burg.link) return { link: burg.link, preview: burg.link };

    const group = options.burgs.groups.find(g => g.name === burg.group);
    if (!group?.preview || !previewGeneratorsMap[group.preview]) return { link: null, preview: null };

    return previewGeneratorsMap[group.preview](burg);
  }

  add(
    [x, y]: [number, number],
    addOptions: {
      routeStateId?: number;
      allowExternalRouteFallback?: boolean;
      developPort?: boolean;
      /**
       * False when the burg's cell is already on the route network: the road search would only lay a duplicate
       * leg to the next cell of the road it stands on (a mining town on its mine's supply trail). Default true.
       */
      connectRoute?: boolean;
    } = {}
  ): { burgId: number; newRoute?: Route } {
    const { pack, options } = this.worldContext;
    const { cells } = pack;

    const burgId = pack.burgs.length;
    const cellId = findCell(x, y);
    const culture = cells.culture[cellId as number];
    const name = Names.getCulture(culture);
    const state = cells.state[cellId as number];
    const feature = cells.f[cellId as number];

    const burg: Burg = {
      cell: cellId as number,
      x,
      y,
      i: burgId,
      state,
      culture,
      name,
      feature,
      capital: 0,
      port: 0,
      security: 50,
      sanitation: 50,
      medicalCare: 50,
      // Every post-generation Burg (frontier incorporation's overseas beachheads,
      // rural settlement promotion, interactive placement) is founded at whatever
      // year the live simulation clock currently reads.
      foundedSource: "observed",
      foundedYear: simulationContext.currentYear
    };
    this.definePopulation(burg);
    this.defineEmblem(burg);
    simulationView.burgAdded(burgId, burg.coa as Emblem, x, y);
    this.defineFeatures(burg, this.computeStrategicContext(pack, options.year ?? 0));

    const populations = pack.burgs
      .filter(b => b.i && !b.removed)
      .map(b => b.population as number)
      .sort((a: number, b: number) => a - b); // ascending
    this.defineGroup(burg, populations);
    this.applyDemographics(burg);

    pack.burgs.push(burg);
    // Interactive and simulation-created burgs arrive after the generation
    // pipeline has bound existing burgs, so project this one immediately.
    if (this.worldContext === worldContext) bindSimulationBurg(burg, burgId, simulationContext);
    cells.burg[cellId as number] = burgId;

    if (addOptions.developPort) this.developPort(burg);
    updateBurgWaterAccess(burg, pack);

    // A new Burg joins the existing network immediately. Frontier outposts and
    // rural settlements do not call this method, so they stay route-free.
    const connectRoute = addOptions.connectRoute !== false;
    const seaRoute =
      addOptions.routeStateId === undefined || !burg.port
        ? undefined
        : Routes.connectPort(cellId as number, addOptions.routeStateId);
    const stateRoute =
      !connectRoute || seaRoute || Routes.hasSeaRoute(cellId as number) || addOptions.routeStateId === undefined
        ? undefined
        : Routes.connectFrontier(cellId as number, addOptions.routeStateId);
    const newRoute =
      seaRoute ??
      stateRoute ??
      (connectRoute && (addOptions.routeStateId === undefined || addOptions.allowExternalRouteFallback)
        ? Routes.connect(cellId as number)
        : undefined);
    // A river-only port also charts its lane downstream, beside its land road.
    if (!seaRoute && burg.port && !pack.cells.haven[cellId as number]) Routes.connectRiverPort(cellId as number);

    return { burgId, newRoute };
  }

  /**
   * Adds a default group to the map's groups when the map has none of that name (a map saved before the group
   * existed, or whose groups were edited). Returns false when the defaults have no such group.
   */
  ensureDefaultGroup(name: string): boolean {
    const { options } = this.worldContext;
    if (options.burgs.groups.some(group => group.name === name)) return true;
    const group = this.getDefaultGroups().find(candidate => candidate.name === name);
    if (!group) return false;
    options.burgs.groups.push(structuredClone(group));
    return true;
  }

  changeGroup(burg: Burg, group?: string | null) {
    const { pack } = this.worldContext;
    if (group) {
      burg.group = group;
      // Explicit group assignment (e.g. burg editor): rebuild age/sex from the new profile.
      // Auto reassignment paths omit `group` so simulated demographics stay intact.
      this.applyDemographics(burg);
    } else {
      const validBurgs = pack.burgs.filter(b => b.i && !b.removed);
      const populations = validBurgs.map(b => b.population as number).sort((a, b) => a - b);
      this.defineGroup(burg, populations);
    }
  }

  remove(burgId: number) {
    const { pack, notes } = this.worldContext;
    const burg = pack.burgs[burgId];
    if (!burg)
      return simulationView.tip(
        { key: "messages.burgsGenerator.burgNotFound", values: { id: burgId } },
        false,
        "error"
      );

    pack.cells.burg[burg.cell] = 0;
    burg.removed = true;

    const noteId = notes.findIndex(note => note.id === `burg${burgId}`);
    if (noteId !== -1) notes.splice(noteId, 1);

    if (burg.coa) {
      delete burg.coa;
    }

    simulationView.burgRemoved(burg.i!);
  }
}
export const Burgs = new BurgModule();
