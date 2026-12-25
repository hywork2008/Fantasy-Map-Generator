/**
 * Cultures: their choice, centers and traits, and how they spread over the map.
 *
 * This file is the public entry and keeps the order of the steps; the steps and the tables of the culture
 * sets are in `cultures/`.
 */

import type { AppServices } from "@/context/appServices";
import { appServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import { viewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { worldContext } from "@/context/worldContext";
import { createDefaultRaces, UNKNOWN_RACE_ID } from "@/data/races";
import type { Culture } from "@/types/models";
import type { PackedGraph } from "@/types/PackedGraph";
import type { WorldState } from "@/types/WorldState";
import { rollCultureKnowledgeValue } from "@/utils/cultureKnowledgeValue";
import { ERROR, TIME } from "@/utils/debug";
import { addCulture } from "./cultures/addCulture";
import { leaveMapToWildlands, resolveCultureCount } from "./cultures/cultureCount";
import { expandCultures } from "./cultures/cultureExpansion";
import { placeCultures } from "./cultures/culturePlacement";
import { assignCultureRaces } from "./cultures/cultureRaces";
import { selectCultures } from "./cultures/cultureSelection";
import { getCultureTemplates } from "./cultures/cultureTemplates";
import { getRandomShield } from "./cultures/randomShield";
import { Names } from "./names-generator";

class CulturesModule {
  worldContext: WorldContext = worldContext;
  viewContext: Readonly<ViewContext> = viewContext;
  appServices: AppServices = appServices;
  cells: PackedGraph["cells"] | null = null;

  getRandomShield() {
    return getRandomShield();
  }

  getDefault(count: number = 0): Omit<Culture, "i">[] {
    return getCultureTemplates(this.worldContext, count);
  }

  generate(
    worldContext: WorldContext,
    viewContext: Readonly<ViewContext>,
    appServices: AppServices,
    state: WorldState
  ) {
    this.worldContext = worldContext;
    this.viewContext = viewContext;
    this.appServices = appServices;
    const { pack } = state;
    let { nameBases } = state;
    TIME && console.time("generateCultures");
    const { cells } = pack;
    this.cells = cells;
    const cultureIds = new Uint16Array(cells.i.length); // cell cultures

    const populated = cells.i.filter((i: number) => cells.s[i]); // populated cells
    const count = resolveCultureCount(worldContext, populated.length);
    if (count === null) {
      leaveMapToWildlands(pack, cultureIds);
      return;
    }

    const cultures = selectCultures(worldContext, pack, count);
    pack.races = createDefaultRaces();
    pack.cultures = cultures;
    placeCultures({ world: worldContext, pack, count, populated, cultureIds }, cultures);
    cells.culture = cultureIds;

    // the first culture with id 0 is for wildlands
    cultures.unshift({
      name: "Wildlands",
      i: 0,
      base: 1,
      origins: [null],
      shield: "round",
      race: UNKNOWN_RACE_ID,
      raceKey: "unknown",
      knowledgeValue: rollCultureKnowledgeValue(undefined)
    });

    // make sure all bases exist in nameBases
    if (!nameBases.length) {
      ERROR && console.error("Name base is empty, default nameBases will be applied");
      nameBases = Names.getNameBases();
      state.nameBases = nameBases; // sync back to state
    }

    cultures.forEach((c: Culture) => {
      c.base = c.base % nameBases.length;
    });

    assignCultureRaces(worldContext, pack, cultures);

    TIME && console.timeEnd("generateCultures");
  }

  add(center: number) {
    addCulture(this.worldContext, center);
  }

  expand(state: WorldState) {
    TIME && console.time("expandCultures");
    expandCultures(state.pack, this.worldContext);
    TIME && console.timeEnd("expandCultures");
  }
}

export const Cultures = new CulturesModule();
