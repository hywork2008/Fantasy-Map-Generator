import { monasteryCountFor, monasteryKindsFor } from "@/city-editor/generators/aerialLandmarks";
import { supportsBuildingHeightVariation } from "@/city-editor/generators/buildingHeightPolicy";
import { burgageLandFactor } from "@/city-editor/generators/burgage/profiles";
import { isCompactV2Fabric, isSubdividedFabric } from "@/city-editor/generators/compactBlocks";
import { facilityMonasteryKinds, requestedFacilityCounts } from "@/city-editor/generators/facilitySettings";
import { bastionEra } from "@/city-editor/generators/generation/skeleton/wallShapes";
import { economyHorseMills } from "@/city-editor/generators/populationFacilityRequests";
import { planPopulation } from "@/city-editor/generators/populationPlan";
import { riverSettings } from "@/city-editor/generators/site/siteConfig";
import { synthSite } from "@/city-editor/generators/site/synthSite";
import {
  caravanseraiLandM2,
  compoundSupportDwellings,
  compoundSupportPopulation,
  isVectorCompoundGroup,
  monasteryLandM2,
  tradingPostLandM2
} from "@/city-editor/generators/vector/compound/support";
import { rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import {
  containsRegion,
  regionArea,
  regionBoolean,
  type VectorPolygon
} from "@/city-editor/generators/vector/geometry/regions";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { applyFortStrongholdRelief, settingsRelief } from "@/city-editor/generators/vector/relief";
import type { CityDocument } from "@/city-editor/types/document";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { MESHLESS_GENERATION_RANGE_RADII, requiredSiteExtent } from "@/utils/requiredSiteBounds";
import { getUrbanDwellings } from "@/utils/urbanDwellings";
import {
  castleGlacisWidth,
  castleSizeArea,
  EXPECTED_CASTLE_QUARTERS,
  expectedBastionedCastle,
  garrisonCastleSize,
  vectorCastleProfile
} from "./castle";
import { fortKeepsToItsBank, vectorFeature } from "./castleChoice";
import { seedVectorCivicCentre, vectorBurial, vectorCivicLayout } from "./civic";
import { curveSynthesizedRivers } from "./curvedRivers";
import { fortTargetPrecinctArea, supportsFortMultiWard } from "./fortCurtain";
import { fortifyVectorInput } from "./fortress";
import { vectorGrowthBudget } from "./growthPlan";
import { chosenHousingCulture, townProfileFor, vectorTownCulture, vectorTownProfile } from "./housingCulture";
import { expectedVectorHouseStoreys } from "./housingHeights";
import { syntheticVectorInput, vectorInputFromDescriptor } from "./input";
import { rerouteApproachesOnRelief } from "./reliefRoutes";
import { isRoadsideVillagePlan, resolveVectorSettlementGroup, usesCompoundEngine } from "./settlementGroup";
import { vectorFacilityLand } from "./suburbs";
import { bridgeSyntheticCrossings } from "./syntheticCrossings";
import { MESHLESS_SITE_RIM_METERS, meshlessCityRadius, meshlessSiteFillScale } from "./urbanSizing";
import { layVillageStreet, villageHalfExtentMeters, villageReachMeters } from "./villagePlan";
import { isVectorWallShape, vectorBastionCount, vectorWallAreaShare, vectorWallChoice } from "./wallShape";

export interface VectorEditorGenerationInput {
  seed: string;
  settings: GenerationSettings;
  frame: CityDocument["frame"];
  /** Meshless lot occupancy: the native site is sized so its CE lots at this occupancy hold the population. */
  lotOccupancy?: number;
  /**
   * The map widened by this factor over the one the town's size gives (docs/plan/ce-meshless-widened-frame.md §5),
   * 1 or absent keeps it, and it stops at the generation range (`frameLimit`; an FMG city's also at the window FMG
   * exported).
   */
  frameScale?: number;
  /**
   * The generation range in site radii (plan §5, decision 4; absent: 10): the town is generated whole on a map this
   * wide (an FMG city's at most the window FMG exported; a roadside village's is its map) and then cut to its map
   * (§10.2), so the same town stands on any map up to it.
   */
  frameLimit?: number;
}

/** Half the frame of a walled native town in site radii: the frame spans 2.5 wall diameters (about 900 m for 5,000
 * people inside a 350 m wall), as wide as the mesh editor's suburbs and outskirts facilities need. */
const WALLED_REACH = 2.5;
/** The default generation range of a standalone town in site radii (docs/plan/ce-meshless-widened-frame.md §5). */
export const DEFAULT_VECTOR_FRAME_LIMIT = MESHLESS_GENERATION_RANGE_RADII;
/** Half the frame of a walled FMG town on burgage plots in site radii: wide enough for the roadside beyond its gates
 * to house the people its wall does not (its growth budget, and the land its blocks leave open behind single rows of
 * plots). The least value at which the nine walled burgage villages of the two measured maps housed everyone their
 * roadside had to (2026-12-05; at 3 one still left 3 dwellings, at 2.5 two left 25). */
const WALLED_BURGAGE_REACH = 3.5;

/** An FMG road's width as the generator lays it (`DEFAULT_VECTOR_GENERATION.roadWidthMeters`). */
const FMG_ROAD_WIDTH_METERS = 5;

/** Housing land lost per square metre of civic precinct, counting its setbacks and fronting streets. */
const CIVIC_LAND_FACTOR = 1.5;

/** Land a fort's camp takes a person (docs/plan/ce-meshless-burg-group-generation.md §5.2.1 (b), step 4): a 24-man
 * barrack of 18 × 8 m, its yard and its frontage on the road come to about 25 m² a man. Only a castle whose size the
 * user fixed keeps a camp (docs/plan/ce-meshless-fort-structure-and-relief.md §6.2): one sized to its garrison houses
 * them all within its curtain. */
const FORT_CAMP_LAND_M2_PER_PERSON = 25;
/** How far a fort's curtain reaches from its centre, per metre of its precinct's side: a square's half diagonal and a
 * little for an irregular trace. The stronghold's brow is drawn around it. */
const STRONGHOLD_CURTAIN_REACH = 0.72;

/** The standalone default uses native input geometry, never a mesh or a legacy city conversion. */
/** The land block a religious house takes: its precinct (about 4,000–5,600 m²) with its street verges. */
const MONASTERY_BLOCK_M2 = 5500;

/**
 * The approach bearings a standalone town is asked to take (the mesh editor's `streets.manualBearings` with the far
 * end `manualBearings`): compass degrees, normalised to [0, 360). An FMG city keeps its own roads.
 */
export function manualRoadBearings(settings: GenerationSettings): number[] | undefined {
  const streets = settings.streets;
  if (settings.descriptor || streets?.farNode !== "manualBearings") return undefined;
  const bearings = (streets.manualBearings ?? []).filter(Number.isFinite).map(b => ((b % 360) + 360) % 360);
  return bearings.length ? bearings : undefined;
}

export function vectorInputFromEditor(request: VectorEditorGenerationInput) {
  const { settings, seed } = request;
  const frameScale = request.frameScale ?? 1;
  if (!Number.isFinite(frameScale) || frameScale < 1) throw new Error("frame-scale");
  const frameLimit = request.frameLimit ?? DEFAULT_VECTOR_FRAME_LIMIT;
  if (!Number.isFinite(frameLimit) || frameLimit < 1 || frameLimit > 40) throw new Error("frame-limit");
  const bearings = manualRoadBearings(settings);
  // A roadside village is laid along its approaches, not on a round site (ce-meshless-roadside-burgage-village.md
  // §5.1): its site holds only the centre, and its map reaches as far as its roads must run.
  // A compound (docs/plan/ce-meshless-burg-group-generation.md §4.0) is laid out by its own engine, whatever its plot
  // pattern: never as a roadside village.
  const group = resolveVectorSettlementGroup(settings),
    compound = usesCompoundEngine(group) && isVectorCompoundGroup(group) ? group : undefined,
    villagePlan = isRoadsideVillagePlan(settings) && !compound;
  const village = villagePlan && !settings.descriptor;
  const input =
    village && settings.population
      ? {
          ...request,
          frame: {
            ...request.frame,
            extentMeters: Math.max(
              request.frame.extentMeters,
              Math.ceil(2 * villageHalfExtentMeters(getUrbanDwellings(settings.population.targetPopulation)))
            )
          }
        }
      : request;
  const period = settings.historicalPeriod ?? settings.descriptor?.historicalPeriod ?? "ageOfExploration";
  // The burial culture sites the cemetery: beside the church, outside the town or on a bank (P6a).
  const burial = vectorBurial(settings.burialProfile ?? settings.descriptor?.burialProfile, period),
    // An FMG city's plaza and temple are its own (the burg's flags, as the mesh editor's programme reads them).
    civicOptions = {
      ...settings.config.features,
      ...(settings.descriptor
        ? { plaza: settings.descriptor.burg.plaza, temple: settings.descriptor.burg.temple }
        : {}),
      // A hamlet has no plaza; a capital's plaza is wider, its church a large one, and without its castle a palace
      // or government hall stands on its plaza (docs/plan/ce-meshless-burg-group-generation.md §5.2.5).
      ...(group === "hamlet" ? { plaza: false } : {}),
      ...(group === "capital" ? { capital: true, palace: !vectorFeature(settings, "citadel") } : {}),
      // An isolated fort has no parish church or village around it, so it does not place a standalone cemetery
      // (historical placement: burials belong to a parish churchyard or the castle's own chapel).
      burial: group === "fort" ? "none" : burial.site
    };
  const frame = settings.population
    ? planPopulation(
        settings.population,
        period,
        input.frame.extentMeters,
        settings.buildingHeightPolicy?.version === 1 &&
          supportsBuildingHeightVariation(period, settings.descriptor?.civilization?.tradition)
          ? 1
          : undefined,
        settings.housingAreaScale ?? 1
      )
    : input.frame;
  const native =
    !settings.descriptor &&
    settings.config.coast === "none" &&
    !settings.config.relief &&
    settings.config.rivers.length <= 1 &&
    riverSettings(settings.config).every(
      r => r.placement === "through" && (r.form === "straight" || r.form === "gentle")
    );
  // A wall shape narrower than the round site it is drawn in would leave the houses it was sized for outside it:
  // the site grows so the walled area matches (P4a). A walled town is sized to fill its interior (gate-ribbon §3.6);
  // what the estimate misses goes to the roadside beyond the gates.
  const wall = vectorWallChoice(settings, seed, period, input.frame.extentMeters),
    // A bastioned wall left to the generator takes as many bastions as its size needs, and the count sets the share
    // of the wall the bastions take: resolved on the site's radius (`fitBastions`), as the pipeline will.
    autoBastions = wall.wall === "bastioned" && wall.wallSides === undefined;
  // A fort's people live in its castle and a few huts before its gate (docs/plan/ce-meshless-burg-group-generation.md
  // §5.2.1): the site is sized for the huts as houses and for the castle's precinct. A castle left to the generator
  // grows its curtain to quarter its whole garrison (docs/plan/ce-meshless-fort-structure-and-relief.md §3.2, §6.1),
  // so it takes no camp land; one whose size the user fixed keeps the camp of those it is not expected to quarter
  // (§6.2). A fort has no plaza, no parish church and no town facilities: its chapel is the castle's.
  // A monastery's, caravanserai's or trading post's people live in its precinct and outer court, its hans and
  // corrals, or its palisaded court and seasonal camp, and a few huts (§5.2.2–§5.2.4): the site is sized for those huts
  // and the compound's land, with no plaza, parish church, churchyard or town facilities.
  const fort = wall.settlement === "fort",
    housed = (population: number) =>
      compound ? compoundSupportPopulation(population, compoundSupportDwellings(compound, population)) : population,
    garrison = fort ? wall.castle?.garrison : undefined,
    fixedCastleSize = wall.castle?.size && wall.castle.size !== "auto" ? wall.castle.size : undefined,
    castleSize = garrison !== undefined ? (fixedCastleSize ?? garrisonCastleSize(garrison)) : undefined,
    fortPrecinctM2 =
      fort && garrison !== undefined && !fixedCastleSize
        ? fortTargetPrecinctArea(garrison, {
            moat: !!wall.castle?.moat,
            bastioned: expectedBastionedCastle({ ...wall, seed }, period, settings.descriptor?.civilization)
          })
        : 0,
    castleM2 =
      castleSize && garrison !== undefined
        ? fixedCastleSize
          ? castleSizeArea(castleSize) +
            Math.max(0, garrison - EXPECTED_CASTLE_QUARTERS[castleSize]) * FORT_CAMP_LAND_M2_PER_PERSON
          : Math.max(castleSizeArea(castleSize), fortPrecinctM2)
        : compound && compound !== "fort" && settings.population
          ? { monastery: monasteryLandM2, caravanserai: caravanseraiLandM2, trading_post: tradingPostLandM2 }[compound](
              settings.population.targetPopulation
            )
          : 0,
    facilityLand = (land: number) => (compound ? 0 : land),
    // A monastery's church is its worship and its graveyard lies in its outer court; a caravanserai's prayer is in its
    // han's court, a trading post's is its factor's: no civic centre at all, a fort's graveyard alone kept.
    civicCentre = !compound || compound === "fort";
  if (compound) {
    civicOptions.plaza = false;
    civicOptions.temple = false;
  }
  // The fort's castle stands beside the meeting of its roads (`reserveVectorCastle`'s central sites start 0.6 of its
  // side out): the site reaches past its far corner.
  /** The share of a walled town's castle land that lies inside the town. */
  const CASTLE_LAND_INSIDE_SHARE = 0.7;
  const castleReach = Math.sqrt(castleM2) * (0.6 + Math.SQRT1_2) + MESHLESS_SITE_RIM_METERS;
  let sides = autoBastions ? vectorBastionCount(seed, 0) : wall.wallSides;
  const wallShare = () => (isVectorWallShape(wall.wall) ? vectorWallAreaShare(seed, wall.wall, sides) : 1),
    walledScale = (dwellings: number) =>
      wall.wall === "none" ? 1 : meshlessSiteFillScale(dwellings) * (1 / Math.sqrt(wallShare()));
  /** Settle the bastion count on the radius `radius` gives for it; the count only grows, so it ends. */
  const fitBastions = (radius: () => number) => {
    if (!autoBastions) return radius();
    for (;;) {
      const r = radius(),
        n = Math.max(sides!, vectorBastionCount(seed, r));
      if (n === sides) return r;
      sides = n;
    }
  };
  // Only a site sized for its own lots (meshless occupancy) takes its own frame; a mesh-sized one keeps the mesh map's.
  const ownFrame = wall.wall !== "none" && input.lotOccupancy !== undefined && !!settings.population;
  // A synthesized site's meandering rivers are laid as smooth curves through the town (curvedRivers.ts). Its frame
  // follows the native site's: two and a half wall diameters for a walled town, otherwise at least the editor's map,
  // so the coast, rivers and approaches are synthesized out to that edge.
  // A standalone town is generated whole on its generation range and cut to its map afterwards (plan §10.2): the map
  // its size gives (`town`), the range (`range`, at least that map) and the map asked for, at most the range.
  let span: { town: number; range: number } | undefined;
  const generationSpan = (town: number, radius: number) => {
    // A roadside village's map reaches as far as its roads must run.
    span = village ? { town, range: town } : { town, range: Math.max(town, frameLimit * radius) };
    return span;
  };
  const synthesize = (siteFrame: typeof frame) => {
    const town = ownFrame
        ? siteFrame.cityRadiusMeters * 2 * WALLED_REACH
        : Math.max(input.frame.extentMeters, siteFrame.extentMeters, siteFrame.cityRadiusMeters * 3),
      { range } = generationSpan(town, siteFrame.cityRadiusMeters);
    const site = synthSite("largeTown", settings.config, seed, {
      ...siteFrame,
      ...(bearings ? { roadBearings: bearings } : {}),
      extentMeters: range,
      townExtentMeters: town
    });
    curveSynthesizedRivers(site, settings.config, seed);
    return site;
  };
  const curvedRivers = !settings.descriptor;
  /** The housing land the civic centre takes on a site laid without it, as on the native site (P9d). */
  const civicM2 = () =>
    settings.population
      ? vectorCivicLayout(housed(settings.population.targetPopulation), civicOptions).areaM2 * CIVIC_LAND_FACTOR
      : 0;
  let descriptor = native ? undefined : structuredClone(settings.descriptor ?? synthesize(frame));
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
  /** A fort that keeps to its own bank holds the dry land on its centre's side alone: no road of it reaches beyond. */
  const onFortBank = (doc: VectorCityDocument) => {
    const site = doc.site;
    if (!site || !fortKeepsToItsBank(fort, site)) return doc;
    const water = allVectorWater(doc);
    if (!water.length) return doc;
    const home = regionBoolean(site.domain, water, "difference").filter(p => containsRegion([p], site.center));
    if (home.length) site.domain = home;
    return doc;
  };
  // A synthesized coast or river takes land from the round site the population was planned on. The site is
  // synthesized again on a larger frame until its dry land holds the CE perimeter lots it needs (P5a).
  if (descriptor && !settings.descriptor && settings.population && input.lotOccupancy !== undefined) {
    const dwellings = getUrbanDwellings(settings.population.targetPopulation),
      need =
        Math.PI *
        fitBastions(
          () =>
            walledScale(dwellings) *
            meshlessCityRadius(
              dwellings,
              expectedVectorHouseStoreys(period, settings, undefined),
              input.lotOccupancy!,
              civicM2(),
              burgageLandFactor(settings)
            )
        ) **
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
      descriptor = synthesize({
        ...frame,
        cityRadiusMeters: frame.cityRadiusMeters * scale,
        extentMeters: Math.max(frame.extentMeters, frame.cityRadiusMeters * scale * 3)
      });
    }
  }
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
  // The editor's own plain site, its river straight or a gentle meander (the approaches keep to the town's bank but
  // one, which meets the river square).
  const plainForm = riverSettings(settings.config)[0]?.form === "gentle" ? "gentle" : "straight";
  const plainSite = (radius: number, civic: boolean) => {
    const town = ownFrame
        ? radius * 2 * WALLED_REACH
        : Math.max(radius * 3, input.frame.extentMeters, frame.extentMeters),
      { range } = generationSpan(town, radius);
    const site = syntheticVectorInput(
      seed,
      radius,
      settings.config.rivers.length > 0,
      true,
      civic
        ? vectorCivicLayout(settings.population?.targetPopulation ?? 5000, civicOptions).specs.map(
            s => s.boundary.outer
          )
        : [],
      ownFrame ? WALLED_REACH : undefined,
      plainForm,
      // The generation range: the river and approaches reach its edge, laid as on the map the town's size gives.
      range,
      bearings
    );
    return site;
  };
  // A standalone town's relief comes from its settings; an FMG city keeps the map's heights (P8a). Approaches too
  // steep for carts are then re-laid to wind up the slope (P8d).
  // For `fort` settlements, `fortStrongholdRelief` builds broad two-tier terrain (or overlays zero-mean 65x65 detail
  // onto FMG's 17x17 lattice) unless disabled via `fortTerrain: "off"` or explicit `terrainField.template`.
  const applyRelief = (doc: VectorCityDocument, rerouteRoads = true) => {
    if (fort) {
      const castleStyle = vectorCastleProfile(doc, { castle: wall.castle, settlement: "fort" }, false).profile.style;
      // The blueprint stands the castle where its brow takes the curtain: a square of the precinct's area reaches
      // `STRONGHOLD_CURTAIN_REACH` of its side from its centre (docs/plan/ce-meshless-fort-steep-stronghold-relief.md
      // §7.3). The ground is built to it, so nothing is searched for or shifted afterwards (§4.1, §7.4).
      const precinctM2 = fortPrecinctM2 || (castleSize ? castleSizeArea(castleSize) : 2200);
      const stronghold = applyFortStrongholdRelief(doc, settings, seed, {
        castleStyle,
        castleRadiusMeters: Math.max(24, Math.sqrt(precinctM2) * STRONGHOLD_CURTAIN_REACH),
        multiWard: supportsFortMultiWard(castleStyle, garrison ?? 100)
      });
      if (stronghold) {
        if (!settings.descriptor && doc.site) {
          const b = stronghold.blueprint,
            browReach = Math.max(...b.brow.map(p => Math.hypot(p[0] - b.castlePoint[0], p[1] - b.castlePoint[1])));
          // Shift the road hub to `foothillHub` while the castle takes the centre (redesign §4.1–4.2).
          doc.site.center = [b.hub[0], b.hub[1]];
          // Replace the population-sized circular urban disk with a compact fort domain covering the castle summit,
          // the descent corridor, and the foothill hub apron (redesign §4.1, §8 decision 2A).
          const makeDisk = (c: Point, r: number): VectorPolygon => ({
            outer: Array.from({ length: 32 }, (_, i): Point => {
              const a = (i / 32) * Math.PI * 2;
              return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r];
            }),
            holes: []
          });
          const castleDiskRadius = Math.max(browReach + 24, 72),
            castleDisk = makeDisk(b.castlePoint, castleDiskRadius),
            footDisk = makeDisk(b.hub, 58),
            dx = b.hub[0] - b.castlePoint[0],
            dy = b.hub[1] - b.castlePoint[1],
            distToHub = Math.hypot(dx, dy) || 1,
            nx = (-dy / distToHub) * 42,
            ny = (dx / distToHub) * 42,
            corridor: VectorPolygon = {
              outer: [
                [b.castlePoint[0] + nx, b.castlePoint[1] + ny],
                [b.hub[0] + nx, b.hub[1] + ny],
                [b.hub[0] - nx, b.hub[1] - ny],
                [b.castlePoint[0] - nx, b.castlePoint[1] - ny]
              ],
              holes: []
            };
          const water = allVectorWater(doc);
          try {
            const combined = regionBoolean(regionBoolean([castleDisk], [footDisk], "union"), [corridor], "union"),
              dryCompact = water.length ? regionBoolean(combined, water, "difference") : combined;
            if (
              dryCompact.length &&
              containsRegion(dryCompact, doc.site.center) &&
              containsRegion(dryCompact, b.castlePoint)
            ) {
              doc.site.domain = dryCompact;
            }
          } catch {
            // keep existing domain if boolean fails
          }
          if (rerouteRoads) {
            const siteCenter = doc.site.center,
              siteRadius = Math.max(
                60,
                ...doc.site.domain.flatMap(d =>
                  d.outer.map(p => Math.hypot(p[0] - siteCenter[0], p[1] - siteCenter[1]))
                )
              ),
              avoidRadius = Math.max(
                browReach + 20,
                Math.min(distToHub - 55, Math.max(browReach + 30, b.summitRise * 0.45))
              );
            const relaidIds = new Set(
              rerouteApproachesOnRelief(doc, Math.min(frame.cityRadiusMeters * 0.9, siteRadius * 0.75), {
                foothillHub: b.hub,
                avoidZone: { center: b.castlePoint, radiusMeters: avoidRadius },
                boundsPadMeters: 360,
                maxExpansions: 55_000
              })
            );
            // Drop orphaned cross-river / sea-stub imported roads that could not route to `foothillHub`, preventing
            // dangling road stubs on the far bank or old `[0, 0]`-aimed stubs piercing the castle hill.
            if (relaidIds.size > 0) {
              const removed = new Set<string>();
              for (const path of Object.values(doc.paths)) {
                if (path.role !== "road" || relaidIds.has(path.id)) continue;
                if (path.origin !== "imported" && !path.id.startsWith("auto-bridge-road:")) continue;
                removed.add(path.id);
              }
              if (removed.size > 0) {
                for (const id of removed) delete doc.paths[id];
                doc.site.fixedPaths = doc.site.fixedPaths.filter(p => !removed.has(p.id));
                for (const [bid, bridge] of Object.entries(doc.connections.bridges)) {
                  if (removed.has(bridge.roadPathId)) delete doc.connections.bridges[bid];
                }
                for (const [nid, node] of Object.entries(doc.connections.nodes)) {
                  node.anchors = node.anchors.filter(a => !removed.has(a.pathId));
                  if (!node.anchors.length) delete doc.connections.nodes[nid];
                }
                for (const [eid, edge] of Object.entries(doc.connections.edges)) {
                  if (removed.has(edge.pathId)) delete doc.connections.edges[eid];
                }
                rebuildRoadGraph(doc);
              }
            }
          }
        }
        return;
      }
    }
    if (settings.descriptor) return;
    const relief = settingsRelief(doc, settings, seed, frame.cityRadiusMeters);
    if (!relief) return;
    doc.environment = { ...(doc.environment ?? { features: {}, hidden: [] }), relief };
    if (rerouteRoads) rerouteApproachesOnRelief(doc, frame.cityRadiusMeters * 1.4);
  };
  /** A bastioned town on an FMG city or a synthesized coast or river (P9h-4), as on the plain site below. */
  const fortifiedIfAsked = (doc: VectorCityDocument) => {
    if (!settings.townFortification || village) return doc;
    const fortified = fortifyVectorInput(doc, settings, seed);
    if ("failure" in fortified) throw new Error(fortified.failure);
    return fortified.document;
  };
  /** An FMG village reached only by sea takes a street along its shore to lay its tofts on (`layVillageStreet`). */
  const withVillageStreet = (doc: VectorCityDocument) => {
    // A compound reached only by sea takes the same street as its axis (plan §4.2 (C) 3).
    if ((villagePlan || compound) && settings.population)
      layVillageStreet(doc, villageReachMeters(getUrbanDwellings(settings.population.targetPopulation)));
    return doc;
  };
  const build = (radius: number, civic = true) => {
    let doc = descriptor
      ? // A synthesized site's roads run over its rivers; an FMG city's bring their certified crossings (P5a).
        settings.descriptor
        ? fortifiedIfAsked(withVillageStreet(onFortBank(vectorInputFromDescriptor(descriptor))))
        : // A bastioned town's routes cross the rivers where the fortress planner squared them (P9h-4).
          settings.townFortification && !village
          ? fortifiedIfAsked(vectorInputFromDescriptor(descriptor, { curvedRivers }))
          : bridgeSyntheticCrossings(vectorInputFromDescriptor(descriptor, { curvedRivers }))
      : plainSite(radius, civic);
    // A town generated wider than its map keeps the map its size gives and the map it is cut to (plan §10.2). One
    // whose range is its map is generated as it was, whatever its multiplier: the map cannot grow past the range.
    if (span && span.range > span.town) {
      doc.frame.extentMeters = Math.max(doc.frame.extentMeters, span.range);
      doc.frame.townExtentMeters = span.town;
      doc.frame.mapExtentMeters = Math.min(doc.frame.extentMeters, span.town * frameScale);
    }
    doc.recipe.seed = seed;
    doc.context.historicalPeriod = period;
    doc.context.targetPopulation = settings.population?.targetPopulation ?? descriptor?.burg.population ?? 5000;
    // Every requested setting is kept with the city, including those meshless cannot generate yet.
    const { descriptor: _descriptor, ...requested } = settings;
    // Saved as plain JSON: a setting cleared to undefined (uniform heights, no limit) is simply absent.
    doc.context.requestedSettings = JSON.parse(JSON.stringify(requested));
    if (native) {
      // Whole-cell admission leaves a partial-cell rim in mesh first. The continuous
      // site reserves one third of the same street-cell width as its boundary margin.
      // A walled town's frame is its own: two and a half wall diameters, so the roadside beyond the gates has room to
      // grow out along the approaches without the mesh map's preset (too tight at tiny, needlessly wide at small).
      doc.frame.extentMeters = ownFrame
        ? doc.frame.extentMeters
        : Math.max(input.frame.extentMeters, frame.extentMeters, doc.frame.extentMeters);
      doc.site!.id = "standalone-ce-site";
      // Before the fortress routes and the civic centre are laid on the approaches.
      applyRelief(doc, civic);
      // A bastioned town replaces the approach roads with the fortress routes, so it comes before the civic
      // centre that takes its access from them (P4c).
      if (settings.townFortification && !village) {
        const fortified = fortifyVectorInput(doc, settings, seed);
        if ("failure" in fortified) throw new Error(fortified.failure);
        doc = fortified.document;
      }
      if (civic && civicCentre) seedVectorCivicCentre(doc, civicOptions, burial.profile);
    }
    if (!native) {
      applyRelief(doc, civic);
      // An FMG city or a synthesized site takes its civic centre where its roads and water leave room (P9d).
      if (civic && civicCentre) seedVectorCivicCentre(doc, civicOptions, burial.profile);
    }
    return doc;
  };
  const meshRadius = Math.max(
    30,
    frame.cityRadiusMeters - ("cellWidthMeters" in frame ? frame.cellWidthMeters / 3 : 0)
  );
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
        monasteryKindsFor(settings.descriptor.civilization?.faith, period, wall.wall !== "none").slice(
          0,
          monasteryCountFor(dwellings, period)
        ),
        requestedFacilityCounts(settings)
      ).filter(kind => kind !== "abbey" || wall.wall === "none").length,
      facilityM2 = facilityLand(
        vectorFacilityLand(
          housed(settings.population.targetPopulation),
          period,
          !!descriptor.burg.port,
          settings.facilityLayout,
          vectorTownCulture(townProfileFor(period, chosenHousingCulture(settings), descriptor, seed, settings)),
          economyHorseMills(descriptor.economy)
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
            burgageLandFactor(settings)
          );
        return Math.max(
          Math.sqrt(
            housing ** 2 +
              ((facilityM2 / wallShare()) * burgageLandFactor(settings, "facility") + castleLandM2(housing)) / Math.PI
          ),
          compound ? castleReach : 0
        );
      });
    for (let attempt = 0; attempt < 3; attempt++) {
      const probe = onFortBank(vectorInputFromDescriptor(descriptor)),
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
  }
  // An FMG city is generated on as much of the window FMG exported as its generation range takes (plan §10, W2c):
  // the descriptor's roads, rivers and coast reach that window, wider than the map the editor fits the town in. A
  // roadside village keeps its map, which already reaches as far as its roads must run.
  if (descriptor && settings.descriptor && !villagePlan) {
    const town = descriptor.frame.extentMeters,
      exported = descriptor.regionalContext ? requiredSiteExtent(descriptor.regionalContext.coverageBounds) : town;
    span = { town, range: Math.max(town, Math.min(exported, frameLimit * descriptor.frame.cityRadiusMeters)) };
    descriptor.frame.extentMeters = span.range;
  }
  if (!native || input.lotOccupancy === undefined || !settings.population) {
    let doc = build(meshRadius);
    // An FMG village's site is its civic centre and a road's width more: where several roads meet at its centre (a
    // trading post's crossroads), the centre has no room to step off them. The site is widened until it does (the
    // user's decision 2026-12-05: a trading post keeps its church and market).
    const civicWanted = vectorCivicLayout(settings.population?.targetPopulation ?? 0, civicOptions).specs.length > 0,
      hasCivic = (d: VectorCityDocument) =>
        Object.keys(d.environment?.features ?? {}).some(id => id.startsWith("feature:civic-"));
    if (descriptor && settings.descriptor && villagePlan && civicWanted)
      for (let attempt = 0; attempt < 3 && !hasCivic(doc); attempt++) {
        descriptor.frame.cityRadiusMeters *= 1.3;
        doc = build(meshRadius);
      }
    return doc;
  }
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
    const rawDwellings = getUrbanDwellings(housed(settings.population!.targetPopulation)),
      housingDwellings = compactV2WalledDwellings(rawDwellings);
    const radius =
      walledScale(housingDwellings) *
      meshlessCityRadius(
        housingDwellings,
        expectedVectorHouseStoreys(period, settings, settings.descriptor?.civilization?.tradition),
        input.lotOccupancy,
        reservedM2,
        burgageLandFactor(settings)
      );
    // The facilities' parcels are measured land, not an estimate the fill correction trims: they are added whole,
    // widened by the wall shape as the rest is.
    const shape = 1 / wallShare();
    // On burgage plots a facility takes whole plots, its yard with it (plan §6).
    return Math.max(
      30,
      Math.sqrt(radius ** 2 + (facilityLandM2 * shape * burgageLandFactor(settings, "facility")) / Math.PI)
    );
  };
  // The village's site is its centre: the church, the plaza and the junction of its roads. It is sized for them
  // alone, with no first pass for the houses' land.
  if (village)
    return build(
      Math.max(
        40,
        vectorCivicLayout(settings.population.targetPopulation, civicOptions).radiusMeters + MESHLESS_SITE_RIM_METERS
      )
    );
  // The first pass leaves the civic centre out: on a site sized for houses alone it may not fit yet.
  const first = build(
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
  const civic = vectorCivicLayout(housed(settings.population.targetPopulation), civicOptions);
  // Population facilities inside the town take its land before any house (facility mode).
  const facilityM2 = facilityLand(
    vectorFacilityLand(
      housed(settings.population.targetPopulation),
      period,
      vectorFeature(settings, "port"),
      settings.facilityLayout,
      vectorTownCulture(vectorTownProfile(first)),
      economyHorseMills(settings.descriptor?.economy)
    ).coreM2
  );
  // The religious houses the skeleton will found take whole blocks of the houses' land too (P6c); a walled town's
  // abbey stands outside the walls.
  const walled = wall.wall !== "none",
    houses = facilityMonasteryKinds(
      monasteryKindsFor(settings.descriptor?.civilization?.faith, period, walled).slice(
        0,
        monasteryCountFor(getUrbanDwellings(housed(settings.population.targetPopulation)), period)
      ),
      requestedFacilityCounts(settings)
    ).filter(kind => !(kind === "abbey" && walled)).length;
  if (!reserved && !castleM2 && !townCastleM2 && !civic.specs.length && !houses)
    return build(fitBastions(() => size(0, facilityM2)));
  // The civic centre takes its area from the houses' land, and more: lots stop short of its setbacks and the
  // streets that front it. Its farthest corner must stay inside the rim.
  return build(
    fitBastions(() =>
      Math.max(
        size(
          reserved + castleM2 + townCastleM2 + (civic.areaM2 + houses * MONASTERY_BLOCK_M2) * CIVIC_LAND_FACTOR,
          facilityM2
        ),
        civic.radiusMeters + MESHLESS_SITE_RIM_METERS,
        castleReach
      )
    )
  );
}
