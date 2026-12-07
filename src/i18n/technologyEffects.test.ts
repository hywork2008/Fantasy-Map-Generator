import { describe, expect, it } from "vitest";
import { TECHNOLOGY_DEFINITIONS } from "@/generators/technologyDefinitions";
import en from "./locales/dialogs.en.json";
import ja from "./locales/dialogs.ja.json";

// docs/plan/technology-tree-and-erroneous-knowledge.md §3.13: the tree dialog's one-line effect
// summary, keyed by technology id. Numbers stay in the code, never in the summary.
describe("technology effect summaries", () => {
  const ids = TECHNOLOGY_DEFINITIONS.map(definition => definition.id).sort();

  it.each([
    ["en", en.dialogs.technologyTree.effects],
    ["ja", ja.dialogs.technologyTree.effects]
  ] as const)("%s has exactly one number-free summary per technology", (_locale, effects) => {
    expect(Object.keys(effects).sort()).toEqual(ids);
    for (const [id, text] of Object.entries(effects)) {
      expect(text.trim(), id).not.toBe("");
      expect(text, id).not.toMatch(/[0-9０-９]/);
    }
  });
});
