import type { PackedGraph } from "@/types/PackedGraph";

/** Gives each State without a language policy its culture's languages; the policies already chosen are kept. */
export function addMissingStateLanguages(pack: PackedGraph): void {
  const { languageWorld } = pack;
  if (!languageWorld) return;
  for (const state of pack.states) {
    if (!state.i || state.removed || languageWorld.states.some(policy => policy.stateId === state.i)) continue;
    const ids =
      languageWorld.cultures
        .find(profile => profile.cultureId === state.culture)
        ?.languages.map(entry => entry.languageId) ?? [];
    languageWorld.states.push({
      stateId: state.i,
      administrativeLanguageIds: [...ids],
      courtLanguageIds: [...ids],
      diplomaticLanguageIds: [...ids],
      recognizedLanguageIds: [...ids]
    });
  }
}
