import {
  createEmptyFrontierSimulationState,
  createEmptyFuneralSimulationState,
  createEmptyWildernessEcologyState
} from "@/context/simulationContext";
import { ensureBiomeCatalogFields } from "@/data/biomeCatalog";
import { ensureCoreMilitaryUnits } from "@/data/coreMilitaryUnits";
import type { BiomesData } from "@/types/WorldState";
import { normalizeFrontierPolitySpacing, normalizeFrontierStartMode } from "@/utils/frontierStartMode";
import { normalizeInitialPolityRealmSize } from "@/utils/initialPolityScope";
import { normalizeInitialSettlementPattern } from "@/utils/initialSettlementPattern";
import { createSimulationRngState } from "./simulationRng";

/**
 * Shape migrations of a `.fmg` archive's core document (docs/plan/load-migration.md §4.2).
 *
 * This is the one place that turns an older archive into the current shape. It runs on the
 * decoded document before validation and before `world.replace`, so code that reads the world
 * (generators, renderers, editors, extensions, the time simulation) assumes the current shape and
 * never back-fills fields older archives lack.
 *
 * Sections are keyed by the archive schema version (`WORLD_ARCHIVE_SCHEMA_VERSION`) they bring a
 * document to. A section runs when the archive is older than that version. Sections up to
 * version 2 are also `shapeDetected`: the shape changed several times while the schema stayed at
 * 2, so they run on every version-2 archive too and decide from the fields present. A new shape
 * change raises the schema version and adds a section that is not shape-detected.
 *
 * Extension slices migrate through their own `ExtensionStateSliceSpec.migrate`, and repairs that
 * rerun an algorithm belong to `LOAD_REPAIR_VERSIONS` (simulation/loadRepairs.ts), not here.
 */
interface ArchiveMigrationSection {
  /** The archive schema version this section brings a document to. */
  readonly toVersion: number;
  /** Also runs on archives already at `toVersion`, deciding from the fields present. */
  readonly shapeDetected?: boolean;
  /** Steps in the order they run. Each mutates the decoded document in place. */
  readonly steps: readonly ((document: Record<string, unknown>) => void)[];
}

const ARCHIVE_MIGRATIONS: readonly ArchiveMigrationSection[] = [
  {
    toVersion: 2,
    shapeDetected: true,
    steps: [
      document => migrateWorldOptions(document.world),
      document => migrateBiomeCatalog(document.world),
      migrateForestDepletionToForestStock,
      fillStateAddedAfterFirstArchives
    ]
  }
];

