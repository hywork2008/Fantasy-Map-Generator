import { WALL_SETTINGS } from "./wallSettings";

const TERRAIN_KEYS = new Set([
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
  "forest",
  "forestMode",
  "forestDensity",
  "biome",
  "port",
  "portCoast",
  "portRiver1",
  "portRiver2"
]);

const WALL_CASTLE_KEYS = new Set([
  ...WALL_SETTINGS,
  "citadel",
  "castlePlacement",
  "castleSiteTerrain",
  "castleApproach",
  "castleGroundRise",
  "castleStyle",
  "fortApproach",
  "bastionedTown",
  "bastionOutworks",
  "bastionDitch",
  "bastionStreetPlan",
  "bastionDimensionPolicy"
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
