import type { WorldContext } from "@/context/worldContext";
import { applyRacePersonNameSpheres } from "@/data/racePersonNameConfig";
import { mapSetting } from "@/simulation/mapOptions";
import { generationRequestStore } from "@/state/generationRequestStore";
import type { Culture } from "@/types/models";
import type { PackedGraph } from "@/types/PackedGraph";
import { P, rand } from "@/utils";
import { getCultureTemplates } from "./cultureTemplates";
import type { CultureTemplate } from "./siteScore";

/** The locked cultures of the previous map, then cultures of the set drawn by their `odd`. */
export function selectCultures(world: WorldContext, pack: PackedGraph, culturesNumber: number): Culture[] {
  // Stamp person-name spheres from Options → Race person names (per race).
  const defaultCultures = applyRacePersonNameSpheres(
    getCultureTemplates(world, culturesNumber),
    generationRequestStore.getState().racePersonNameSpheres
  );
  const cultures: Culture[] = [];

  pack.cultures?.forEach(culture => {
    if (culture.lock && !culture.removed) cultures.push(culture);
  });

  if (!cultures.length) {
    if (culturesNumber === defaultCultures.length) return defaultCultures as Culture[];
    if (defaultCultures.every(d => d.odd === 1)) return defaultCultures.splice(0, culturesNumber) as Culture[];
  }

  for (let culture: Culture, rnd: number, i = 0; cultures.length < culturesNumber && defaultCultures.length > 0; ) {
    do {
      rnd = rand(defaultCultures.length - 1);
      culture = defaultCultures[rnd] as Culture;
      i++;
    } while (i < 200 && !P(culture.odd as number));
    cultures.push(culture);
    defaultCultures.splice(rnd, 1);
  }

  if (mapSetting("culturesSet", world) === "darkFantasy") ensureLichRealm(cultures, defaultCultures, culturesNumber);

  return cultures;
}

/** Dark Fantasy guarantees at least one undead Lich realm. */
function ensureLichRealm(cultures: Culture[], defaultCultures: CultureTemplate[], culturesNumber: number): void {
  if (cultures.some(c => c.raceKey === "lich")) return;
  const morbaneIndex = defaultCultures.findIndex(c => c.raceKey === "lich");
  if (morbaneIndex !== -1) {
    const morbane = defaultCultures[morbaneIndex] as Culture;
    defaultCultures.splice(morbaneIndex, 1);
    if (cultures.length >= culturesNumber) {
      cultures.pop();
    }
    cultures.push(morbane);
  }
}
