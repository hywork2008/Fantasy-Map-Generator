import { getCombatDeathsByCell, getPopulationLossSimDay } from "@/generators/populationLossTracker";
import { appPreferencesStore } from "@/state/appPreferencesStore";
import { getHeightStyle } from "../../webglStyleExtractors";
import { numberListSignature, stringListSignature } from "./hashing";
import { zonesSignature } from "./mapRecordSignatures";
import type { SignatureContext } from "./signatureContext";
import { heightStyleSignature, pathDashStyleSignature, pathPaintStyleSignature } from "./styleSignatures";

/** The layers that fill map cells with a colour. */
export function addCellLayerKeys(context: SignatureContext): void {
  const {
    worldContext,
    viewContext,
    styles,
    combatDeathWindow,
    geometry,
    landGeometry,
    gridGeometry,
    gridHeights,
    states,
    provinces,
    cultures,
    religions,
    setIfActive
  } = context;
  const { pack, grid, biomesData } = worldContext;
  setIfActive(
    "height",
    "toggleHeight",
    ["map.topology", "map.physical", "presentation.styles"],
    () => `${gridGeometry()}|${gridHeights()}|${landGeometry()}|${heightStyleSignature(getHeightStyle(viewContext))}`
  );
  setIfActive(
    "biomes",
    "toggleBiomes",
    ["map.topology", "map.physical", "presentation.styles"],
    () =>
      `${landGeometry()}|${numberListSignature(pack.cells?.biomeCode)}|${stringListSignature(biomesData.color)}|${stringListSignature(biomesData.keys)}|op:${styles.cellLayerOpacities.biomes}`
  );
  setIfActive(
    "coastalHabitats",
    "toggleCoastalHabitats",
    ["map.topology", "map.physical", "presentation.styles"],
    () =>
      `${geometry()}|${numberListSignature(pack.cells?.coastalHabitat)}|${numberListSignature(pack.cells?.nearshoreHabitat)}|op:${styles.cellLayerOpacities.coastalHabitats}`
  );
  setIfActive(
    "religions",
    "toggleReligions",
    ["map.topology", "map.politics", "presentation.styles"],
    () => `${landGeometry()}|${religions()}|op:${styles.cellLayerOpacities.religions}`
  );
  setIfActive(
    "religions-boundaries",
    "toggleReligions",
    ["map.topology", "map.politics"],
    () => `${landGeometry()}|${religions()}`
  );
  setIfActive(
    "cultures",
    "toggleCultures",
    ["map.topology", "map.politics", "presentation.styles"],
    () => `${landGeometry()}|${cultures()}|op:${styles.cellLayerOpacities.cultures}`
  );
  setIfActive(
    "cultures-boundaries",
    "toggleCultures",
    ["map.topology", "map.politics"],
    () => `${landGeometry()}|${cultures()}`
  );
  setIfActive(
    "states",
    "toggleStates",
    ["map.topology", "map.politics", "presentation.styles"],
    () => `${landGeometry()}|${states()}|op:${styles.cellLayerOpacities.states}`
  );
  setIfActive(
    "states-boundaries",
    "toggleStates",
    ["map.topology", "map.politics", "presentation.styles"],
    () =>
      `${landGeometry()}|${states()}|${pathDashStyleSignature(styles.pathDashStyles, ["stateBorders"])}|${pathPaintStyleSignature(styles.pathPaintStyles, ["stateBorders"])}`
  );
  setIfActive(
    "provinces",
    "toggleProvinces",
    ["map.topology", "map.politics", "presentation.styles"],
    () => `${landGeometry()}|${provinces()}|op:${styles.cellLayerOpacities.provinces}`
  );
  setIfActive(
    "provinces-boundaries",
    "toggleProvinces",
    ["map.topology", "map.politics", "presentation.styles"],
    () =>
      `${landGeometry()}|${provinces()}|${pathDashStyleSignature(styles.pathDashStyles, ["provinceBorders"])}|${pathPaintStyleSignature(styles.pathPaintStyles, ["provinceBorders"])}`
  );
  setIfActive(
    "zones",
    "toggleZones",
    ["map.topology", "map.annotations", "presentation.styles"],
    () => `${landGeometry()}|${zonesSignature(pack.zones)}|op:${styles.cellLayerOpacities.zones}`
  );
  setIfActive(
    "temperature",
    "toggleTemperature",
    // simulation.cells: grid.cells.seasonalTemp is recomputed monthly by seasonal-climate.tick
    // (src/generators/seasonalClimate.ts) and marks that topic — see
    // docs/plan/seasonal-temperature-variation.md.
    ["map.topology", "map.physical", "simulation.cells", "presentation.styles"],
    () =>
      `${geometry()}|${numberListSignature(pack.cells?.g)}|${numberListSignature(grid.cells?.seasonalTemp ?? grid.cells?.temp)}|op:${styles.cellLayerOpacities.temperature}`
  );
  setIfActive(
    "population",
    "togglePopulation",
    ["map.topology", "simulation.cells", "presentation.styles"],
    () =>
      `${landGeometry()}|${numberListSignature(pack.cells?.pop)}|${numberListSignature(pack.cells?.capacity)}|scale:${appPreferencesStore.getState().populationColorScale}|op:${styles.cellLayerOpacities.population}`
  );
  setIfActive(
    "danger",
    "toggleDanger",
    ["map.topology", "simulation.cells", "presentation.styles"],
    () => `${landGeometry()}|${numberListSignature(pack.cells?.danger)}|op:${styles.cellLayerOpacities.danger}`
  );
  setIfActive("combatDeaths", "toggleCombatDeaths", null, () => {
    const byCell = getCombatDeathsByCell(combatDeathWindow);
    let parts = `${landGeometry()}|win:${combatDeathWindow}|day:${getPopulationLossSimDay()}|n:${byCell.size}`;
    for (const [cellId, people] of byCell) {
      parts += `|${cellId}:${Math.round(people)}`;
    }
    return parts;
  });
  setIfActive(
    "enclosure",
    "toggleEnclosure",
    ["map.topology", "map.physical"],
    () => `${geometry()}|${numberListSignature(pack.cells?.enclosure)}`
  );
}
