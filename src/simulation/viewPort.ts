import type { Emblem } from "@/generators/emblem/generator";

/**
 * View side effects the simulation core requests but must not implement
 * (docs/plan/simulation-core-separation.md §6, S1). The browser app installs the real handlers
 * (toast tooltip, emblem cache, SVG burg icon/label removal) at start-up; without a browser the
 * defaults only log, so the same simulation code runs in Node and tests.
 */
export type SimulationTipType = "info" | "warn" | "error" | "success";

/**
 * Text for the user named by an i18n key and its values, so the core never reads the catalogs
 * (docs/plan/fmg-hardcoded-text-i18n.md §4 5). The browser translates it when it shows it.
 */
export interface SimulationMessage {
  key: string;
  values?: Record<string, SimulationValue>;
}

/**
 * A value put into a message. A value the browser has to translate too is passed as what it is, not as English
 * (docs/plan/fmg-i18n-remaining-text.md §3 1): a fixed name as its own message (`{ key }`), a name a generator saved
 * in English as a `SimulationGeneratedName`.
 */
export type SimulationValue = string | number | SimulationMessage | SimulationGeneratedName;

/** Sections of the names the generators save in English (`formNames.*`, src/i18n/generatedNames.ts). */
export type GeneratedNameSection =
  | "stateGroups"
  | "state"
  | "province"
  | "religionTypes"
  | "religionForms"
  | "cultureTypes"
  | "biomes"
  | "burgGroups"
  | "routeGroups"
  | "riverTypes";

/** A saved name (`State.form`); the browser translates it only when it is the generator's English. */
export interface SimulationGeneratedName {
  section: GeneratedNameSection;
  name: string;
}

/**
 * The text of an action's result (docs/plan/fmg-i18n-remaining-text.md §3 1). The English stays for logs, tests and
 * the server API; the browser shows `text` translated (`translateActionResult`).
 */
export function resultMessage(
  key: string,
  message: string,
  values?: Record<string, SimulationValue>
): { message: string; text: SimulationMessage } {
  return { message, text: values ? { key, values } : { key } };
}

/** `resultMessage` for the results that carry their text as `error`. */
export function resultError(
  key: string,
  error: string,
  values?: Record<string, SimulationValue>
): { error: string; text: SimulationMessage } {
  return { error, text: values ? { key, values } : { key } };
}

/** Plain text (as typed or saved) or a message the browser translates. */
export type SimulationText = string | SimulationMessage;

/** The text to log without a browser: plain text as is, a message as its key and values. */
export function simulationTextForLog(text: SimulationText): string {
  return typeof text === "string" ? text : `${text.key} ${JSON.stringify(text.values ?? {})}`;
}

export interface SimulationViewPort {
  /** User-facing notice (the browser shows it as a tooltip/toast). */
  tip(message: SimulationText, main?: boolean, type?: SimulationTipType, time?: number): void;
  /** A burg was created after generation; the browser registers its emblem for drawing. */
  burgAdded(burgId: number, coa: Emblem, x: number, y: number): void;
  /** A burg was removed; the browser drops its icon and label. */
  burgRemoved(burgId: number): void;
}

const headlessViewPort: SimulationViewPort = {
  tip: (message, _main, type) => {
    if (type === "error") console.error(simulationTextForLog(message));
    else if (type === "warn") console.warn(simulationTextForLog(message));
  },
  burgAdded: () => {},
  burgRemoved: () => {}
};

let current: SimulationViewPort = headlessViewPort;

export function installSimulationViewPort(port: SimulationViewPort): void {
  current = port;
}

/** A message for the user that waits until the generation is over (upstream `report`). */
export interface GenerationReport {
  title: SimulationText;
  /** HTML, as the alert dialog shows it. */
  message: SimulationText;
}

const pendingReports: GenerationReport[] = [];

/**
 * Collects a generation report. The browser shows the collected reports in one window after the
 * map is drawn (`showGenerationReports`); without a browser they wait for `takeGenerationReports`.
 */
function report(entry: GenerationReport): void {
  pendingReports.push(entry);
}

/** The reports since the last take. A generation run takes the stale ones before it starts. */
export function takeGenerationReports(): GenerationReport[] {
  return pendingReports.splice(0);
}

/** Stable facade so callers never hold a stale port. */
export const simulationView: SimulationViewPort & { report: typeof report } = {
  tip: (message, main, type, time) => current.tip(message, main, type, time),
  burgAdded: (burgId, coa, x, y) => current.burgAdded(burgId, coa, x, y),
  burgRemoved: burgId => current.burgRemoved(burgId),
  report
};
