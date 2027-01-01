import { monasteryCountFor, monasteryKindsFor } from "@/city-editor/generators/aerialLandmarks";
import { burgageLandFactor } from "@/city-editor/generators/burgage/profiles";
import { isCompactV2Fabric, isSubdividedFabric } from "@/city-editor/generators/compactBlocks";
import { facilityMonasteryKinds, requestedFacilityCounts } from "@/city-editor/generators/facilitySettings";
import { economyHorseMills } from "@/city-editor/generators/populationFacilityRequests";
import { fortKeepsToItsBank, vectorFeature } from "@/city-editor/generators/vector/generation/castleChoice";
import { castleGlacisWidth } from "@/city-editor/generators/vector/generation/castleGlacis";
import { castleSizeArea, expectedBastionedCastle } from "@/city-editor/generators/vector/generation/castleProfile";
import { vectorCivicLayout } from "@/city-editor/generators/vector/generation/civic";
import { ferriesWhereUnbridged } from "@/city-editor/generators/vector/generation/ferries";
import { vectorGrowthBudget } from "@/city-editor/generators/vector/generation/growthPlan";
import {
  chosenHousingCulture,
  townProfileFor,
  vectorFacilityCulture,
  vectorTownFaith
} from "@/city-editor/generators/vector/generation/housingCulture";
import { expectedVectorHouseStoreys } from "@/city-editor/generators/vector/generation/housingHeights";
import { vectorInputFromDescriptor } from "@/city-editor/generators/vector/generation/input";
import { hasSogamae } from "@/city-editor/generators/vector/generation/sogamae";
import { vectorFacilityLand } from "@/city-editor/generators/vector/generation/suburbs";
import { MESHLESS_SITE_RIM_METERS, meshlessCityRadius } from "@/city-editor/generators/vector/generation/urbanSizing";
import { villageHalfExtentMeters } from "@/city-editor/generators/vector/generation/villagePlan";
import { containsRegion, regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { requiredSiteExtent } from "@/utils/requiredSiteBounds";
import { getUrbanDwellings } from "@/utils/urbanDwellings";
import { CASTLE_LAND_INSIDE_SHARE, CIVIC_LAND_FACTOR, type LandNeeds, MONASTERY_BLOCK_M2 } from "./landNeeds";
import { type EditorSite, synthesizeSite } from "./siteMaps";
import type { EditorTown } from "./town";

/** Half the frame of a walled FMG town on burgage plots in site radii: wide enough for the roadside beyond its gates
 * to house the people its wall does not (its growth budget, and the land its blocks leave open behind single rows of
 * plots). The least value at which the nine walled burgage villages of the two measured maps housed everyone their
 * roadside had to (2026-12-05; at 3 one still left 3 dwellings, at 2.5 two left 25). */
const WALLED_BURGAGE_REACH = 3.5;

/** An FMG road's width as the generator lays it (`DEFAULT_VECTOR_GENERATION.roadWidthMeters`). */
const FMG_ROAD_WIDTH_METERS = 5;

/** The FMG city's site, or one synthesized for the settings' coast and rivers; none for the editor's own plain site. */
function siteDescriptor(town: EditorTown, site: EditorSite) {
  const { settings, group, native, frame } = town;
  if (native) return undefined;
  return structuredClone(
    // A fort keeps to its own bank, and what bridge its approach needs is its own planner's.
    settings.descriptor && group !== "fort"
      ? ferriesWhereUnbridged(settings.descriptor)
      : (settings.descriptor ?? synthesizeSite(town, site, frame))
  );
}
/** The map and centre of an FMG roadside village. */
function widenVillageMap(town: EditorTown, site: EditorSite) {
  const { settings, villagePlan, civicOptions } = town;
  const { descriptor } = site;
  // An FMG roadside village is laid along its roads too (plan §5.1), but its map was the population window of a
  // round town (about 400 m): its tofts stopped short of half their need. Its map is widened as a standalone
  // village's is, as far as FMG's roads run (they reach the descriptor's 1.5 km window).
  // A village with no land road of FMG's lays a street of its own (`layVillageStreet`), which runs as far as the
  // village needs: its map is widened as a standalone village's, or the street stopped short of the window's edge.
  if (descriptor && settings.descriptor && villagePlan && settings.population) {
    const landRoads = descriptor.roads
        .filter(r => r.group !== "searoutes")
        .flatMap(r => [r.path, ...(r.sharedBranches ?? []).map(b => b.path)])
        .filter(path => path.length),
      halfExtent = villageHalfExtentMeters(getUrbanDwellings(settings.population.targetPopulation)),
      roadReach = landRoads.length
        ? Math.max(
            descriptor.frame.extentMeters / 2,
            ...landRoads.flatMap(path => path.map(p => Math.max(Math.abs(p[0]), Math.abs(p[1]))))
          )
        : halfExtent;
    descriptor.frame.extentMeters = Math.max(
      descriptor.frame.extentMeters,
      Math.ceil(2 * Math.min(roadReach, halfExtent))
    );
    // Its site is its centre, as a standalone village's (below), and a road's width more: on an FMG site the civic
    // centre moves off the roads through its centre (`vectorCivicOffset`). FMG's town radius may hold neither.
    descriptor.frame.cityRadiusMeters = Math.max(
      descriptor.frame.cityRadiusMeters,
      vectorCivicLayout(settings.population.targetPopulation, civicOptions).radiusMeters +
        MESHLESS_SITE_RIM_METERS +
        FMG_ROAD_WIDTH_METERS
    );
  }
}
/** A fort that keeps to its own bank holds the dry land on its centre's side alone: no road of it reaches beyond. */
export function onFortBank({ fort }: EditorTown, doc: VectorCityDocument) {
  const site = doc.site;
  if (!site || !fortKeepsToItsBank(fort, site)) return doc;
  const water = allVectorWater(doc);
  if (!water.length) return doc;
  const home = regionBoolean(site.domain, water, "difference").filter(p => containsRegion([p], site.center));
  if (home.length) site.domain = home;
  return doc;
}
/** Grows a synthesized site until it holds the town. */
function fitSynthesizedSite(town: EditorTown, needs: LandNeeds, site: EditorSite) {
  const { settings, seed, compound, mining, input, period, frame, wall, curvedRivers } = town;
  const { housed, wallShare, walledScale, fitBastions, civicM2 } = needs;
  let { descriptor } = site;
  // A synthesized coast or river takes land from the round site the population was planned on. The site is
  // synthesized again on a larger frame until its dry land holds the CE perimeter lots it needs (P5a).
  if (descriptor && !settings.descriptor && settings.population && input.lotOccupancy !== undefined) {
    const dwellings = getUrbanDwellings(settings.population.targetPopulation),
      // A walled town holds its works, its castle and its religious houses as well as its houses, as on the plain site
      // and an FMG one (docs/plan/ce-meshless-walled-city-medieval-fixes.md D6): without their land its wall was
      // drawn too tight, and its people spilled beyond it.
      holdsAll = wall.wall !== "none" && !compound,
      facilityM2 = holdsAll
        ? (vectorFacilityLand(
            housed(settings.population.targetPopulation),
            period,
            vectorFeature(settings, "port"),
            settings.facilityLayout,
            vectorFacilityCulture(
              townProfileFor(period, chosenHousingCulture(settings), descriptor, seed, settings),
              settings
            ),
            economyHorseMills(undefined),
            mining
          ).coreM2 /
            wallShare()) *
          burgageLandFactor({ ...settings, historicalPeriod: period }, "facility")
        : 0,
      religiousM2 = holdsAll
        ? facilityMonasteryKinds(
            monasteryKindsFor(undefined, period, true).slice(0, monasteryCountFor(dwellings, period)),
            requestedFacilityCounts(settings)
          ).filter(kind => kind !== "abbey").length *
          MONASTERY_BLOCK_M2 *
          CIVIC_LAND_FACTOR
        : 0,
      castleLand = (radius: number) => {
        if (!holdsAll || !wall.castle) return 0;
        const side = Math.sqrt(castleSizeArea(radius <= 120 ? "small" : "standard")),
          glacis = castleGlacisWidth(side, expectedBastionedCastle({ ...wall, seed }, period, undefined));
        return (side + 2 * glacis) ** 2 * (wall.wall === "bastioned" ? 1 : CASTLE_LAND_INSIDE_SHARE);
      },
      need =
        Math.PI *
        fitBastions(() => {
          const housing =
            walledScale(dwellings) *
            meshlessCityRadius(
              dwellings,
              expectedVectorHouseStoreys(period, settings, undefined),
              input.lotOccupancy!,
              civicM2() + religiousM2,
              burgageLandFactor({ ...settings, historicalPeriod: period })
            );
          return Math.sqrt(housing ** 2 + (facilityM2 + castleLand(housing)) / Math.PI);
        }) **
          2;
    let scale = 1;
    for (let attempt = 0; attempt < 3; attempt++) {
      const probe = vectorInputFromDescriptor(descriptor, { curvedRivers }),
        dry =
          probe.site!.domain.reduce((n, d) => n + regionArea(d), 0) -
          regionBoolean(probe.site!.domain, allVectorWater(probe), "intersection").reduce(
            (n, d) => n + regionArea(d),
            0
          );
      if (dry >= need) break;
      scale *= Math.min(1.6, Math.sqrt(need / Math.max(1, dry)) * 1.05);
      descriptor = synthesizeSite(town, site, {
        ...frame,
        cityRadiusMeters: frame.cityRadiusMeters * scale,
        extentMeters: Math.max(frame.extentMeters, frame.cityRadiusMeters * scale * 3)
      });
    }
  }
  site.descriptor = descriptor;
}
/** The period, people and flat ground of the site. */
function dateDescriptor(town: EditorTown, site: EditorSite) {
  const { settings, period } = town;
  const { descriptor } = site;
  if (descriptor) {
    descriptor.historicalPeriod = period;
    // Without relief the mesh editor's synthesized town is flat; the synthesized descriptor's gentle tilt is not
    // carried into the site, so its water and harbour stand on the flat datum (P5b). Relief is P8.
    const field = descriptor.terrain.heightfield;
    if (!settings.descriptor && !settings.config.relief && field)
      field.elevationsMeters = field.elevationsMeters.map(() => descriptor!.terrain.elevationMeters);
    if (settings.population) {
      descriptor.burg.population = settings.population.targetPopulation;
      descriptor.burg.dwellings = getUrbanDwellings(descriptor.burg.population);
    }
  }
}
/** Side of a castle town's map in site radii, at least. */
const CASTLE_TOWN_FMG_MAP_RADII = 4;
/** The same for a town of strip plots with a castle. */
const STRIP_CASTLE_FMG_MAP_RADII = 3;
/** Resizes an FMG town's site to the land its people need. */
function fitFmgSite(town: EditorTown, needs: LandNeeds, site: EditorSite) {
  const { settings, seed, compound, villagePlan, mining, input, period, wall } = town;
  const { housed, castleM2, castleReach, facilityLand, wallShare, walledScale, fitBastions, civicM2 } = needs;
  const { descriptor } = site;
  // An FMG town's wall is drawn on the descriptor's round site, which may hold half the houses its population needs
  // (pre-acceptance U2: 24–76% of the people lived inside). A walled FMG town's site is resized, larger or smaller, to
  // the land the native sizing gives the same population, until its dry land matches it (U3): a site larger than its
  // houses leaves lots unbuilt inside the wall, which CE never should. An open FMG town's site is its built-up land
  // and is resized the same way (P9e).
  // A roadside village's site is its centre alone (as a standalone village's, below): its houses stand on tofts along
  // its roads, not on a round site sized for them.
  if (descriptor && settings.descriptor && input.lotOccupancy !== undefined && settings.population && !villagePlan) {
    // A fort is sized as a standalone one: houses for the people outside its castle, the castle's land, and a site
    // reaching past its far corner (castle overhaul C2; FMG's town radius of a small fort held no castle).
    const dwellings = getUrbanDwellings(housed(settings.population.targetPopulation)),
      // The abbey of a walled town stands outside the walls.
      houses = facilityMonasteryKinds(
        monasteryKindsFor(
          vectorTownFaith(settings.descriptor, settings.plotFabric),
          period,
          wall.wall !== "none"
        ).slice(0, monasteryCountFor(dwellings, period)),
        requestedFacilityCounts(settings)
      ).filter(kind => kind !== "abbey" || wall.wall === "none").length,
      facilityM2 = facilityLand(
        vectorFacilityLand(
          housed(settings.population.targetPopulation),
          period,
          !!descriptor.burg.port,
          settings.facilityLayout,
          vectorFacilityCulture(
            townProfileFor(period, chosenHousingCulture(settings), descriptor, seed, settings),
            settings
          ),
          economyHorseMills(descriptor.economy),
          mining
        ).coreM2
      ),
      // On burgage plots a facility takes whole plots, its yard with it (plan §6).
      // An FMG burg with an urban-morphology profile houses its outside budget beyond its land (P9e-2).
      profile = settings.descriptor.urbanMorphology,
      townDwellings = Math.max(
        1,
        dwellings - (profile ? vectorGrowthBudget(profile, dwellings, wall.wall !== "none").budget : 0)
      ),
      housingDwellings =
        (isCompactV2Fabric(settings.plotFabric) || isSubdividedFabric(settings.plotFabric)) &&
        settings.facilityLayout === "population"
          ? Math.max(1, Math.round(townDwellings * 0.87))
          : townDwellings,
      // The castle's precinct and the open ground before it take the houses' land too, as on a synthesized site
      // (`townCastleM2` below): a bastioned citadel's esplanade alone took a quarter of a town's wall (burg 211). Its
      // esplanade is counted only for the castle that will stand as one: on the wall's edge, in its style.
      bastionedCastle = expectedBastionedCastle(
        { castle: wall.castle, settlement: wall.settlement, seed },
        period,
        settings.descriptor.civilization
      ),
      castleLandM2 = (radius: number) => {
        if (compound) return castleM2;
        if (!wall.castle || wall.wall === "none") return 0;
        const side = Math.sqrt(castleSizeArea(radius <= 120 ? "small" : "standard")),
          glacis = castleGlacisWidth(side, bastionedCastle);
        return (side + 2 * glacis) ** 2 * (wall.wall === "bastioned" ? 1 : CASTLE_LAND_INSIDE_SHARE);
      },
      need = fitBastions(() => {
        const housing =
          walledScale(housingDwellings) *
          meshlessCityRadius(
            housingDwellings,
            expectedVectorHouseStoreys(period, settings, settings.descriptor!.civilization?.tradition),
            input.lotOccupancy!,
            houses * MONASTERY_BLOCK_M2 * CIVIC_LAND_FACTOR + civicM2(),
            burgageLandFactor({ ...settings, historicalPeriod: period })
          );
        return Math.max(
          Math.sqrt(
            housing ** 2 +
              ((facilityM2 / wallShare()) * burgageLandFactor({ ...settings, historicalPeriod: period }, "facility") +
                castleLandM2(housing)) /
                Math.PI
          ),
          compound ? castleReach : 0
        );
      });
    for (let attempt = 0; attempt < 3; attempt++) {
      const probe = onFortBank(town, vectorInputFromDescriptor(descriptor)),
        dry =
          probe.site!.domain.reduce((n, d) => n + regionArea(d), 0) -
          regionBoolean(probe.site!.domain, allVectorWater(probe), "intersection").reduce(
            (n, d) => n + regionArea(d),
            0
          ),
        wanted = Math.PI * need ** 2;
      if (Math.abs(dry - wanted) <= wanted * 0.03) break;
      const radius =
        descriptor.frame.cityRadiusMeters * Math.max(0.6, Math.min(1.6, Math.sqrt(wanted / Math.max(1, dry))));
      descriptor.frame.cityRadiusMeters = radius;
      descriptor.frame.extentMeters = Math.max(descriptor.frame.extentMeters, Math.ceil(radius * 2.4));
    }
    // A walled town on burgage plots houses the rest of its people on the roadside beyond its gates (its growth budget
    // and the plots its blocks leave open): the map reaches far enough for those ribbons, or they stop at its edge.
    if (settings.plotFabric === "burgage" && wall.wall !== "none")
      descriptor.frame.extentMeters = Math.max(
        descriptor.frame.extentMeters,
        Math.ceil(descriptor.frame.cityRadiusMeters * 2 * WALLED_BURGAGE_REACH)
      );
    // A castle town sits on less land than its whole blocks can be fitted to, round its castle and water: it runs on
    // along its road.
    if (settings.plotFabric === "jp-castle-town")
      descriptor.frame.extentMeters = Math.max(
        descriptor.frame.extentMeters,
        Math.ceil(descriptor.frame.cityRadiusMeters * CASTLE_TOWN_FMG_MAP_RADII)
      );
    // A strip town's castle stands beyond its blocks: its way in stays on the map, and so does a town's bank and moat.
    if ((settings.plotFabric === "jp-strip-town" && wall.castle) || hasSogamae(settings))
      descriptor.frame.extentMeters = Math.max(
        descriptor.frame.extentMeters,
        Math.ceil(descriptor.frame.cityRadiusMeters * STRIP_CASTLE_FMG_MAP_RADII)
      );
  }
}
/** Widens an FMG city's map to its generation range. */
function widenFmgMap(town: EditorTown, site: EditorSite) {
  const { settings, frameLimit, villagePlan, worksMap } = town;
  const { descriptor } = site;
  // An FMG city is generated on as much of the window FMG exported as its generation range takes (plan §10, W2c):
  // the descriptor's roads, rivers and coast reach that window, wider than the map the editor fits the town in. A
  // roadside village keeps its map, which already reaches as far as its roads must run.
  if (descriptor && settings.descriptor && !villagePlan) {
    const exported = descriptor.regionalContext
        ? requiredSiteExtent(descriptor.regionalContext.coverageBounds)
        : descriptor.frame.extentMeters,
      townMap = Math.max(
        descriptor.frame.extentMeters,
        Math.min(exported, Math.ceil(worksMap(descriptor.frame.cityRadiusMeters)))
      );
    site.span = {
      town: townMap,
      range: Math.max(townMap, Math.min(exported, frameLimit * descriptor.frame.cityRadiusMeters))
    };
    descriptor.frame.extentMeters = site.span.range;
  }
}
/** Settles `site.descriptor` before any document is built from it. */
export function settleDescriptor(town: EditorTown, needs: LandNeeds, site: EditorSite) {
  site.descriptor = siteDescriptor(town, site);
  widenVillageMap(town, site);
  fitSynthesizedSite(town, needs, site);
  dateDescriptor(town, site);
  fitFmgSite(town, needs, site);
  widenFmgMap(town, site);
}
