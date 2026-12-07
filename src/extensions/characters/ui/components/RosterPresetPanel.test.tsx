import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { createRoster } from "@/extensions/characters/roster/model";
import { defaultPresetQuery } from "@/extensions/characters/roster/presetTypes";
import { useCharactersUiState } from "@/extensions/characters/ui/charactersUiState";
import { RosterPresetPanel } from "./RosterPresetPanel";

vi.mock("@/extensions/characters/charactersContext", () => ({
  getApi: () => ({ simulationContext: { extensions: {} } }),
  getWorldContext: () => ({ pack: {} })
}));
vi.mock("react-i18next", async importOriginal => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key })
}));
afterEach(() => {
  useCharactersUiState.setState({ presetOpen: false, presetQuery: defaultPresetQuery() });
  vi.unstubAllGlobals();
});
it("renders an expanded preset chooser while initial world collections are not ready", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  useCharactersUiState.getState().setPresetOpen(true);
  const container = document.createElement("div"),
    root = createRoot(container);
  try {
    act(() => root.render(<RosterPresetPanel roster={createRoster("seed", 1000)} command={() => undefined} />));
    expect(container.textContent).toContain("rosterPresets.churchSetup");
    expect(container.querySelectorAll('input[type="checkbox"]').length).toBeGreaterThan(14);
  } finally {
    act(() => root.unmount());
  }
});
