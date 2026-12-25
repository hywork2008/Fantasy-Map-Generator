import type { AppServices } from "@/context/appServices";
import { appServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { worldContext } from "@/context/worldContext";
import type { SettlementGeometrySession } from "@/services/settlementGeometrySession";
import type { Burg, Route } from "@/types/models";
import type { WorldState } from "@/types/WorldState";
import type { FractalizedShape } from "@/utils/coastlineFractal";
import { TIME } from "@/utils/debug";
import { yieldToEventLoop } from "@/utils/yieldToEventLoop";
import { type AddBurgOptions, addBurg, regenerateInScope, removeBurg } from "./burgs/burgEdits";
import { getBurgType } from "./burgs/burgEmblem";
import { changeGroup, defineGroup, ensureDefaultGroup, getDefaultGroups } from "./burgs/burgGroups";
import { applyDemographics } from "./burgs/burgPopulation";
import { getBurgPreview } from "./burgs/burgPreview";
import { foundInitialBurgs } from "./burgs/foundInitialBurgs";
import type { PlacementWork } from "./burgs/placementWork";
import { developPort } from "./burgs/portPromotion";
import {
  dualPortPlacementSteps,
  isStrandedOnRiver,
  resiteOnRiverBankSteps,
  resiteRiverBurgs
} from "./burgs/riverTownResiting";
import { type BurgShiftOptions, shiftSteps } from "./burgs/shiftSteps";
import { specifyBurgs } from "./burgs/specifyBurgs";
import { ensureStateLandmassPorts } from "./burgs/stateLandmassPorts";
import { measureGenerationStep } from "./generationProfiler";
import type { Point } from "./voronoi";

export type { BurgShiftOptions } from "./burgs/shiftSteps";

/** The towns of the world map. The parts are in `burgs/`; this keeps their order and the state of a placement pass. */
class BurgModule implements PlacementWork {
  worldContext: WorldContext = worldContext;
  // Set by generate(); the simulation core never imports the live view context (S1).
  viewContext?: Readonly<ViewContext>;
  appServices: AppServices = appServices;
  readonly landmassPortBurgIds = new Set<number>();
  geometrySession?: SettlementGeometrySession;
  shiftPhase = "prepare";
  largePortPopulation = Infinity;
  readonly reservedRiverSites = new Map<number, Point>();
  readonly gateOnlyReservations = new Set<number>();
  readonly shoreShapes = new Map<number, FractalizedShape | null>();
  shoreShapesFeatures?: unknown;

  /** Founds the towns of a new map: capitals, then the other towns, then their exact places unless deferred. */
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
    TIME && console.time("generateBurgs");
    const withoutTowns = foundInitialBurgs(worldContext, viewContext, appServices, state.pack);
    if (withoutTowns) return withoutTowns;
    if (!options.deferShift) this.shift({ geometrySession: options.geometrySession });

    TIME && console.timeEnd("generateBurgs");
  }

  // Assign port feature ids to burgs and position them appropriately
  shift(options: BurgShiftOptions = {}) {
    for (const _ of shiftSteps(this, options)) {
      /* synchronous compatibility entry */
    }
  }

  async shiftAsync(options: BurgShiftOptions = {}): Promise<void> {
    const pack = this.worldContext.pack;
    const steps = shiftSteps(this, options);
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

  specify(worldContext: WorldContext, viewContext: Readonly<ViewContext>, appServices: AppServices, state: WorldState) {
    this.worldContext = worldContext;
    this.viewContext = viewContext;
    this.appServices = appServices;
    specifyBurgs(worldContext, state);
  }

  /** Re-run river-bank placement for loaded burgs whose river geometry was repaired. Returns moved burg ids. */
  resiteRiverBurgs(burgIds: Iterable<number>): number[] {
    return resiteRiverBurgs(this, burgIds);
  }

  /** Detached proposals: loading/editing can cancel a yielded search without live writes. */
  dualPortPlacementSteps(burg: Readonly<Burg>, session: SettlementGeometrySession): Generator<void, Burg | null> {
    return dualPortPlacementSteps(this, burg, session);
  }

  /** Dry bank site nearest `origin` (map units) on the town's own river. Null keeps the town. */
  resiteOnRiverBankSteps(
    burg: Readonly<Burg>,
    origin: Point,
    session: SettlementGeometrySession
  ): Generator<void, Burg | null> {
    return resiteOnRiverBankSteps(this, burg, origin, session);
  }

  /** Whether a coast promotion moved a placed river town onto the river's own water. */
  isStrandedOnRiver(burg: Readonly<Burg>, session: SettlementGeometrySession, unit: string): boolean {
    return isStrandedOnRiver(this.worldContext, burg, session, unit);
  }

  ensureStateLandmassPorts(): void {
    ensureStateLandmassPorts(this);
  }

  /** Builds a port at one established burg; keeps every other port. False when it has no usable water. */
  developPort(burg: Burg): boolean {
    return developPort(this, burg);
  }

  add(point: [number, number], options: AddBurgOptions = {}): { burgId: number; newRoute?: Route } {
    return addBurg(this, point, options);
  }

  remove(burgId: number) {
    return removeBurg(this.worldContext, burgId);
  }

  /** Founds the unlocked towns of the cells anew; keeps their number and their people. Capitals stay. */
  regenerateInScope(cellIds: Iterable<number>): { addedBurgIds: number[]; removedBurgIds: number[] } {
    return regenerateInScope(this, cellIds);
  }

  getType(cellId: number, port?: number) {
    return getBurgType(this.worldContext, cellId, port);
  }

  applyDemographics(burg: Burg, capacity?: number): void {
    applyDemographics(burg, capacity);
  }

  getDefaultGroups() {
    return getDefaultGroups();
  }

  defineGroup(burg: Burg, populations: number[]) {
    defineGroup(this.worldContext, burg, populations);
  }

  ensureDefaultGroup(name: string): boolean {
    return ensureDefaultGroup(this.worldContext, name);
  }

  changeGroup(burg: Burg, group?: string | null) {
    changeGroup(this.worldContext, burg, group);
  }

  getPreview(burg: Burg): { link: string | null; preview: string | null } {
    return getBurgPreview(this.worldContext, burg);
  }
}
export const Burgs = new BurgModule();
