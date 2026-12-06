import { create } from "zustand";

/**
 * Technology tree dialog inputs set from outside the dialog (Technology Overview's row, tools tab).
 * `stateId` colors nodes by that State's stages (null = not chosen yet, 0 = domain colors only);
 * `requestedFocusId` is consumed once by the dialog.
 */
export interface TechnologyTreeState {
  stateId: number | null;
  requestedFocusId: string | null;
  setStateId: (stateId: number | null) => void;
  request: (input: { stateId?: number | null; technologyId?: string | null }) => void;
  consumeFocus: () => void;
}

export const useTechnologyTreeState = create<TechnologyTreeState>(set => ({
  stateId: null,
  requestedFocusId: null,
  setStateId: stateId => set({ stateId }),
  request: ({ stateId, technologyId }) =>
    set(state => ({
      stateId: stateId === undefined ? state.stateId : stateId,
      requestedFocusId: technologyId ?? null
    })),
  consumeFocus: () => set({ requestedFocusId: null })
}));
