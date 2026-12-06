import { createStore } from "zustand/vanilla";

/** Presentation preference only; monthly climate arrays are never serialized. */
export const precipitationDisplayStore = createStore<{
  mode: "annual" | "month";
  setMode(mode: "annual" | "month"): void;
}>(set => ({ mode: "annual", setMode: mode => set({ mode }) }));
