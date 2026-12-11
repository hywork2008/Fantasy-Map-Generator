/**
 * Audit runs may override the saved conflict policy with FMG_CONFLICT_AUTONOMY (e.g. "peace" for
 * calibration: no war starts or advances and no state is at war). Call after the world is loaded.
 * Scripts that take `--option` use applyWorldRunOptions (worldRunOptions.mts), which reads the same
 * variable through the same check.
 */
import { worldContext } from "../../src/context/worldContext";
import { checkedMapOption } from "./worldRunOptions.mts";

export function applyConflictAutonomyFromEnv(): void {
  const value = process.env.FMG_CONFLICT_AUTONOMY;
  if (!value) return;
  worldContext.options.conflictAutonomy = checkedMapOption(
    worldContext.options as unknown as Record<string, unknown>,
    "conflictAutonomy",
    value
  ) as typeof worldContext.options.conflictAutonomy;
  console.error(`[conflict-autonomy] ${value}`);
}