/** Brings a decoded archive document from `fromVersion` to the current shape, in place. */
export function migrateArchiveDocument(document: Record<string, unknown>, fromVersion: number): void {
  for (const section of ARCHIVE_MIGRATIONS) {
    const due =
      fromVersion < section.toVersion || (section.shapeDetected === true && fromVersion === section.toVersion);
    if (!due) continue;
    for (const step of section.steps) step(document);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Archive v1 predates settlement-pattern persistence; later v2 archives predate the realm size
 * and frontier start options. Normalizing every v2 archive also protects the typed context from
 * malformed/manual archive edits without changing valid values.
 */
function migrateWorldOptions(world: unknown): void {
  if (!isRecord(world) || !isRecord(world.options)) return;
  world.options.initialSettlementPattern = normalizeInitialSettlementPattern(world.options.initialSettlementPattern);
  world.options.initialPolityRealmSize = normalizeInitialPolityRealmSize(
    world.options.initialPolityRealmSize ?? world.options.initialPolityScope
  );
  world.options.frontierStartMode = normalizeFrontierStartMode(world.options.frontierStartMode);
  world.options.frontierPolitySpacing = normalizeFrontierPolitySpacing(world.options.frontierPolitySpacing);
  delete world.options.initialPolityScope;
  if (Array.isArray(world.options.military)) {
    world.options.military = ensureCoreMilitaryUnits(world.options.military);
  }
}

/**
 * Rename pack.cells.biome → biomeCode and ensure biomesData carries catalog keys/tags.
 * Archives saved before the biome catalog Phase 1 used the bare `biome` column and
 * parallel-array biomesData without semantic keys.
 */
function migrateBiomeCatalog(world: unknown): void {
  if (!isRecord(world)) return;
  if (isRecord(world.pack) && isRecord(world.pack.cells)) {
    const cells = world.pack.cells;
    if (cells.biomeCode === undefined && cells.biome !== undefined) {
      cells.biomeCode = cells.biome;
      delete cells.biome;
    }
    // Pre-Phase-2 archives lack habitat columns — leave undefined until generators touch them.
  }
  if (isRecord(world.biomesData)) {
    world.biomesData = ensureBiomeCatalogFields(world.biomesData as unknown as BiomesData);
  }
}

/**
 * Replaces Economy's former sparse `forestDepletion` coefficient with the
 * host-owned dense forestStock column. A pre-stock archive is interpreted as
 * fully forested except for its recorded depletion; later saves retain only
 * the one canonical timber state.
 */
function migrateForestDepletionToForestStock(document: Record<string, unknown>): void {
  if (!isRecord(document.world) || !isRecord(document.simulation)) return;
  const world = document.world;
  const simulation = document.simulation;
  if (!isRecord(world.pack) || !isRecord(world.pack.cells) || !isRecord(simulation.extensions)) return;

  const economy = simulation.extensions.economy;
  if (!isRecord(economy) || economy.forestDepletion === undefined) return;

  const cells = world.pack.cells;
  const capacity = cells.forestCover;
  if (capacity instanceof Float32Array && capacity.length > 0) {
    const simulationCells: Record<string, unknown> = isRecord(simulation.cells) ? simulation.cells : {};
    if (!isRecord(simulation.cells)) simulation.cells = simulationCells;
    const stock =
      simulationCells.forestStock instanceof Float32Array ? simulationCells.forestStock : new Float32Array(capacity);
    if (!(simulationCells.forestStock instanceof Float32Array)) {
      simulationCells.forestStock = stock;
    }
    if (isRecord(economy.forestDepletion)) {
      for (const [rawCellId, rawDepletion] of Object.entries(economy.forestDepletion)) {
        const cellId = Number(rawCellId);
        if (!Number.isInteger(cellId) || cellId < 0 || cellId >= stock.length || !isFiniteNumber(rawDepletion))
          continue;
        stock[cellId] = Math.max(0, capacity[cellId] * (1 - Math.max(0, Math.min(0.9, rawDepletion))));
      }
    }
  }
  delete economy.forestDepletion;
}

/**
 * Simulation and presentation state added after the first `.fmg` readers (the RNG state, the tick
 * tallies promoted into SimulationContext in P2-8, frontier, wilderness, technology, the layer
 * order and overlays). Older archives lack them; the empty values are what a new world starts
 * with. The validator (assertValidWorldDocument) used to fill them, which it also did on save;
 * it now requires them, as live documents always carry them (load-migration.md M7).
 */
function fillStateAddedAfterFirstArchives(document: Record<string, unknown>): void {
  const { world, simulation, presentation } = document;
  if (isRecord(presentation)) {
    presentation.layerOrder ??= [];
    presentation.overlays ??= {};
  }
  if (!isRecord(simulation)) return;
  if (simulation.rng === undefined && isRecord(world)) {
    const seed = typeof world.seed === "string" && world.seed.length > 0 ? world.seed : "0";
    simulation.rng = createSimulationRngState(seed);
  }
  simulation.populationLoss ??= { simDay: 0, history: [] };
  simulation.funeral ??= createEmptyFuneralSimulationState();
  if (isRecord(simulation.funeral)) {
    simulation.funeral.seeded ??= false;
    simulation.funeral.remainsByCell ??= {};
    simulation.funeral.pendingMaterialsByCell ??= {};
    simulation.funeral.raisedByCell ??= {};
  }
  simulation.navalTechBonus ??= {};
  simulation.technology ??= { lastEvaluatedYear: null, progress: [] };
  simulation.wilderness ??= createEmptyWildernessEcologyState();
  if (isRecord(simulation.wilderness)) {
    simulation.wilderness.cullProjects ??= {};
    simulation.wilderness.pestSuppressionByCell ??= {};
  }
  const cells = isRecord(world) && isRecord(world.pack) && isRecord(world.pack.cells) ? world.pack.cells : undefined;
  const cellIds = cells?.i;
  if (simulation.frontier === undefined && ArrayBuffer.isView(cellIds))
    simulation.frontier = createEmptyFrontierSimulationState((cellIds as unknown as ArrayLike<number>).length);
  if (isRecord(simulation.frontier)) {
    const frontier = simulation.frontier;
    frontier.governanceByState ??= {};
    frontier.seaborneBeachheadsByState ??= {};
    frontier.resourceClaimsByCell ??= {};
    frontier.applicantPoolByState ??= {};
    frontier.incorporatedYearByCell ??= {};
  }
}
