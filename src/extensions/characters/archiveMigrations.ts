import { migrateDemonAges } from "./characterAge";
import type { Character } from "./characterTypes";

/**
 * Schema of the Characters slice (`simulation.extensions.characters`) in a `.fmg` archive, and the
 * migrations that bring an older slice to it (docs/plan/load-migration.md §4.3). They run on the
 * decoded slice before validation and before `world.replace`, so Characters code reads the current
 * shape only. A `.map` and an archive saved before slices carried a version count as version 1.
 *
 * Version 2 sections stay shape-detected: a `.map` exported by current code is also read as
 * version 1, so each step must leave a current slice as it is.
 */
export const CHARACTERS_SLICE_SCHEMA_VERSION = 2;

export function migrateCharactersSlice(fromVersion: number, value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  const slice = value as Record<string, unknown>;
  if (fromVersion < 2 && Array.isArray(slice.characters)) {
    // Infiltrators saved before the guise age and the chronological age were separated.
    migrateDemonAges(slice.characters as Character[]);
  }
  return value;
}
