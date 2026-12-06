import { appPreferencesStore } from "@/state/appPreferencesStore";
import { bindStore } from "./bindStore";

export * from "@/state/appPreferencesStore";

/** React binding of this browser's preferences (docs/plan/options-three-sections.md §3.1, K5c). */
export const useAppPreferences = bindStore(appPreferencesStore);
