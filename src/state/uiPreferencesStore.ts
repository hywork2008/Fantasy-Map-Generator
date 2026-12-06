import { createJSONStorage, persist } from "zustand/middleware";
import { createStore } from "zustand/vanilla";
import { appStoreStorage } from "@/state/optionLocks";

type UiPreferencesState = {
  dontAskRegenerateFeature: boolean;
  setDontAskRegenerateFeature: (value: boolean) => void;
  /**
   * When true, the "Preparing economy" Map Ready task skips global trade matching and caravan
   * spawning (Markets.runGlobalTrade / Caravans.spawnFromDeals — the data the Trade layer/
   * animation draws from) for a freshly generated map. Read once per generation from
   * src/extensions/economy/index.tsx; re-run it on demand via Tools > Economy > Regenerate
   * (Production). Everything else in Preparing economy still generates normally.
   */
  economySkipTradeOnGenerate: boolean;
  setEconomySkipTradeOnGenerate: (value: boolean) => void;
  /**
   * What happens to the simulation RNG when a map is loaded (src/simulation/simulationTimeline.ts):
   * "new" starts a fresh random timeline so the same map plays out differently each time;
   * "continue" keeps the saved RNG so the saved future replays exactly.
   */
  simulationTimelineOnLoad: "new" | "continue";
  setSimulationTimelineOnLoad: (value: "new" | "continue") => void;
};

export const uiPreferencesStore = createStore<UiPreferencesState>()(
  persist(
    set => ({
      dontAskRegenerateFeature: false,
      setDontAskRegenerateFeature: (value: boolean) => set({ dontAskRegenerateFeature: value }),
      economySkipTradeOnGenerate: false,
      setEconomySkipTradeOnGenerate: (value: boolean) => set({ economySkipTradeOnGenerate: value }),
      simulationTimelineOnLoad: "new",
      setSimulationTimelineOnLoad: (value: "new" | "continue") => set({ simulationTimelineOnLoad: value })
    }),
    // Kept in `fmg-app` (docs/plan/options-three-sections.md K6); the name is the pre-K6 key.
    { name: "fmg-ui-preferences", storage: createJSONStorage(() => appStoreStorage("uiPreferences")) }
  )
);
