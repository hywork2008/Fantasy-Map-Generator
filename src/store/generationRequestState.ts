import { generationRequestStore } from "@/state/generationRequestStore";
import { bindStore } from "./bindStore";

export * from "@/state/generationRequestStore";

/** React binding of the next map's request (docs/plan/options-three-sections.md §3.1, K5c). */
export const useGenerationRequest = bindStore(generationRequestStore);
