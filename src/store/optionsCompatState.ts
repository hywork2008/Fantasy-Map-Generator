import { optionsStore } from "@/extensions/optionsCompat";
import { bindStore } from "./bindStore";

/** React binding of the read-only settings view for dynamic extensions (docs/plan/options-three-sections.md §6 8.). */
export const useOptionsState = bindStore(optionsStore);
