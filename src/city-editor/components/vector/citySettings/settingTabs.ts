import { WALL_SETTINGS } from "./wallSettings";

/** The settings of the Terrain tab, by their `data-city-setting`. */
export const TERRAIN_KEYS: ReadonlySet<string> = new Set([
  "terrainArchetype",
  "terrainReliefClass",
  "terrainWaterPreset",
  "terrainMeanderStrength",
  "terrainRiverWidthScale",
  "terrainErosionStrength",
  "terrainRotation",
  "coast",
  "river1",
  "river1Form",
  "river2",
  "river2Form",
  "elevationPreset",
  "landform",
  "fortTerrain",
  "fortRelief",
  "elevationRelief",
  "approachBearings",
  "landCover",
  "farmland",
  "farmlandAuto",
  "woodPattern",
  "woodAwkward",
  "woodRiver",
  "woodSize",
  "woodDistance",
  "woodSide",
  "woodBearing",
  "woodCopses",
  "townTreeAmount",
  "townTreePattern",
  "townTreeCentre",
  "forestDensity",
  "vegetation",
  "biome",
  "port",
  "portCoast",
  "portRiver1",
  "portRiver2"
]);

/** The settings of the Walls tab: the town wall and the castle. */
export const WALL_CASTLE_KEYS: ReadonlySet<string> = new Set([
  ...WALL_SETTINGS,
  "citadel",
  "castlePlacementMode",
  "castleSiteTerrain",
  "castleApproachMode",
  "castleSize",
  "castleForm",
  "castleGround",
  "castleMoat",
  "castleGroundRise",
  "castleStyle"
]);

export interface SettingTabs {
  basic: HTMLElement;
  terrain: HTMLElement;
  walls: HTMLElement;
}

/** Moves each row of `body` to the tab of its setting. */
export function arrangeSettingTabs(body: HTMLElement, tabs: SettingTabs): void {
  for (const child of Array.from(body.children)) {
    const setting = child.querySelector<HTMLElement>("[data-city-setting]")?.dataset.citySetting;
    if (setting && TERRAIN_KEYS.has(setting)) tabs.terrain.append(child);
    else if (setting && WALL_CASTLE_KEYS.has(setting)) tabs.walls.append(child);
    else tabs.basic.append(child);
  }
}
