/**
 * Keeps the feudal holding ledger current, apart from the organizations-and-families roster.
 *
 * The roster provider used to be the only caller, so a world carrying a master reference roster
 * (the roster then attaches reference people and skips every provider) never had a ledger: no
 * barons, no lords' shares of cells. The economy's lords' domains and rights read the ledger
 * (docs/plan/lords-domain.md), so it is refreshed here and the roster provider calls the same code.
 */

import { analyzeFrontiers } from "@/extensions/hostCore";
import type { State } from "@/extensions/hostTypes";
import {
  getApi,
  getCurrentDay,
  getCurrentMonth,
  getCurrentYear,
  getHoldingsLedger,
  getWorldContext,
  hasHoldingsStore,
  setHoldingsLedger
} from "@/extensions/nobility/nobilityContext";
import type { FrontierSegment } from "@/generators/frontierAnalysis";
import { allocateEuropeanHoldings } from "./allocateEuropean";
import { assignGaelicProvinceLords, readHoldingInput, regimeForState } from "./assignGaelicHoldings";
import type { GaelicPeriod } from "./types";

/** Allocates or re-allocates one state's holdings when its regime, period or territory changed. */
export function refreshStateHoldings(state: State, segments: readonly FrontierSegment[] | undefined): void {
  const regime = regimeForState(state);
  if (!regime) return;
  if (regime === "gaelicProvincial") {
    assignGaelicProvinceLords(state, segments, false);
    return;
  }
  const world = getWorldContext();
  const input = readHoldingInput(state, world.options.historicalPeriod as GaelicPeriod, segments);
  if (!input) return;
  const slice = getApi().simulationContext.extensions.nobility!;
  slice.rosterHoldingFingerprints ??= {};
  const fingerprints = slice.rosterHoldingFingerprints as Record<string, string>;
  const fingerprint = `${regime}:${input.period}:${input.cells.map(c => c.id).join(",")}`;
  if (fingerprints[state.i] === fingerprint) return;
  const existing = getHoldingsLedger();
  const nextId = existing.reduce((max, h) => Math.max(max, h.id), 0) + 1;
  for (const h of existing) if (h.stateId === state.i && h.retiredYear === undefined) h.retiredYear = getCurrentYear();
  const fresh = allocateEuropeanHoldings(input, regime).map((h, i) => ({ ...h, id: nextId + i }));
  setHoldingsLedger([...existing, ...fresh]);
  fingerprints[state.i] = fingerprint;
}

let refreshedOn: { slice: unknown; day: string } | undefined;

/**
 * Refreshes every live state's holdings, at most once per simulation day and slice (finding the
 * frontiers is the costly part). A no-op when the simulation slice cannot store a ledger.
 */
export function ensureHoldingsLedger(): void {
  if (!hasHoldingsStore()) return;
  const slice = getApi().simulationContext.extensions.nobility;
  const day = `${getCurrentYear()}-${getCurrentMonth()}-${getCurrentDay()}`;
  if (refreshedOn?.slice === slice && refreshedOn.day === day) return;
  refreshedOn = { slice, day };
  const pack = getWorldContext().pack;
  if (!Array.isArray(pack.states)) return;
  const frontiers = analyzeFrontiers(pack, getCurrentYear());
  for (const state of pack.states) if (state.i && !state.removed) refreshStateHoldings(state, frontiers.get(state.i));
}
