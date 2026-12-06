import { removeBastionedTown } from "@/city-editor/generators/bastionedTown/edit";
import type { Plan } from "@/city-editor/generators/generation/contracts";
import { applyRoads } from "@/city-editor/generators/generation/routing/assembleRoads";
import {
  type GenerationObserver,
  generationTimer,
  reportGenerationFailure
} from "@/city-editor/generators/generationDiagnostics";
import { clone } from "@/city-editor/generators/mesh";
import type { RoadRoutingTrace } from "@/city-editor/types/contracts/generationDiagnostics";
import type { CityDocument, Id } from "@/city-editor/types/document";
import type { Cell, CityProgram } from "@/city-editor/types/geometry";
import { applyCircuits } from "./circuits";
import type { AssemblyCheckpoint } from "./contracts";
import { finalizeAssembly } from "./finalize";
import { applyFirstWall } from "./firstWall";
import { applyGates } from "./gates";
import { applyOuterWalls } from "./outerWalls";
import { applySkeletonFeatures } from "./skeleton";
import { applyTerrain } from "./terrain";

/** Owns one mutable attempt clone. Each stage returns its current references or an explicit checkpoint/rejection; the caller adopts only a returned document. */
export function applyPlan(
  source: CityDocument,
  cells: Cell[],
  faceIdOf: string[],
  plan: Plan,
  program: CityProgram,
  stageStep: number,
  complete = false,
  observer?: GenerationObserver,
  attempt = 1,
  onRejected?: (
    document: CityDocument,
    sample: import("@/city-editor/types/contracts/generationDiagnostics").GenerationSample
  ) => void,
  wallCheckpoint?: AssemblyCheckpoint
): CityDocument | null {
  const mark = generationTimer(observer, attempt);
  let next = source.bastionedTown ? removeBastionedTown(source) : clone(source);
  if (plan.skeleton) {
    next.gridKind = "evolution";
    delete next.fabric;
    delete next.cemeteries;
    delete next.fixedCrossingApproaches;
    next.featureGroups = [];
    next.gates = [];
    next.elements = [];
    next.defenseCircuits = [];
    next.castles = [];
  }
  next.burialProfile = structuredClone(plan.burialProfile ?? source.burialProfile);
  delete next.townWallGeneration;
  const gateRouting = new Map<Id, RoadRoutingTrace[]>();
  const reject = (
    rejectedDocument: CityDocument,
    phase: string,
    reason: string,
    message: string,
    counts?: Record<string, number>,
    details?: string[],
    routing?: RoadRoutingTrace[]
  ): null => {
    const sample = reportGenerationFailure(observer, attempt, phase, reason, message, counts, details, routing);
    onRejected?.(rejectedDocument, sample);
    return null;
  };
  const terrain = applyTerrain({ plan, next, cells, faceIdOf, source, wallCheckpoint, stageStep });
  if (terrain.stopped) return terrain.document;
  let { mesh, nearest, urbanRegions } = terrain;
  ({ cells, faceIdOf } = terrain);

  mark("apply-terrain");
  if (plan.skeleton)
    return applySkeletonFeatures(next, { ...plan, skeleton: plan.skeleton }, faceIdOf, stageStep, observer, attempt);
  const firstWall = applyFirstWall({
    plan,
    stageStep,
    program,
    mesh,
    faceIdOf,
    next,
    source,
    reject,
    mark,
    observer,
    attempt,
    nearest,
    urbanRegions,
    wallCheckpoint
  });
  if (firstWall.stopped) return firstWall.document;
  const { innerFirst, firstWallId, castleInstalledFirst } = firstWall;
  ({ plan, mesh, next, nearest, urbanRegions } = firstWall);

  const outerWalls = applyOuterWalls({ stageStep, program, plan, mesh, next, source, wallCheckpoint });
  if (outerWalls.stopped) return outerWalls.document;

  const gates = applyGates({
    plan,
    stageStep,
    next,
    faceIdOf,
    nearest,
    mesh,
    firstWallId,
    urbanRegions,
    mark,
    reject,
    wallCheckpoint,
    source,
    program
  });
  if (gates.stopped) return gates.document;
  const { actualTownFaces, routingPlan } = gates;
  ({ next, mesh, urbanRegions } = gates);

  const circuits = applyCircuits({
    stageStep,
    plan,
    next,
    urbanRegions,
    program,
    actualTownFaces,
    faceIdOf,
    firstWallId,
    castleInstalledFirst,
    source,
    reject,
    mesh
  });
  if (circuits.stopped) return circuits.document;
  ({ next, mesh } = circuits);

  mark("wall-junctions");
  const roads = applyRoads({
    stageStep,
    next,
    plan,
    complete,
    innerFirst,
    wallCheckpoint,
    mark,
    mesh,
    source,
    routingPlan,
    faceIdOf,
    program,
    urbanRegions,
    observer,
    attempt,
    gateRouting,
    cells
  });
  if (roads.stopped) return roads.document;
  ({ next, mesh } = roads);

  mark("route-junctions");
  const finalize = finalizeAssembly({
    next,
    complete,
    stageStep,
    reject,
    mesh,
    gateRouting,
    program,
    cells,
    plan,
    faceIdOf,
    mark
  });
  return finalize.document;
}
