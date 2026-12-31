import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearCharactersContext, initCharactersContext } from "@/extensions/characters/charactersContext";
import type { Character } from "@/extensions/characters/characterTypes";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import i18n from "@/i18n";
import { ArtCollectionSection } from "./ArtCollectionSection";

const person = (i: number, name: string) => ({ i, name }) as unknown as Character;
const patron = person(1, "Patron");
const master = person(2, "Master");

describe("ArtCollectionSection", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    worldContext.pack = {
      characters: [patron, master],
      states: [{ i: 0 }, { i: 1, name: "Arda" }],
      burgs: [undefined, { i: 1, name: "Harbour" }]
    } as unknown as PackedGraph;
    const economy = {
      goods: [{ i: 5, name: "Artworks", icon: "good-artworks", unit: "piece" }],
      markets: [{ i: 3, centerBurgId: 1 }],
      artCollections: { "character:1": { stateId: 1, pieces: { 5: { units: 1.5, paid: 45 } } } },
      namedArtworks: [
        {
          id: 1,
          goodId: 5,
          subject: "hunt",
          painterId: 2,
          painterName: "Master",
          year: 1300,
          owners: [
            { key: "state:1", year: 1300 },
            { key: "market:3", year: 1305 },
            { key: "character:1", year: 1306 }
          ]
        }
      ]
    };
    initCharactersContext({
      worldContext,
      simulationContext: { extensions: { economy, characters: { characters: [patron, master] } } }
    } as unknown as ExtensionAPI);
  });
  afterEach(() => clearCharactersContext());

  it("shows an owner their pieces, and a named work with its painter and past owners", () => {
    const html = renderToStaticMarkup(createElement(ArtCollectionSection, { character: patron }));
    expect(html).toContain("1.50");
    expect(html).toContain("The hunt");
    expect(html).toContain("Master");
    expect(html).toContain("the crown of Arda (1300) → the market of Harbour (1305) → Patron (1306)");
  });

  it("shows a painter what they painted, and nothing to one with neither", () => {
    const html = renderToStaticMarkup(createElement(ArtCollectionSection, { character: master }));
    expect(html).toContain("Works painted");
    expect(html).not.toContain("Art and jewels");
    expect(renderToStaticMarkup(createElement(ArtCollectionSection, { character: person(9, "None") }))).toBe("");
  });
});
