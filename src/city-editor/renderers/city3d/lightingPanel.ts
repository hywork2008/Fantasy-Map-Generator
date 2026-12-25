import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { FogSettings } from "../fogControls";
import { createFogControls, readFogSettings } from "../fogControls";
import type { ScenerySettings } from "../sceneryControls";
import { createSceneryControls, readScenerySettings } from "../sceneryControls";
import { createSeasonControls, DEFAULT_SEASON_SETTINGS, type SeasonSettings } from "../seasonControls";
import { createSunControls } from "../sunControls";
import type { SunSettings } from "../sunLighting";
import { readSunSettings, writeSunSettings } from "../sunLighting";

type Listen = (target: EventTarget, type: string, handler: (event: Event) => void) => void;

/** The display choices of the view's side panel. They are not saved with the city. */
export interface ViewSettings {
  sun: SunSettings;
  fog: FogSettings;
  scenery: ScenerySettings;
  /** The month only changes how trees look; it is never undone. */
  season: SeasonSettings;
}

export function readViewSettings(): ViewSettings {
  return {
    sun: readSunSettings(),
    fog: readFogSettings(),
    scenery: readScenerySettings(),
    season: { ...DEFAULT_SEASON_SETTINGS }
  };
}

/** The panel of the sun, fog, scenery and season controls, which write to `settings`. */
export function createLightingPanel({
  settings,
  siteDescriptor,
  listen,
  onSunChange,
  onSeasonChange,
  requestRender
}: {
  settings: ViewSettings;
  siteDescriptor: () => BurgSiteDescriptor | undefined;
  listen: Listen;
  onSunChange: () => void;
  onSeasonChange: () => void;
  requestRender: () => void;
}): { root: HTMLElement; refreshSeason: () => void } {
  const season = createSeasonControls(
    settings.season,
    () => {
      const descriptor = siteDescriptor();
      return {
        month: descriptor?.date?.month,
        climate: (descriptor?.climate.monthlyMeanTemperatureC?.length ?? 0) >= 12
      };
    },
    listen,
    onSeasonChange
  );
  const root = createSunControls(settings.sun, listen, () => {
    writeSunSettings(settings.sun);
    onSunChange();
  });
  root.append(
    createFogControls(settings.fog, listen, requestRender),
    createSceneryControls(settings.scenery, listen, requestRender),
    season.panel
  );
  return { root, refreshSeason: season.refresh };
}
