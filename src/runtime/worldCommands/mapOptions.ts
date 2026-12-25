import type { WorldContext } from "@/context/worldContext";
import type { WorldOptions } from "@/types/WorldState";
import type { LegacyMutationOutcome } from "./commit";

/** World scale numbers the Units Editor changes on a live map; saved with the world, not in `options`. */
export type MapScaleKey = "distanceScale" | "populationRate" | "urbanization" | "urbanDensity";

/**
 * A live edit of map values (docs/plan/options-sections.md O3): fields that show the map's value
 * write it here, so the commit tells the UI, renderers and extension read views that it changed.
 */
export interface MapOptionsPatch {
  readonly options?: Partial<WorldOptions>;
  readonly scale?: Partial<Record<MapScaleKey, number>>;
}

export interface PatchMapOptionsCommand {
  readonly type: "map.options.patch";
  readonly payload: MapOptionsPatch;
}

export function patchMapOptions(world: WorldContext, request: MapOptionsPatch): LegacyMutationOutcome<void> {
  const { options = {}, scale = {} } = request;
  let changed = false;
  const target = world.options as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(options)) {
    if (Object.is(target[key], value)) continue;
    target[key] = value;
    changed = true;
  }
  for (const [key, value] of Object.entries(scale) as [MapScaleKey, number | undefined][]) {
    if (value === undefined || Object.is(world[key], value)) continue;
    world[key] = value;
    changed = true;
  }
  return { result: undefined, topics: changed ? ["map.identity"] : [] };
}
