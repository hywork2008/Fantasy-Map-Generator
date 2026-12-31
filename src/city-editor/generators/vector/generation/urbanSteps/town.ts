import { isDetachedFabricHouse } from "@/city-editor/generators/vector/editing/fabricHouses";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { vectorCastleGlacis } from "@/city-editor/generators/vector/generation/castleGlacis";
import { deriveVectorBlocks } from "@/city-editor/generators/vector/generation/landBlocks";
import { vectorTownBounds } from "@/city-editor/generators/vector/generation/mapCrop";
import { VILLAGE_CORE_SHARE, villageReachMeters } from "@/city-editor/generators/vector/generation/villagePlan";
import { indexedContains } from "@/city-editor/generators/vector/geometry/regions";
import { isVillageFabric } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorFabricDetachedLine } from "@/city-editor/types/vector/fabric";
import type { VectorBlock, VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorUrbanReport, VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { urbanDomain } from "./domain";
import type { UrbanProgramme } from "./programme";
import type { VectorUrbanContinuation, VectorUrbanRun } from "./run";
import type { UrbanSource } from "./source";

/** Where the town ends, and its core. */
export interface TownGround {
  /** The town's walls; none in an open town. */
  walls: VectorPolygon[];
  /** Inside the wall, or on an open town's own land. */
  inside: (p: Point) => boolean;
  /** Inside the wall or an open town's core. */
  core: (p: Point) => boolean;
  /** The core of the town plan of an open town in uneven blocks. */
  planCore?: VectorPolygon[];
  /** An open town whose own edge stands for a wall. */
  ownEdge: boolean;
  /** Inside the town for the works laid beyond it; undefined where they find its bounds themselves. */
  pastEdge?: (p: Point) => boolean;
  /** How far the site reaches from its centre. */
  radius: number;
  /** How far a roadside village's core reaches: as the plan expects its roads to run, then as they were laid. */
  villageCoreMeters: number;
}

/** A town under construction: what every step of a run reads and adds to. */
export interface UrbanTown {
  doc: VectorCityDocument;
  source: UrbanSource;
  settings: VectorUrbanSettings;
  continuation?: VectorUrbanContinuation;
  run?: VectorUrbanRun;
  programme: UrbanProgramme;
  /** The town's land; `doc.site.domain` until the town is finished. */
  domain: VectorPolygon[];
  ground: TownGround;
  /** A roadside village on burgage plots. */
  villageFabric: boolean;
  /** Laid out in CE street blocks, not by straight lanes. */
  organicMode: boolean;
  /** Land the streets and lots keep off. */
  protectedRegions: VectorPolygon[];
  /** Fabric lines the user moved to paths, by district or street block id. */
  detachedLines: Record<string, VectorFabricDetachedLine[]>;
  /** The roads the user made of the plan's own lines, while the plan still draws those lines. */
  ownLines: Set<string>;
  ownedPaths: string[];
  ownedPlacements: string[];
  unplacedFacilities: VectorUrbanReport["unplacedFacilities"];
  reasons: string[];
}

function townGround(
  { doc, site }: UrbanSource,
  { required }: UrbanProgramme,
  { villageFabric, facilityTown }: { villageFabric: boolean; facilityTown: boolean }
): TownGround {
  const { walls, inside } = vectorTownBounds(doc, site),
    radius = Math.max(
      ...(site.edge ?? site.domain)
        .flatMap(p => p.outer)
        .map(p => Math.hypot(p[0] - site.center[0], p[1] - site.center[1]))
    ),
    planCore = !walls.length && doc.context.townPlan?.core?.length ? doc.context.townPlan.core : undefined,
    inPlanCore = planCore && indexedContains(planCore),
    // A town in uneven blocks lays its works beside its roads as one with a wall does: its edge stands for the wall.
    ownEdge = !!planCore && facilityTown;
  const ground: TownGround = {
    walls,
    inside,
    core: p =>
      inPlanCore
        ? inPlanCore(p)
        : walls.length
          ? inside(p)
          : Math.hypot(p[0] - site.center[0], p[1] - site.center[1]) <
            (villageFabric ? ground.villageCoreMeters : radius * 0.65),
    planCore,
    ownEdge,
    pastEdge: walls.length || ownEdge ? inside : undefined,
    radius,
    // A roadside village has no round site: its core reaches part way out along its roads
    // (ce-meshless-roadside-burgage-village.md V5).
    villageCoreMeters: villageFabric ? VILLAGE_CORE_SHARE * villageReachMeters(required) : 0
  };
  return ground;
}

/** The town before anything is laid: its land, its bounds and what its streets keep off. */
export function createUrbanTown(
  source: UrbanSource,
  programme: UrbanProgramme,
  settings: VectorUrbanSettings,
  continuation?: VectorUrbanContinuation,
  run?: VectorUrbanRun
): UrbanTown {
  const { doc } = source,
    { domain, expanded } = urbanDomain(source, programme, settings, continuation),
    villageFabric = isVillageFabric(settings.plotFabric),
    organicMode =
      settings.maxLanes > 0 &&
      (!continuation || continuation.fabricDraw !== undefined) &&
      run?.housingAttempts === undefined;
  doc.site!.domain = domain;
  const protectedRegions = [
      ...featureReservations(doc),
      // The open ground before the castle: no house stands there (castle overhaul, 2026-11-27).
      ...vectorCastleGlacis(doc),
      ...Object.values(doc.regions)
        .filter(r => r.kind !== "district")
        .map(r => ({ outer: r.outer, holes: r.holes }))
    ],
    detachedLines = continuation?.fabricDetachedLines ?? source.kept?.detachedLines ?? {};
  return {
    doc,
    source,
    settings,
    continuation,
    run,
    programme,
    domain,
    ground: townGround(source, programme, {
      villageFabric,
      facilityTown: organicMode && settings.mode === "medieval-facilities" && !continuation
    }),
    villageFabric,
    organicMode,
    protectedRegions,
    detachedLines,
    ownLines: new Set(Object.values(detachedLines).flatMap(list => list.map(l => l.pathId))),
    ownedPaths: [...(continuation?.ownedPaths ?? [])],
    ownedPlacements: [...(continuation?.retainedPlacements ?? [])],
    unplacedFacilities: [],
    reasons: expanded ? ["suburbs-expanded"] : []
  };
}

/** The blocks between the town's roads as they are now. */
export function townLaneBlocks({
  doc,
  continuation,
  organicMode,
  ownLines,
  protectedRegions
}: UrbanTown): VectorBlock[] {
  return deriveVectorBlocks(
    {
      ...doc,
      // A road detached from fabric records lies inside its block: cutting the block would give it a hole.
      paths: Object.fromEntries(Object.entries(doc.paths).filter(([, p]) => !(organicMode && ownLines.has(p.id)))),
      // A house detached from fabric records is occupancy for the CE plan; cutting it out would give its whole
      // skeleton block a hole, and a block with holes holds no CE district.
      placements: Object.fromEntries(
        Object.entries(doc.placements).filter(
          ([id, p]) => !continuation?.retainedPlacements.includes(id) && !(organicMode && isDetachedFabricHouse(p))
        )
      )
    },
    protectedRegions
  );
}
