import type { RequestedMapOptionKey, StoredMapOptionKey } from "@/simulation/mapOptions";
import { type GenerationRequest, generationRequestStore } from "@/state/generationRequestStore";
import { locked } from "@/state/optionLocks";
import type { GenerationRequestKey } from "@/state/settingsCatalog";
import type { SettingValues } from "@/state/settingValues";
import { editMapOptions } from "@/store/mapOptionsState";
import type { WorldOptions } from "@/types/WorldState";
import { lock } from "@/ui/helpers/domUtils";
import { normalizeConflictAutonomy } from "@/utils/conflictAutonomy";

/**
 * Edits a map value with no request from its field (docs/plan/options-three-sections.md §3.1, §3.3):
 * the map, and the lock's value when the setting is locked or `lockIt` asks to lock it. The next map
 * takes the lock's value, or the default.
 */
export function setStoredMapSetting<K extends StoredMapOptionKey>(
  key: K,
  value: SettingValues[K],
  lockIt = false
): void {
  editMapOptions({ options: { [key]: value } as Partial<WorldOptions> });
  if (lockIt || locked(key)) lock(key, String(value));
}

/**
 * After a live field changed the map's copy of a requested value (docs/plan/options-three-sections.md
 * §6 2., K5c): the field writes the map and the lock, not the request. A locked value is the next map's,
 * so the request takes it too; `lockIt` locks it first. An unlocked value leaves the request alone.
 */
export function followLockedRequest<K extends GenerationRequestKey>(
  key: K,
  value: GenerationRequest[K],
  lockIt = false
): void {
  if (lockIt) {
    lock(key, typeof value === "object" && value !== null ? JSON.stringify(value) : String(value));
    return;
  }
  if (locked(key)) generationRequestStore.getState().setRequest(key, value);
}

/**
 * Edits a requested map value from a live field (docs/plan/options-three-sections.md §6 2.): the map, and
 * the request with the lock only when the value is locked or `lockIt` locks it.
 */
export function setRequestedMapSetting<K extends RequestedMapOptionKey>(
  key: K,
  value: SettingValues[K],
  lockIt = false
): void {
  editMapOptions({ options: { [key]: value } as Partial<WorldOptions> });
  followLockedRequest(key, value as GenerationRequest[K], lockIt);
}

/**
 * Updates the map policy (docs/plan/options-sections.md O3); the request follows only a locked value
 * (options-three-sections.md §6 2.).
 * Extensions receive the event rather than importing this controller, preserving the host/extension seam.
 */
export function setConflictAutonomy(value: unknown): void {
  const mode = normalizeConflictAutonomy(value);
  editMapOptions({ options: { conflictAutonomy: mode } });
  followLockedRequest("conflictAutonomy", mode);
  document.dispatchEvent(new CustomEvent("fmg:conflict-autonomy-changed", { detail: { mode } }));
}
