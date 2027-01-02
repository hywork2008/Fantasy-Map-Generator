import type { SimulationContext } from "@/context/simulationContext";
import type { WorldContext } from "@/context/worldContext";
import { advanceSeasonalClimate } from "@/generators/seasonalClimate";
import type { OpaqueExtensionChunk } from "./extensionArchiveTypes";
import { createExtensionWorldReadView, type ExtensionWorldReadView } from "./extensionReadModel";
import {
  assertRegisteredSliceCoreDeletesAllowed,
  demoteUnregisteredExtensionSlices,
  type ExtensionStateSliceSpec,
  isStateSliceRegistered,
  registerStateSliceSpec,
  tryPromoteOpaqueChunk
} from "./extensionStateSliceRegistry";
import { bindExtensionStateSlices, ensureBuiltinStateSlicesRegistered } from "./extensionStateSlices";
import type { PresentationData } from "./presentationData";
import { syncSimulationRngToContext } from "./simulationRng";
import { checkSimulationWatches, completeObservedStep, simulationNeedsObservedStep } from "./simulationWatches";
import {
  assertOpaqueCoreDeletesAllowed,
  assertValidWorldDocument,
  type CoreEntityKind,
  createWorldDocument,
  createWorldDocumentView,
  WORLD_ARCHIVE_SCHEMA_VERSION,
  type WorldArchiveCodec,
  type WorldDocument
} from "./worldArchive";
import { applyEditCommand } from "./worldCommands/applyEditCommand";
import type { CommandTarget, CoreRemoval, CoreRemovalHandler } from "./worldCommands/commandTarget";
import type { LegacyMutationOutcome, WorldCommit } from "./worldCommands/commit";
import type { ExtensionCommandDefinition, ExtensionCommandRequest } from "./worldCommands/extensionCommands";
import type { GeoJsonImportHandler } from "./worldCommands/geoJsonImport";
import type { HeightmapFinalizeHandler } from "./worldCommands/heightmapCommands";
import type {
  AdvanceSimulationRequest,
  SimulationAdvanceHandler,
  SimulationStepDayHandler,
  SimulationStepResult,
  StepDayRequest
} from "./worldCommands/simulationCommands";
import type { WorldCommand } from "./worldCommands/worldCommand";
import {
  FULL_REPLACE_TOPICS,
  type GenerateRequest,
  type GenerateWorldResult,
  type WorldGenerateHandler
} from "./worldCommands/worldReplacement";
import { applyWorldDocument } from "./worldDocumentApply";
import { runWorldTeardown } from "./worldTeardown";
import type { DataTopic } from "./worldTopics";

export interface WorldReadView {
  readonly revision: number;
  readonly topicRevisions: Readonly<Record<string, number>>;
  /**
   * Transitional trusted-core projection. It deliberately is not exposed to
   * dynamic extensions: nested values are still the mutable legacy backing data.
   */
  readonly world: Readonly<WorldContext>;
  /** Transitional trusted-core projection; see `world`. */
  readonly simulation: Readonly<SimulationContext>;
  /** Persisted rendering rules; DOM and deck.gl objects are intentionally absent. */
  readonly presentation: Readonly<PresentationData>;
}

