import { monasteryCountFor, monasteryKindsFor } from "@/city-editor/generators/aerialLandmarks";
import { burgageLandFactor } from "@/city-editor/generators/burgage/profiles";
import { isCompactV2Fabric, isSubdividedFabric } from "@/city-editor/generators/compactBlocks";
import { facilityMonasteryKinds, requestedFacilityCounts } from "@/city-editor/generators/facilitySettings";
import { bastionEra } from "@/city-editor/generators/generation/skeleton/wallShapes";
import { economyHorseMills } from "@/city-editor/generators/populationFacilityRequests";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { vectorFeature } from "@/city-editor/generators/vector/generation/castleChoice";
import { castleGlacisWidth } from "@/city-editor/generators/vector/generation/castleGlacis";
import { castleSizeArea } from "@/city-editor/generators/vector/generation/castleProfile";
import { vectorCivicLayout, vectorCivicPlan } from "@/city-editor/generators/vector/generation/civic";
import {
  vectorFacilityCulture,
  vectorTownFaith,
  vectorTownProfile
} from "@/city-editor/generators/vector/generation/housingCulture";
import { expectedVectorHouseStoreys } from "@/city-editor/generators/vector/generation/housingHeights";
import { vectorFacilityLand } from "@/city-editor/generators/vector/generation/suburbs";
import { MESHLESS_SITE_RIM_METERS, meshlessCityRadius } from "@/city-editor/generators/vector/generation/urbanSizing";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { PopulationGenerationSettings } from "@/city-editor/types/contracts/population";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { getUrbanDwellings } from "@/utils/urbanDwellings";
import { buildSite } from "./buildSite";
import { CASTLE_LAND_INSIDE_SHARE, CIVIC_LAND_FACTOR, type LandNeeds, MONASTERY_BLOCK_M2 } from "./landNeeds";
import type { EditorSite } from "./siteMaps";
import type { EditorTown } from "./town";

/** The site of a village without a church to size it. Its river runs at a share of this from the centre and its far road
 * starts within it: on a smaller one the river lay over the meeting of the roads, and no road crossed it. */
const LEAST_CHURCHLESS_VILLAGE_METERS = 90;

