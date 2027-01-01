import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { ChronicleScenario } from "@/types/chronicleImport";

type ChronicleImportDialogState = {
  scenario: ChronicleScenario | null;
  /** State id for each of the scenario's state keys; 0 is none. */
  states: Record<string, number>;
  open: (scenario: ChronicleScenario, states: Record<string, number>) => void;
  setState: (key: string, stateId: number) => void;
  close: () => void;
};

export const chronicleImportDialogStore = createStore<ChronicleImportDialogState>(set => ({
  scenario: null,
  states: {},
  open: (scenario, states) => set({ scenario, states }),
  setState: (key, stateId) => set(state => ({ states: { ...state.states, [key]: stateId } })),
  close: () => set({ scenario: null, states: {} })
}));

export const useChronicleImportDialogState = <T>(selector: (s: ChronicleImportDialogState) => T) =>
  useStore(chronicleImportDialogStore, selector);