export interface WorldRuntime {
  /** Immutable read model for dynamic extensions and other untrusted callers. */
  read(): ExtensionWorldReadView;
  /** @internal Trusted host projection; nested legacy data is still mutable. */
  readTrusted(): WorldReadView;
  dispatch<T>(command: WorldCommand<T>): Promise<WorldCommit<T> | null>;
  /** Resolves once an active staged world generation has fully settled. */
  waitForIdle(): Promise<void>;
  subscribe(listener: (commit: WorldCommit<unknown>) => void): () => void;
  /** Register one synchronous, validated command owned by an extension. */
  registerExtensionCommand(command: ExtensionCommandDefinition): () => void;
  /** Register a handler called before a town, state or province is removed or states are merged (CoreRemoval). */
  registerCoreRemovalHandler(handler: CoreRemovalHandler): () => void;
  /**
   * Register schema / validation / migration for an extension-owned simulation
   * slice. Matching opaque archive chunks are promoted in the same commit when
   * migrate+validate succeed. Returns an unregister function for cleanup.
   */
  registerStateSlice(spec: ExtensionStateSliceSpec): () => void;
  /** Register the compatibility simulation implementation behind `simulation.advance`. */
  registerSimulationAdvanceHandler(handler: SimulationAdvanceHandler): () => void;
  /** Register the one-day simulation implementation behind `simulation.stepDay`. */
  registerSimulationStepDayHandler(handler: SimulationStepDayHandler): () => void;
  /** Register the synchronous generator adapter behind `heightmap.finalize`. */
  registerHeightmapFinalizeHandler(handler: HeightmapFinalizeHandler): () => void;
  /** Register the synchronous generator adapter behind `world.importGeoJson`. */
  registerGeoJsonImportHandler(handler: GeoJsonImportHandler): () => void;
  /**
   * Register the async map-generation pipeline behind `world.generate`.
   * Only one handler may be registered (host main.ts).
   */
  registerWorldGenerateHandler(handler: WorldGenerateHandler): () => void;
  /** Places a read barrier on the runtime queue without publishing a commit. */
  captureArchiveDocument(): Promise<WorldDocument>;
  /** Encodes the world as it stands now, without a second copy of it in memory. Every save goes through here. */
  encodeArchive(codec: WorldArchiveCodec): Promise<Blob>;
  /**
   * Capture the live world as a rollback snapshot without demoting extensions.
   * Used by staged generate / legacy-load apply so a failed apply can restore.
   */
  captureRollbackDocument(): WorldDocument;
  /**
   * Restore a previously captured rollback snapshot in place without publishing
   * a commit. Callers that need a notification must dispatch `world.replace`.
   */
  restoreRollbackDocument(document: WorldDocument): void;
}

/** The runtime of one world: registered handlers, the commit and its listeners, generation and archive replacement. */
export class LegacyWorldRuntime implements WorldRuntime {
  private revision = 0;
  private readonly topicRevisions: Record<string, number> = {};
  private readonly listeners = new Set<(commit: WorldCommit<unknown>) => void>();
  private readonly extensionCommands = new Map<string, ExtensionCommandDefinition>();
  private readonly coreRemovalHandlers = new Set<CoreRemovalHandler>();
  private simulationAdvanceHandler: SimulationAdvanceHandler | null = null;
  private simulationStepDayHandler: SimulationStepDayHandler | null = null;
  private heightmapFinalizeHandler: HeightmapFinalizeHandler | null = null;
  private geoJsonImportHandler: GeoJsonImportHandler | null = null;
  private worldGenerateHandler: WorldGenerateHandler | null = null;
  private opaqueExtensionChunks: readonly OpaqueExtensionChunk[] = [];
  private committing = false;
  /** True while an async world.generate pipeline is running (blocks concurrent commits). */
  private generating = false;
  private readonly idleWaiters = new Set<() => void>();
  private extensionReadView: ExtensionWorldReadView | null = null;
  private readonly commandTarget: CommandTarget;

  constructor(
    private readonly world: WorldContext,
    private readonly simulation: SimulationContext,
    private readonly presentation: PresentationData
  ) {
    this.commandTarget = {
      world,
      simulation,
      presentation,
      assertOpaqueDeletesAllowed: deleted => this.assertOpaqueDeletesAllowed(deleted),
      notifyCoreRemoval: removal => this.notifyCoreRemoval(removal)
    };
  }

  read(): ExtensionWorldReadView {
    if (!this.extensionReadView) {
      this.extensionReadView = createExtensionWorldReadView(
        this.revision,
        this.topicRevisions,
        this.world,
        this.simulation,
        this.presentation
      );
    }
    return this.extensionReadView;
  }

  readTrusted(): WorldReadView {
    return {
      revision: this.revision,
      topicRevisions: { ...this.topicRevisions },
      world: this.world,
      simulation: this.simulation,
      presentation: this.presentation
    };
  }