/** The editor's own plain site, sized for the lots and works it will hold. */
export function standaloneSite(
  town: EditorTown,
  needs: LandNeeds,
  site: EditorSite,
  population: PopulationGenerationSettings
): VectorCityDocument {
  const { settings, mining, village, input, period, civicOptions, wall, fort } = town;
  const { housed, castleM2, castleReach, facilityLand, parishM2, wallShare, walledScale, fitBastions } = needs;
  // The mesh plan sizes cells for the mesh editor's lots. The native site is sized for the CE perimeter lots it
  // will actually hold at the chosen occupancy, plus the land the civic centre takes before any lot.
  // A synthetic site is at least 30 m across its radius.
  // On compact-v2 walled towns with population facilities, facilities themselves provide ~13–15% of dwellings;
  // discounting housing dwellings avoids oversizing the wall and leaving empty perimeter blocks inside.
  const compactV2WalledDwellings = (dwellings: number) =>
    (isCompactV2Fabric(settings.plotFabric) || isSubdividedFabric(settings.plotFabric)) &&
    wall.wall !== "none" &&
    settings.facilityLayout === "population"
      ? Math.max(1, Math.round(dwellings * 0.87))
      : dwellings;
  const size = (reservedM2: number, facilityLandM2 = 0) => {
    const rawDwellings = getUrbanDwellings(housed(population.targetPopulation)),
      housingDwellings = compactV2WalledDwellings(rawDwellings);
    const radius =
      walledScale(housingDwellings) *
      meshlessCityRadius(
        housingDwellings,
        expectedVectorHouseStoreys(period, settings, settings.descriptor?.civilization?.tradition),
        input.lotOccupancy,
        reservedM2,
        burgageLandFactor({ ...settings, historicalPeriod: period })
      );
    // The facilities' parcels are measured land, not an estimate the fill correction trims: they are added whole,
    // widened by the wall shape as the rest is.
    const shape = 1 / wallShare();
    // On burgage plots a facility takes whole plots, its yard with it (plan §6).
    return Math.max(
      30,
      Math.sqrt(
        radius ** 2 +
          (facilityLandM2 * shape * burgageLandFactor({ ...settings, historicalPeriod: period }, "facility")) / Math.PI
      )
    );
  };
  // The village's site is its centre: the church, the plaza and the junction of its roads. It is sized for them
  // alone, with no first pass for the houses' land.
  if (village)
    return buildSite(
      town,
      site,
      Math.max(
        plotRegionOf(settings.plotFabric) === "japan" ? LEAST_CHURCHLESS_VILLAGE_METERS : 40,
        vectorCivicLayout(population.targetPopulation, civicOptions).radiusMeters + MESHLESS_SITE_RIM_METERS
      )
    );
  // The first pass leaves the civic centre out: on a site sized for houses alone it may not fit yet.
  const first = buildSite(
    town,
    site,
    fitBastions(() => size(0)),
    false
  );
  // A walled town's castle takes its precinct and the open ground before it from the houses' land (castle overhaul,
  // 2026-11-27): sized as the castle will be on this radius, most of it inside the town (a castle on the town wall
  // stands partly outside it).
  const townCastleM2 = (() => {
    if (!wall.castle || fort || wall.wall === "none") return 0;
    const centre = first.site!.center,
      radius = Math.max(
        ...first.site!.domain.flatMap(d => d.outer.map(p => Math.hypot(p[0] - centre[0], p[1] - centre[1])))
      ),
      side = Math.sqrt(castleSizeArea(radius <= 120 ? "small" : "standard")),
      glacis = castleGlacisWidth(side, bastionEra(period));
    // A bastioned town's citadel keeps its esplanade inside the trace, where the town has no roadside to grow onto.
    return (side + 2 * glacis) ** 2 * (wall.wall === "bastioned" ? 1 : CASTLE_LAND_INSIDE_SHARE);
  })();
  const reserved = [
    // Fortress works lie outside the built-up disc and take none of its land.
    ...featureReservations(
      first.environment ? { ...first, environment: { ...first.environment, defenses: undefined } } : first
    ),
    ...Object.values(first.regions).filter(r => r.kind === "reservation"),
    ...Object.values(first.placements).map(p => p.site)
  ].reduce((n, r) => n + regionArea({ outer: r.outer, holes: r.holes }), 0);
  const civic = vectorCivicLayout(
    housed(population.targetPopulation),
    civicOptions,
    vectorCivicPlan(first, civicOptions)?.plan
  );
  // Population facilities inside the town take its land before any house (facility mode).
  const facilityM2 = facilityLand(
    vectorFacilityLand(
      housed(population.targetPopulation),
      period,
      vectorFeature(settings, "port"),
      settings.facilityLayout,
      vectorFacilityCulture(vectorTownProfile(first), settings),
      economyHorseMills(settings.descriptor?.economy),
      mining
    ).coreM2
  );
  // The religious houses the skeleton will found take whole blocks of the houses' land too (P6c); a walled town's
  // abbey stands outside the walls.
  const walled = wall.wall !== "none",
    houses = facilityMonasteryKinds(
      monasteryKindsFor(vectorTownFaith(settings.descriptor, settings.plotFabric), period, walled).slice(
        0,
        monasteryCountFor(getUrbanDwellings(housed(population.targetPopulation)), period)
      ),
      requestedFacilityCounts(settings)
    ).filter(kind => !(kind === "abbey" && walled)).length;
  if (!reserved && !castleM2 && !townCastleM2 && !civic.specs.length && !houses)
    return buildSite(
      town,
      site,
      fitBastions(() => size(0, facilityM2))
    );
  // The civic centre takes its area from the houses' land, and more: lots stop short of its setbacks and the
  // streets that front it. Its farthest corner must stay inside the rim.
  return buildSite(
    town,
    site,
    fitBastions(() =>
      Math.max(
        size(
          reserved +
            castleM2 +
            townCastleM2 +
            (civic.areaM2 + houses * MONASTERY_BLOCK_M2) * CIVIC_LAND_FACTOR +
            parishM2(undefined),
          facilityM2
        ),
        civic.radiusMeters + MESHLESS_SITE_RIM_METERS,
        castleReach
      )
    )
  );
}
