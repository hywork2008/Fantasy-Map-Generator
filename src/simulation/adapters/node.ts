import { worldContext } from "@/context/worldContext";
import { BUILTIN_SIMULATION_EXTENSIONS } from "@/extensions/simulation";
import { createInitialWorldValues, HEADLESS_CANVAS_SIZE, runWorldGeneration } from "@/generators/generationPrepare";
import type { CalendarDuration } from "@/runtime/calendarDuration";
import { registerWorldGenerateHandler } from "@/runtime/worldRuntime";
import { hashArchiveBytes, type WorldHashReport } from "@/simulation/goldenHash";
import { createSimulationHost, type SimulationHost } from "@/simulation/host";
import { createMemorySettings, installSimulationScheduler, installSimulationSettings } from "@/simulation/ports";
import { generationRequestStore } from "@/state/generationRequestStore";
import { initialOptionValues } from "@/state/optionDefaults";
import { adoptLegacyStoredSettings } from "@/state/optionLocks";
import { deriveRestoredOptionValues } from "@/state/restoredOptionValues";
import { OPTION_SETTINGS, parseSettingText } from "@/state/settingsCatalog";
import type { SettingValues } from "@/state/settingValues";
import { writeSettingValues } from "@/state/settingWrites";
import { installNodeMasterReference } from "./masterReferenceNode";

/**
 * Node Adapter (docs/plan/simulation-core-separation.md §20, S6): a SimulationHost without DOM.
 *
 * Settings live in memory (seeded from a JSON object of settings by name, which the settings storage
 * files into `fmg-locks` and `fmg-app` as the browser keeps them; docs/plan/options-three-sections.md K6), long work yields with `setImmediate`, and the built-in simulation entries are
 * registered in the browser's order. Nothing here touches `window` or `document`, so the same
 * code runs under plain Node, tsx, a Worker or a vitest `node` environment.
 */

export interface NodeSimulationHostOptions {
  /** Built-in extension ids to register (browser order is kept). Default: all. */
  readonly extensions?: readonly string[];
  /**
   * Initial settings (setting names → values): the host's stored values (locks, preferences, world
   * settings) and the starting values of the request and preference stores. A loaded .fmg keeps its own values; these fill only what it lacks.
   */
  readonly settings?: Readonly<Record<string, string>>;
}

export const BUILTIN_SIMULATION_EXTENSION_IDS: readonly string[] = BUILTIN_SIMULATION_EXTENSIONS.map(ext => ext.id);

const nextMacrotask = () => new Promise<void>(resolve => setImmediate(resolve));

export function createNodeSimulationHost(options: NodeSimulationHostOptions = {}): SimulationHost {
  installNodeMasterReference();
  const wanted = options.extensions ?? BUILTIN_SIMULATION_EXTENSION_IDS;
  const unknown = wanted.filter(id => !BUILTIN_SIMULATION_EXTENSION_IDS.includes(id));
  if (unknown.length) throw new Error(`Unknown simulation extension(s): ${unknown.join(", ")}`);
  installSimulationSettings(createMemorySettings(options.settings));
  adoptLegacyStoredSettings();
  seedOptionsFromSettings(options.settings);
  applyHeadlessCanvasSize(options.settings);
  installSimulationScheduler(nextMacrotask);
  installNodeGeneration();
  return createSimulationHost({ extensions: BUILTIN_SIMULATION_EXTENSIONS.filter(ext => wanted.includes(ext.id)) });
}

/**
 * The browser asks for its window's size when no canvas size is stored (`applyStoredOptions()`); a host
 * without a window asks for 1920x1080 (docs/plan/dom-free-generation.md §7 3.).
 */
export function hasStoredCanvasSize(settings: Readonly<Record<string, string>> | undefined): boolean {
  return Boolean(settings && Object.hasOwn(settings, "mapWidth") && Object.hasOwn(settings, "mapHeight"));
}

function applyHeadlessCanvasSize(settings: Readonly<Record<string, string>> | undefined): void {
  if (!hasStoredCanvasSize(settings)) generationRequestStore.getState().setRequests({ ...HEADLESS_CANVAS_SIZE });
}

let generationInstalled = false;
let initialWorldApplied = false;

/**
 * `world.generate` without DOM (docs/plan/dom-free-generation.md G3): the browser's preparation and steps
 * without the stage review. One handler per process; the world takes its initial values (main.ts does this
 * when the page loads) before the first generation.
 */
function installNodeGeneration(): void {
  if (generationInstalled) return;
  generationInstalled = true;
  registerWorldGenerateHandler(async request => {
    if (!initialWorldApplied) {
      Object.assign(worldContext, createInitialWorldValues());
      initialWorldApplied = true;
    }
    await runWorldGeneration(request);
  });
}

/**
 * The browser starts its request and preference stores from the values it keeps for the settings; Node
 * takes them from `settings` (docs/plan/options-three-sections.md §2.3 5., K2, K6). The stores were made
 * with the code defaults when their modules loaded, before any settings existed, so the given values are
 * written in here, each to the store the settings catalog files it under: the generation request or the
 * app preferences. A map value with no request is read from its lock, which `settings` already holds
 * (docs/plan/options-three-sections.md K7). They still serve only what a loaded
 * map lacks: a map's own values are never replaced (§3.3 2.). A value is read as the type of the
 * setting's default; one that cannot be read is an error. Every other value starts from the code
 * default, so a host made after another in the same process does not keep the earlier one's values.
 */
export function seedOptionsFromSettings(settings: Readonly<Record<string, string>> | undefined): void {
  const initial = initialOptionValues() as unknown as Record<string, unknown>;
  const loaded: Record<string, unknown> = {};
  for (const key of Object.keys(OPTION_SETTINGS)) {
    if (!settings || !Object.hasOwn(settings, key)) continue;
    const value = parseSettingText(settings[key], initial[key]);
    if (value === undefined) throw new Error(`Setting '${key}' cannot be read from ${JSON.stringify(settings[key])}`);
    loaded[key] = value;
  }
  // The values the browser derives from what it keeps (applyStoredOptions), e.g. a pattern's saturation.
  deriveRestoredOptionValues(loaded as Partial<SettingValues>, settings?.initialPolityScope ?? null);
  writeSettingValues({ ...initial, ...loaded } as Partial<SettingValues>);
}

/**
 * Loads a .fmg and runs the tasks a browser load runs (the port repair), so the loaded world
 * matches what the browser would advance from.
 */
export async function loadWorld(host: SimulationHost, data: Uint8Array): Promise<void> {
  await host.loadArchive(data);
  await host.prepare();
}

/**
 * Advances and lets the work a browser runs right after an Advance Time call finish
 * (Economy's monthly settlement is queued as a microtask).
 */
export async function advanceWorld(host: SimulationHost, duration: CalendarDuration): Promise<void> {
  host.advance(duration);
  await nextMacrotask();
}

/**
 * The golden checkpoints of the Node environment (§8): the fixture after load, then after each
 * cumulative day count. Same procedure as the browser golden runner (scripts/simGolden.mts).
 */
export async function runGoldenCheckpoints(
  host: SimulationHost,
  fixture: Uint8Array,
  days: readonly number[]
): Promise<Record<string, WorldHashReport>> {
  const capture = async () => hashArchiveBytes(await host.saveArchive());
  await loadWorld(host, fixture);
  const checkpoints: Record<string, WorldHashReport> = { "day-0": await capture() };
  let elapsed = 0;
  for (const day of days) {
    await advanceWorld(host, { days: day - elapsed });
    elapsed = day;
    checkpoints[`day-${day}`] = await capture();
  }
  return checkpoints;
}
