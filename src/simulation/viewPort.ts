import type { Emblem } from "@/generators/emblem/generator";

/**
 * View side effects the simulation core requests but must not implement
 * (docs/plan/simulation-core-separation.md §6, S1). The browser app installs the real handlers
 * (toast tooltip, emblem cache, SVG burg icon/label removal) at start-up; without a browser the
 * defaults only log, so the same simulation code runs in Node and tests.
 */
export type SimulationTipType = "info" | "warn" | "error" | "success";

export interface SimulationViewPort {
  /** User-facing notice (the browser shows it as a tooltip/toast). */
  tip(message: string, main?: boolean, type?: SimulationTipType, time?: number): void;
  /** A burg was created after generation; the browser registers its emblem for drawing. */
  burgAdded(burgId: number, coa: Emblem, x: number, y: number): void;
  /** A burg was removed; the browser drops its icon and label. */
  burgRemoved(burgId: number): void;
}

const headlessViewPort: SimulationViewPort = {
  tip: (message, _main, type) => {
    if (type === "error") console.error(message);
    else if (type === "warn") console.warn(message);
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
  title: string;
  /** HTML, as the alert dialog shows it. */
  message: string;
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
