import type { WorldContext } from "@/context/worldContext";
import { mapSetting } from "@/simulation/mapOptions";
import { antiqueCultures } from "./antiqueCultures";
import { darkFantasyCultures } from "./darkFantasyCultures";
import { europeanCultures } from "./europeanCultures";
import { highFantasyCultures } from "./highFantasyCultures";
import { englishCultures, randomCultures } from "./namedCultures";
import { orientalCultures } from "./orientalCultures";
import { type CultureTemplate, createSiteScore } from "./siteScore";
import { worldCultures } from "./worldCultures";

/**
 * The cultures of the map's culture set (`culturesSet`). Only the chosen set is built: "english" and
 * "random" draw random names while they are built. `count` matters to "random" alone.
 */
export function getCultureTemplates(world: WorldContext, count: number): CultureTemplate[] {
  const site = createSiteScore(world);

  switch (mapSetting("culturesSet", world)) {
    case "european":
      return europeanCultures(site);
    case "oriental":
      return orientalCultures(site);
    case "english":
      return englishCultures();
    case "antique":
      return antiqueCultures(site);
    case "highFantasy":
      return highFantasyCultures(site);
    case "darkFantasy":
      return darkFantasyCultures(site);
    case "random":
      return randomCultures(count, world.nameBases);
    default:
      return worldCultures(site);
  }
}
