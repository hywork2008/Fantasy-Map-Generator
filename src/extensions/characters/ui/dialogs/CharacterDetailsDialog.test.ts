import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearCharactersContext, initCharactersContext } from "@/extensions/characters/charactersContext";
import { useCharactersUiState } from "@/extensions/characters/ui/charactersUiState";
import { closeDialog, openDialog } from "@/extensions/hostUi";
import { CharacterDetailsDialog } from "./CharacterDetailsDialog";

vi.mock("react-i18next", async importOriginal => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    i18n: { language: "en" },
    t: (key: string, options?: { defaultValue?: string; id?: number }) =>
      options?.defaultValue ?? (key === "characters.goodId" ? `Good #${options?.id}` : key)
  })
}));

const skills = { artistry: 5, diplomacy: 5, engineering: 5, geography: 5, intrigue: 5 };
const character = {
  i: 1,
  name: "Ada",
  age: 35,
  gender: "female",
  culture: 1,
  state: 1,
  appearance: 50,
  titles: [],
  affinities: {},
  marriages: [],
  personality: {},
  skills: { ...skills, learning: 5, martial: 5, prowess: 5, stewardship: 5 },
  family: { spouses: 0, children: 0, grandchildren: 0, greatGrandchildren: 0 },
  loadout: { body: { goodId: 89, quality: 3, source: "seeded" } }
};
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let economy: { goods: unknown[] };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  economy = { goods: [] };
  const pack = {
    characters: [character],
    cultures: [{ i: 0 }, { i: 1, name: "Culture" }],
    states: [{ i: 0 }, { i: 1, name: "State" }],
    burgs: [],
    provinces: [],
    races: [],
    cells: {}
  };
  initCharactersContext({
    worldContext: { pack, options: {} },
    simulationContext: { extensions: { characters: { characters: [character] }, economy } }
  } as never);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => closeDialog("characterDetails"));
  act(() => root.unmount());
  container.remove();
  clearCharactersContext();
  vi.unstubAllGlobals();
});

it("names equipment whose goods were made after the closed dialog was first drawn", () => {
  act(() => root.render(createElement(CharacterDetailsDialog)));

  // Economy fills its goods in place: the pack stays the same object.
  economy.goods = [{ i: 89, name: "Garments", icon: "good-garments", unit: "piece" }];
  act(() => {
    useCharactersUiState.setState({ selectedCharacterId: 1, pendingDetailsTab: "loadout" } as never);
    openDialog("characterDetails");
  });

  expect(document.body.textContent).toContain("Garments");
  expect(document.body.textContent).not.toContain("Good #89");
});