  dispatch<T>(command: WorldCommand<T>): Promise<WorldCommit<T> | null> {
    if (command.type === "world.generate") {
      return this.executeGenerate(command.payload) as Promise<WorldCommit<T> | null>;
    }
    if (this.generating) {
      return Promise.reject(new Error("WorldRuntime cannot dispatch while world.generate is running"));
    }
    try {
      return Promise.resolve(this.execute(command));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  waitForIdle(): Promise<void> {
    if (!this.generating) return Promise.resolve();
    return new Promise(resolve => this.idleWaiters.add(resolve));
  }

  subscribe(listener: (commit: WorldCommit<unknown>) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  registerExtensionCommand(command: ExtensionCommandDefinition): () => void {
    if (!command.extensionId.trim() || !command.name.trim()) {
      throw new Error("Extension commands require a non-empty extension id and name");
    }
    const key = this.extensionCommandKey(command.extensionId, command.name);
    if (this.extensionCommands.has(key)) {
      throw new Error(`Extension command ${key} is already registered`);
    }
    this.extensionCommands.set(key, command);
    return () => {
      if (this.extensionCommands.get(key) === command) this.extensionCommands.delete(key);
    };
  }

  registerCoreRemovalHandler(handler: CoreRemovalHandler): () => void {
    this.coreRemovalHandlers.add(handler);
    return () => this.coreRemovalHandlers.delete(handler);
  }

  /** Calls the removal handlers; returns the topics they changed. A failing handler does not stop the removal. */
  private notifyCoreRemoval(removal: CoreRemoval): DataTopic[] {
    const topics: DataTopic[] = [];
    for (const handler of this.coreRemovalHandlers) {
      try {
        topics.push(...(handler(removal) ?? []));
      } catch (error) {
        console.error("[WorldRuntime] Core removal handler failed", error);
      }
    }
    return topics;
  }

  registerStateSlice(spec: ExtensionStateSliceSpec): () => void {
    ensureBuiltinStateSlicesRegistered();
    const unregister = registerStateSliceSpec(spec);
    // Promote any retained opaque payload for this extension now that its
    // validator is available. Failed promotion leaves opaque bytes untouched.
    this.promoteOpaqueForExtension(spec.extensionId);
    return unregister;
  }

  registerSimulationAdvanceHandler(handler: SimulationAdvanceHandler): () => void {
    if (this.simulationAdvanceHandler) {
      throw new Error("The simulation.advance handler is already registered");
    }
    this.simulationAdvanceHandler = handler;
    return () => {
      if (this.simulationAdvanceHandler === handler) this.simulationAdvanceHandler = null;
    };
  }

  registerSimulationStepDayHandler(handler: SimulationStepDayHandler): () => void {
    if (this.simulationStepDayHandler) {
      throw new Error("The simulation.stepDay handler is already registered");
    }
    this.simulationStepDayHandler = handler;
    return () => {
      if (this.simulationStepDayHandler === handler) this.simulationStepDayHandler = null;
    };
  }

  registerHeightmapFinalizeHandler(handler: HeightmapFinalizeHandler): () => void {
    if (this.heightmapFinalizeHandler) {
      throw new Error("The heightmap.finalize handler is already registered");
    }
    this.heightmapFinalizeHandler = handler;
    return () => {
      if (this.heightmapFinalizeHandler === handler) this.heightmapFinalizeHandler = null;
    };
  }

  registerGeoJsonImportHandler(handler: GeoJsonImportHandler): () => void {
    if (this.geoJsonImportHandler) {
      throw new Error("The world.importGeoJson handler is already registered");
    }
    this.geoJsonImportHandler = handler;
    return () => {
      if (this.geoJsonImportHandler === handler) this.geoJsonImportHandler = null;
    };
  }

  registerWorldGenerateHandler(handler: WorldGenerateHandler): () => void {
    if (this.worldGenerateHandler) {
      throw new Error("The world.generate handler is already registered");
    }
    this.worldGenerateHandler = handler;
    return () => {
      if (this.worldGenerateHandler === handler) this.worldGenerateHandler = null;
    };
  }

  async captureArchiveDocument(): Promise<WorldDocument> {
    // Flush the live simulation PRNG before cloning so mid-session saves resume
    // the same stream after load. dispatch is synchronous during the
    // compatibility period, therefore this snapshot is a queue barrier.
    if (this.generating) {
      throw new Error("WorldRuntime cannot capture an archive while world.generate is running");
    }
    syncSimulationRngToContext(this.simulation);
    ensureBuiltinStateSlicesRegistered();
    const document = createWorldDocument(this.world, this.simulation, this.presentation, this.opaqueExtensionChunks);
    // Unregistered extension data must leave the host as opaque chunks, never
    // as validated simulation.extensions entries the next host cannot own.
    return demoteUnregisteredExtensionSlices(document);
  }

  async encodeArchive(codec: WorldArchiveCodec): Promise<Blob> {
    // Turning an unregistered extension's data into an opaque chunk awaits, so that case needs a real snapshot.
    ensureBuiltinStateSlicesRegistered();
    if (Object.keys(this.simulation.extensions ?? {}).some(id => !isStateSliceRegistered(id))) {
      return codec.encode(await this.captureArchiveDocument());
    }
    if (this.generating) {
      throw new Error("WorldRuntime cannot capture an archive while world.generate is running");
    }
    syncSimulationRngToContext(this.simulation);
    // No await between the view and the codec's read of it: the view shares the live world's values.
    return codec.encode(
      createWorldDocumentView(this.world, this.simulation, this.presentation, this.opaqueExtensionChunks)
    );
  }

  captureRollbackDocument(): WorldDocument {
    syncSimulationRngToContext(this.simulation);
    ensureBuiltinStateSlicesRegistered();
    return createWorldDocument(this.world, this.simulation, this.presentation, this.opaqueExtensionChunks);
  }

  restoreRollbackDocument(document: WorldDocument): void {
    // Do not re-run archive validation: the snapshot was already live (and may
    // be an empty pre-first-generate shell that is not archive-valid).
    this.applyDocument(structuredClone(document));
  }

  /**
   * Async generate: snapshot → handler stages into live buffers → validate →
   * fullReplace commit. Live pack/grid act as the staging area (generators are
   * still singleton-bound); a failed or invalid generate restores the snapshot
   * and publishes no revision.
   */
  private async executeGenerate(payload: GenerateRequest): Promise<WorldCommit<GenerateWorldResult> | null> {
    if (this.committing || this.generating) {
      throw new Error("WorldRuntime does not allow concurrent generate/dispatch");
    }
    if (!this.worldGenerateHandler) {
      throw new Error("world.generate has no registered handler");
    }

    this.generating = true;
    let previous: WorldDocument | null = null;
    try {
      // Snapshot must live inside try so a pre-generate shell failure still
      // clears `generating` in finally (otherwise later dispatches are stuck).
      previous = this.captureRollbackDocument();
      // The previous world's caches and per-map state must not reach the new one (world-teardown.md).
      runWorldTeardown("generate");
      await this.worldGenerateHandler(payload);

      // Handler wrote a complete world into live buffers. Validate before the
      // result becomes an observable commit; corrupt output restores previous.
      const staged = this.captureRollbackDocument();
      assertValidWorldDocument(staged);

      return this.publishCommit({ mapId: this.world.mapId }, FULL_REPLACE_TOPICS, true);
    } catch (error) {
      if (previous) {
        try {
          this.applyDocument(structuredClone(previous));
        } catch (restoreError) {
          console.error("[WorldRuntime] Failed to restore world after generate failure", restoreError);
        }
      }
      throw error;
    } finally {
      this.generating = false;
      for (const resolve of this.idleWaiters) resolve();
      this.idleWaiters.clear();
    }
  }

  /**
   * @internal Synchronous bridge required by legacy callers such as advanceTime().
   *
   * While `world.generate` is staging (including `fmg:generate-post-core` handlers),
   * nested `extension.command` / `legacy.mutation` writes are applied in place and
   * do **not** publish a commit — the outer generate ends with a single fullReplace.
   * Concurrent outer `dispatch()` of other commands remains rejected.
   */
  execute<T>(command: WorldCommand<T>): WorldCommit<T> | null {
    if (this.committing) {
      throw new Error("WorldRuntime does not allow synchronous dispatch re-entry");
    }

    // Nested staging writes during generate (Nobility regenerate, Shipbuilding reset, …).
    if (this.generating) {
      if (command.type === "world.replace") {
        throw new Error("WorldRuntime cannot nest world.replace inside world.generate");
      }
      const outcome = this.getOutcome(command);
      // No publishCommit / no revision bump / no listener notify. Outer fullReplace covers it.
      if (!outcome.topics.length && outcome.result === undefined) return null;
      return {
        result: outcome.result,
        changes: {
          fromRevision: this.revision,
          toRevision: this.revision,
          fullReplace: false,
          changes: []
        }
      };
    }

    this.committing = true;
    try {
      if (command.type === "simulation.stepDay") {
        const watch = checkSimulationWatches(this.simulation, command.payload?.days ?? 1);
        if (!watch.allowed) {
          if (watch.topics?.length) this.publishCommit(undefined, watch.topics, false);
          return null;
        }
      }
      const observed =
        command.type === "simulation.stepDay" && simulationNeedsObservedStep(this.simulation)
          ? this.captureRollbackDocument()
          : null;
      const outcome = this.getOutcome(command);
      if (command.type === "simulation.stepDay") {
        const observation = completeObservedStep(this.simulation, command.payload?.days ?? 1);
        if (observation.rollback && observed) {
          this.restoreRollbackDocument(observed);
          observation.afterRollback?.();
          if (observation.topics?.length) this.publishCommit(undefined, observation.topics, false);
          return null;
        }
      }
      const topics = [...new Set(outcome.topics)];
      if (!topics.length) return null;

      return this.publishCommit(outcome.result, topics, outcome.fullReplace ?? false);
    } finally {
      this.committing = false;
    }
  }

  private publishCommit<T>(result: T, topics: readonly DataTopic[], fullReplace: boolean): WorldCommit<T> {
    const uniqueTopics = [...new Set(topics)];
    const fromRevision = this.revision;
    const toRevision = fromRevision + 1;
    const changes = uniqueTopics.map(topic => ({ topic, kind: "replace" }) as const);

    for (const topic of uniqueTopics) {
      this.topicRevisions[topic] = (this.topicRevisions[topic] ?? 0) + 1;
    }
    this.revision = toRevision;
    this.extensionReadView = null;

    const commit: WorldCommit<T> = {
      result,
      changes: { fromRevision, toRevision, fullReplace, changes }
    };

    // A listener is isolated from its peers; it must not make a successful
    // world mutation look as though it failed.
    for (const listener of this.listeners) {
      try {
        listener(commit);
      } catch (error) {
        console.error("[WorldRuntime] Commit listener failed", error);
      }
    }

    return commit;
  }

  private getOutcome<T>(command: WorldCommand<T>): LegacyMutationOutcome<T> & { readonly fullReplace?: boolean } {
    if (command.type === "legacy.mutation") return command.execute();

    if (command.type === "world.generate") {
      throw new Error("world.generate must be dispatched asynchronously");
    }

    if (command.type === "world.replace") {
      // Clone before the first live mutation. A malformed staged document then
      // leaves the current world untouched, and callers cannot mutate the
      // accepted archive by retaining their decoded object.
      const replacement = structuredClone(command.payload.document);
      this.replaceDocument(replacement);
      return {
        result: undefined as T,
        fullReplace: true,
        topics: FULL_REPLACE_TOPICS
      };
    }

    if (command.type === "extension.command") {
      return this.executeExtensionCommand(command.payload) as LegacyMutationOutcome<T>;
    }

    if (command.type === "simulation.advance") {
      return this.advanceSimulation(command.payload) as LegacyMutationOutcome<T>;
    }

    if (command.type === "simulation.stepDay") {
      return this.stepDay(command.payload) as LegacyMutationOutcome<T>;
    }

    if (command.type === "heightmap.finalize") {
      if (!this.heightmapFinalizeHandler) throw new Error("heightmap.finalize has no registered handler");
      return this.heightmapFinalizeHandler(command.payload) as LegacyMutationOutcome<T>;
    }

    if (command.type === "world.importGeoJson") {
      if (!this.geoJsonImportHandler) throw new Error("world.importGeoJson has no registered handler");
      return this.geoJsonImportHandler(command.payload) as LegacyMutationOutcome<T>;
    }

    return applyEditCommand(this.commandTarget, command) as LegacyMutationOutcome<T>;
  }

  private executeExtensionCommand(request: ExtensionCommandRequest): LegacyMutationOutcome<unknown> {
    const command = this.extensionCommands.get(this.extensionCommandKey(request.extensionId, request.name));
    if (!command) {
      throw new Error(`Extension command ${request.extensionId}.${request.name} is not registered`);
    }
    const outcome = command.execute(request.payload);
    return {
      result: outcome.result,
      topics: outcome.changed ? (command.topics ?? [`extension.${request.extensionId}`]) : []
    };
  }

  private advanceSimulation(request: AdvanceSimulationRequest): LegacyMutationOutcome<void> {
    if (
      !Number.isFinite(request.deltaYears) ||
      !Number.isFinite(request.deltaMonths) ||
      !Number.isFinite(request.deltaDays)
    ) {
      throw new Error("simulation.advance requires finite deltas");
    }
    if (!this.simulationAdvanceHandler) {
      throw new Error("simulation.advance has no registered handler");
    }
    return this.simulationAdvanceHandler(request);
  }

  private stepDay(request?: StepDayRequest): LegacyMutationOutcome<SimulationStepResult> {
    if (!this.simulationStepDayHandler) {
      throw new Error("simulation.stepDay has no registered handler");
    }
    if (request && (!Number.isInteger(request.days) || request.days < 1)) {
      throw new Error("simulation.stepDay requires a positive integer day stride");
    }
    return this.simulationStepDayHandler(request);
  }

  private extensionCommandKey(extensionId: string, name: string): string {
    return `${extensionId}:${name}`;
  }

  private assertOpaqueDeletesAllowed(deleted: readonly { readonly kind: CoreEntityKind; readonly id: number }[]): void {
    assertOpaqueCoreDeletesAllowed(this.opaqueExtensionChunks, deleted);
    assertRegisteredSliceCoreDeletesAllowed(this.simulation, deleted);
  }

  /**
   * Installs a matching opaque chunk into simulation.extensions and drops the
   * opaque entry in one commit. No-op when promotion fails or no chunk exists.
   */
  private promoteOpaqueForExtension(extensionId: string): void {
    const chunk = this.opaqueExtensionChunks.find(entry => entry.extensionId === extensionId);
    if (!chunk) return;
    if (this.simulation.extensions?.[extensionId]) return;

    const promoted = tryPromoteOpaqueChunk(chunk, this.world);
    if (!promoted) return;

    this.execute({
      type: "legacy.mutation",
      execute: () => {
        if (!this.simulation.extensions || typeof this.simulation.extensions !== "object") {
          this.simulation.extensions = {};
        }
        this.simulation.extensions[promoted.extensionId] = promoted.slice;
        this.opaqueExtensionChunks = this.opaqueExtensionChunks.filter(entry => entry !== chunk);
        bindExtensionStateSlices(this.world, this.simulation);
        return { result: undefined, topics: [`extension.${extensionId}`] };
      }
    });
  }

  private replaceDocument(document: WorldDocument): void {
    // Validate before the first live write. The staged archive can come from
    // an older decoder or a caller that has cast an untrusted value.
    assertValidWorldDocument(document);
    const previous = {
      world: structuredClone(this.world),
      simulation: structuredClone(this.simulation),
      presentation: structuredClone(this.presentation),
      opaqueExtensionChunks: this.opaqueExtensionChunks
    };

    // Validated, so the replace goes ahead: drop the previous world's caches (world-teardown.md).
    runWorldTeardown("replace");
    try {
      this.applyDocument(document);
      // Saved seasonal fields are derived values; rebuild them under the current model.
      advanceSeasonalClimate({ world: this.world, simulation: this.simulation });
    } catch (error) {
      // Re-establish the current world in-place so all existing context
      // references stay valid even if a compatibility adapter throws.
      this.applyDocument({
        ...previous,
        format: "fantasy-map-generator",
        schemaVersion: WORLD_ARCHIVE_SCHEMA_VERSION,
        createdAt: "",
        updatedAt: ""
      });
      throw error;
    }
  }

  private applyDocument(document: WorldDocument): void {
    applyWorldDocument(this.world, this.simulation, this.presentation, document);
    this.opaqueExtensionChunks = document.opaqueExtensionChunks;
  }
}
