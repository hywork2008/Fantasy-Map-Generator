import { riverSettings } from "@/city-editor/generators/site/siteConfig";
import { synthSite } from "@/city-editor/generators/site/synthSite";
import { vectorCivicLayout } from "@/city-editor/generators/vector/generation/civic";
import { curveSynthesizedRivers } from "@/city-editor/generators/vector/generation/curvedRivers";
import { syntheticVectorInput } from "@/city-editor/generators/vector/generation/input";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { BurgSiteDescriptor } from "@/city-editor/types/contracts/burgSiteDescriptor";
import type { EditorTown } from "./town";

/** Half the frame of a walled native town in site radii: the frame spans 2.5 wall diameters (about 900 m for 5,000
 * people inside a 350 m wall), as wide as the mesh editor's suburbs and outskirts facilities need. */
const WALLED_REACH = 2.5;
/** Side of an open town's map in site radii. A town on a grid leaves the blocks a river or a castle bars and runs on
 * along its streets, past the round land it was sized on (docs/plan/ce-meshless-japanese-plot-patterns.md §5.4). */
const OPEN_MAP_RADII = 3;
const GRID_TOWN_MAP_RADII = 4;
/** A castle town is strung out along its road on less land. */
const CASTLE_TOWN_MAP_RADII = 6.5;
const openMapRadii = ({ settings }: EditorTown) =>
  settings.plotFabric === "jp-castle-town"
    ? CASTLE_TOWN_MAP_RADII
    : plotRegionOf(settings.plotFabric) === "japan"
      ? GRID_TOWN_MAP_RADII
      : OPEN_MAP_RADII;
/** The site as the steps settle it. */
export interface EditorSite {
  /** The FMG city's or the synthesized site; none on the editor's own plain site. */
  descriptor?: BurgSiteDescriptor;
  /** A standalone town is generated whole on its generation range and cut to its map afterwards (plan §10.2): the map
   * its size gives (`town`), the range (`range`, at least that map) and the map asked for, at most the range. */
  span?: { town: number; range: number };
}
function generationSpan({ village, frameLimit }: EditorTown, site: EditorSite, townMap: number, radius: number) {
  // A roadside village's map reaches as far as its roads must run.
  site.span = village
    ? { town: townMap, range: townMap }
    : { town: townMap, range: Math.max(townMap, frameLimit * radius) };
  return site.span;
}
/** A synthesized site: its meandering rivers are laid as smooth curves through the town (curvedRivers.ts). Its frame
 * follows the native site's: two and a half wall diameters for a walled town, otherwise at least the editor's map, so
 * the coast, rivers and approaches are synthesized out to that edge. */
export function synthesizeSite(town: EditorTown, site: EditorSite, siteFrame: EditorTown["frame"]) {
  const { settings, seed, bearings, worksMap, input, ownFrame } = town;
  const townMap = ownFrame
      ? Math.max(siteFrame.cityRadiusMeters * 2 * WALLED_REACH, worksMap(siteFrame.cityRadiusMeters))
      : Math.max(
          input.frame.extentMeters,
          siteFrame.extentMeters,
          siteFrame.cityRadiusMeters * openMapRadii(town),
          worksMap(siteFrame.cityRadiusMeters)
        ),
    { range } = generationSpan(town, site, townMap, siteFrame.cityRadiusMeters);
  const laid = synthSite("largeTown", settings.config, seed, {
    ...siteFrame,
    ...(bearings ? { roadBearings: bearings } : {}),
    extentMeters: range,
    townExtentMeters: townMap
  });
  curveSynthesizedRivers(laid, settings.config, seed);
  return laid;
}
/** The editor's own plain site. */
export function plainSite(town: EditorTown, site: EditorSite, radius: number, civic: boolean) {
  const { settings, seed, bearings, worksMap, input, civicOptions, frame, ownFrame } = town;
  // The editor's own plain site, its river straight or a gentle meander (the approaches keep to the town's bank but
  // one, which meets the river square).
  const plainForm = riverSettings(settings.config)[0]?.form === "gentle" ? "gentle" : "straight";
  const townMap = ownFrame
      ? Math.max(radius * 2 * WALLED_REACH, worksMap(radius))
      : Math.max(radius * openMapRadii(town), input.frame.extentMeters, frame.extentMeters, worksMap(radius)),
    { range } = generationSpan(town, site, townMap, radius);
  const laid = syntheticVectorInput(
    seed,
    radius,
    settings.config.rivers.length > 0,
    true,
    civic
      ? vectorCivicLayout(settings.population?.targetPopulation ?? 5000, civicOptions).specs.map(s => s.boundary.outer)
      : [],
    ownFrame ? WALLED_REACH : undefined,
    plainForm,
    // The generation range: the river and approaches reach its edge, laid as on the map the town's size gives.
    range,
    bearings
  );
  return laid;
}
