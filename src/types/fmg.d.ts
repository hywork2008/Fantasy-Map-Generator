import type { SimulationContext } from "../context/simulationContext";
import type { RenderMode, ViewContext } from "../context/viewContext";
import type { WorldContext } from "../context/worldContext";
import type { GenerationProfile } from "../generators/generationProfiler";
import type { BurgSiteDescriptor } from "../services/burgSiteDescriptor";
import type { UITourModule } from "../services/ui-tour";
import type { Grid } from "../utils/graphUtils";
import type { ExtensionAPI } from "./extension-api";
import type { WorldState } from "./WorldState";

/**
 * window.fmg — the single typed, intentional, externally observable API surface.
 * Assembled once in app.ts after all modules are fully initialized.
 * See AGENTS.md Section 6 for the design rationale and usage rules.
 */
export interface FMGActionsAPI {
  generate(options?: { seed?: string; graph?: Grid | null }): Promise<void>;
  regenerateMap(opts?: { seed?: string } | string): void;
  zoomTo(x: number, y: number, scale: number, duration?: number): void;
  resetZoom(duration?: number): void;
  setRenderMode(mode: RenderMode): void;
  toggleLayer(id: string, event?: MouseEvent): void;
  handleLayersPresetChange(preset: string): void;
  savePreset(): void;
  removePreset(): void;
  changeViewMode(event: MouseEvent): void;
  restoreDefaultEvents(): void;
  unselect(): void;
  getWorldState(): WorldState;
  UITour: UITourModule;
  layerIsOn(el: string): boolean;
  toggleLabels(event?: MouseEvent): void;
  toggleBurgIcons(event?: MouseEvent): void;
  saveGeoJsonZones(): void;
  getGeoJsonZones(): object;
  editBurg(id?: number): void;
  /** Advances the world's simulation clock by deltaYears and runs all registered time-tick hooks. */
  advanceTime(deltaYears: number): void;
  /**
   * Machine-readable site survey of a burg's local geography (river course and
   * chord position, road entry azimuths, shoreline, coarse heightfield) in a
   * local meters frame — the input contract for external city generators.
   * See docs/plan/city-generator/v2/13-fmg-site-input.md.
   */
  getBurgSiteDescriptor(burgId: number): BurgSiteDescriptor | null;
  /**
   * Tick-step wall-clock profile accumulated by `measureTickStep` (core systems
   * and economy/production sub-steps). Sorted by totalMs descending. Intended
   * for Advance Time optimization work — see `src/generators/tickProfiler.ts`.
   */
  getTickProfile(): Array<{
    label: string;
    calls: number;
    totalMs: number;
    lastMs: number;
    maxMs: number;
  }>;
  /** Clears the tick profiler before a measurement run. */
  resetTickProfile(): void;
  /**
   * Nested timings of the latest map generation, or null unless localStorage `debug`
   * enabled `generationProfile` before page load. Used by `npm run fmg:perf`.
   */
  getGenerationProfile(): GenerationProfile | null;
  /** The `.fmg` archive of the live world, as Save writes it. Used by `npm run fmg:small`. */
  prepareWorldArchive(): Promise<Blob>;
}

export interface FMGNamespace {
  readonly world: WorldContext;
  readonly view: ViewContext;
  readonly actions: FMGActionsAPI;
  /** Live simulation clock (currentYear, era, tickCount). */
  readonly simulation: SimulationContext;
  /** Dependency-injection API for dynamically loaded extensions. */
  readonly extensionAPI: ExtensionAPI;
  /**
   * Debug commands (docs/plan/simulation-debug-commands.md): `run` a scenario file of commands and
   * time advances, `read` a value of the world by path, `find` an id by conditions.
   */
  readonly debug: {
    run(
      steps: readonly import("../simulation/debug/debugScenario").DebugScenarioStep[]
    ): ReturnType<typeof import("../simulation/debug/debugScenario").runDebugScenario>;
    read: typeof import("../simulation/debug/debugRead").debugRead;
    find: typeof import("../simulation/debug/debugFind").debugFind;
  };
  /** River-Port Lab debug generation (docs/plan/river-port-lab.md); applies to Province scope only. */
  readonly lab: {
    getOptions(): import("../debug/riverPortLab/labOptions").RiverPortLabOptions;
    setOptions(
      update: Partial<import("../debug/riverPortLab/labOptions").RiverPortLabOptions>
    ): import("../debug/riverPortLab/labOptions").RiverPortLabOptions;
    /** Generates one lab map in this page and returns its statistics (no .fmg is saved). */
    generate(
      request: import("../debug/riverPortLab/labGenerate").LabGenerateRequest
    ): ReturnType<typeof import("../debug/riverPortLab/labGenerate").generateLabMap>;
    /** Statistics records of the map now loaded. */
    extract: typeof import("../debug/riverPortLab/labSample").extractLabSample;
  };
}

declare global {
  interface Window {
    fmg: FMGNamespace;
  }
}
