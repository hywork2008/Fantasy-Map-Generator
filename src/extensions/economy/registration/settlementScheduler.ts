import { runWithSimulationRandom } from "@/extensions/hostCore";
import { measureTickStep } from "@/extensions/hostUtils";
import { registerDayFinalizer } from "@/runtime/worldRuntime";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import { winterSlaughterNeedsPhysicalSettlement } from "../context/winterSlaughter";
import { applyEconomyDebugPins } from "../debug/marketDebugCommands";
import type { SettlementRequest } from "../monthlySettlement";
import { ECONOMY_EXTENSION_ID, notifyEconomyGoodsChanged } from "./extensionEvents";

/** Runs the production settlements the calendar owes, after the day that made them due. */
export interface SettlementScheduler {
  /** Adds calendar months (1-12, oldest first) to settle; `fastForward` when a Fast-Forward advance crossed them. */
  owe(months: readonly number[], fastForward: boolean): void;
  unregister(): void;
}

export function createSettlementScheduler(api: SimulationExtensionAPI): SettlementScheduler {
  // Only a calendar month owes a settlement. A producer change between months (a settlement
  // promotion, a market territory change, forest regrowth) reaches production at the next
  // month's settlement and never runs one of its own: a settlement moves a month's goods and
  // money, so one more between months would count the month twice
  // (docs/plan/economy/advance-time-economy-pipeline.md Phase 2).
  //
  // Multi-day batches (Advance Year / rAF frame budget) can step many calendar
  // days before the scheduled microtask runs. Count how many monthly settlements
  // are owed so a single coalesced microtask still runs one produce/tax cycle per
  // due month instead of collapsing a whole year into one settle.
  // The calendar months (1-12) owed, oldest first.
  let settlementMonthsDue: number[] = [];
  let productionSettlementScheduled = false;
  // Fast-Forward (docs/plan/advance-time-fast-forward.md §4.3(b)): captures whether the due months
  // accumulated for the settlement this microtask is about to flush were accrued during a
  // Fast-Forward-eligible batch. Set from economy.foodCalendar's run(context, writer) — the
  // microtask below runs after that context has gone out of scope, so `context.fastAdvanceRates`
  // has to be captured ahead of time. `||=` so a mixed batch stays Fast-Forward once any
  // contributing tick asked for it.
  let productionSettlementsFastForward = false;
  // Fast-Forward (docs/plan/advance-time-fast-forward.md §8 Phase 4): accumulated simulated days the
  // economy.dailyHiring body still owes. While a Fast-Forward bulk advance runs, that body (job-board
  // lag, cull/escort hiring, urban pregnancy — all driven by an `effectiveDays` argument, so
  // batching is exactly the code path an Advance Month step already exercises) runs once every
  // FAST_ADVANCE_COARSE_GATE_DAYS instead of every simulated day, the same coarsening
  // manpower.tick and applyFastForwardPopulation use.
  // Left at 0 and unused outside Fast-Forward, where the gate below is 1 day (i.e. every tick, no
  // deferral — identical to the pre-Phase-4 behavior).

  // One `production.settle` per request, all under the same "production:settle" profiler label so
  // benchmark/analysis scripts keep working. Fast-Forward sends one request per flush (not one per
  // due month; see fastAdvanceEconomy.ts's doc comment for why compounding makes that equivalent).
  const dispatchSettlement = (request: SettlementRequest) => {
    measureTickStep("production:settle", () => {
      const commit = api.dispatchExtensionCommand({
        extensionId: ECONOMY_EXTENSION_ID,
        name: "production.settle",
        payload: request
      });
      // Pinned debug prices and treasuries win over the settlement (simulation-debug-commands.md §3.3).
      applyEconomyDebugPins();
      if (!commit) return;
      notifyEconomyGoodsChanged(false);
    });
  };

  // Runs from the day finalizer right after the day that made the settlement due, and from the
  // microtask for anything queued outside a day (map edits, regeneration).
  const drainProductionSettlement = () => {
    productionSettlementScheduled = false;
    if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;

    // When N calendar months are due, run N full produce/tax cycles.
    const dueMonths = settlementMonthsDue;
    const fastForward = productionSettlementsFastForward && !winterSlaughterNeedsPhysicalSettlement();
    if (dueMonths.length === 0) return;
    settlementMonthsDue = [];
    productionSettlementsFastForward = false;

    // Runs after the advance has returned, so it gets its own reproducible stream (track R).
    runWithSimulationRandom("economy.productionSettlement", () => {
      if (fastForward) {
        dispatchSettlement({ kind: "fastForward", firstMonth: dueMonths[0], monthsElapsed: dueMonths.length });
      } else {
        for (const month of dueMonths) dispatchSettlement({ kind: "calendarMonth", month });
      }
    });
  };

  const scheduleProductionSettlement = () => {
    if (productionSettlementScheduled) return;
    productionSettlementScheduled = true;
    queueMicrotask(drainProductionSettlement);
  };
  const unregisterDayFinalizer = registerDayFinalizer(() => {
    if (productionSettlementScheduled) drainProductionSettlement();
    // The day's trade moved the prices and treasuries too; pinned values go back before the next day.
    if (api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) applyEconomyDebugPins();
  });

  return {
    owe(months, fastForward) {
      settlementMonthsDue.push(...months);
      productionSettlementsFastForward ||= fastForward;
      scheduleProductionSettlement();
    },
    unregister: unregisterDayFinalizer
  };
}
