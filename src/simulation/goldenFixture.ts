import { generationRequestStore } from "@/state/generationRequestStore";

/**
 * The generation request the golden fixture (`tests/fixtures/sim-golden.fmg`) was made with, which
 * `scripts/simGolden.mts` also locks in the browser (`fmg-locks`). The fixture predates the culture set as a map
 * value, so a load adopts the host's request (docs/plan/options-sections.md §7 2.): Node and jsdom
 * runs set the same request so every environment loads the same world.
 */
export const GOLDEN_FIXTURE_CULTURES_SET = "european";

export function applyGoldenFixtureHostOptions(): void {
  generationRequestStore.getState().setRequest("culturesSet", GOLDEN_FIXTURE_CULTURES_SET);
}
