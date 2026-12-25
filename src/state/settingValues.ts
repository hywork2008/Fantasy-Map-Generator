import type { HeightmapTemplateRandomization } from "@/data";
import type { RacePersonNameMapping } from "@/data/racePersonNameConfig";
import type { OceanCurrentClimateMode } from "@/generators/oceanCurrentClimateCorrection";
import type { OceanCurrentDynamics } from "@/generators/oceanCurrentDynamics";
import type { SettlementRebuildPeopleMode, SettlementRebuildShipsMode } from "@/simulation/settlementRebuild";
import type { BiomeRegionProfile } from "@/types/biomeRegion";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import type { HistoricalPeriod } from "@/types/historicalPeriod";
import type {
  ConflictAutonomy,
  EconomyStartMode,
  FrontierPolitySpacing,
  FrontierStartMode,
  HarbourQuayScope,
  InitialSettlementPattern,
  PortCoastPlacement
} from "@/types/WorldState";
import type { ClimateVariabilityMode, ClimateVariabilityStart } from "@/utils/climateVariability";
import type { MapScopeKind } from "@/utils/mapScope";

/**
 * The value of every user setting by name (docs/plan/options-three-sections.md §3.1, K7). Each belongs to
 * one section (`settingsCatalog.ts`), and its value lives in that section's place: the generation request
 * (`generationRequestStore`), the app preferences (`appPreferencesStore`), or the map
 * (`worldContext.options`, read with `mapSetting()`). This type names their values; no store holds them all.
 */
export interface SettingValues {
  // Map settings
  mapWidth: number;
  mapHeight: number;
  seed: string;
  points: number;
  /**
   * Small-world scope (src/utils/mapScope.ts): "province"/"islet" keep the `points` density but
   * shrink the canvas, so the map holds only a province's or one islet's worth of cells.
   */
  mapScope: MapScopeKind;
  /** Total grid cells of a Province-scope map. */
  mapScopeCells: number;
  /** Land grid cells of an Islet-scope map; 0 = random 1–4. */
  isletLandCells: number;
  mapName: string;
  year: number;
  era: string;
  /**
   * Historical-technology backdrop for water/sanitation tech ceilings and other period-flavored
   * generation choices (docs/plan/guns-era.md). Default "lateMedieval" (~1300-1500 Europe), the
   * period of the economy's sources (docs/plan/town-employment-and-poor.md §6); it was
   * "ageOfExploration" before 2026-12-15. Gunpowder-era Goods/military units are independently
   * controlled by `gunpowderEraEnabled` below. The map's starting year is drawn within the
   * period's years (HISTORICAL_PERIOD_YEARS).
   *
   * The 6 values after "ageOfExploration" correspond 1:1 to the Technology Overview dialog's
   * Era 3-8 filter (technologyOverview era labels, docs/plan/technology-development-roadmap.md
   * §3): each seeds every technology-graph node below that era as "diffused" and every node in
   * that era itself as "demonstrated", same mechanism as the legacy 4 values already use for the
   * era-2 gunpowder chain — see HISTORICAL_PERIOD_FRONTIER_ERA in technologyProgress/periodStartStages.ts.
   */
  historicalPeriod: HistoricalPeriod;
  /** Romance diversity options shaping character romantic compatibility */
  romanceDiversityUpbringing: boolean;
  romanceDiversityCommitment: boolean;
  romanceDiversitySkills: boolean;
  romanceDiversityUniqueOffset: boolean;
  /**
   * Debug/override generation option (docs/plan/modern-urban-water-treatment-and-governance.md
   * §11.2/§19): when enabled, cultures/cultureType.ts's `defineCultureType` skips its normal
   * terrain/era/probability-based decision entirely and assigns every culture on the map
   * `CultureType: "Industrial"` — the single highest `modernizationAffinity` prior (0.85, §11.3),
   * guaranteeing Industrial-culture nations (and the generation-time water/sewer infrastructure
   * their affinity seeds — industrialModernWaterworksSeed()/initialTier()'s civic-waterworks bonus)
   * appear regardless of how few/no cells would otherwise roll "Industrial" on their own. Default
   * `false` preserves normal probabilistic culture-type assignment.
   */
  forceIndustrialCultures: boolean;
  template: string;
  /** Restricts unlocked random heightmap selection by the templates' mean land coverage. */
  templateRandomization: HeightmapTemplateRandomization;
  cultures: number;
  culturesSet: string;
  /**
   * Race → person-name sphere (real-world name_base_id) for long-lived character names.
   * Applied when generating High/Dark Fantasy cultures (and any culture with raceKey).
   * Always persisted to localStorage as JSON (`racePersonNameSpheres`).
   */
  racePersonNameSpheres: RacePersonNameMapping;
  /**
   * Race keys enabled for character creation and NPC generation.
   * Persisted to localStorage as JSON (`allowedRaceKeys`).
   */
  allowedRaceKeys: readonly string[];
  statesNumber: number;
  provincesRatio: number;
  sizeVariety: number;
  growthRate: number;
  manors: number;
  religionsNumber: number;
  stateLabelsMode: "auto" | "short" | "full";
  resolveDepressionsSteps: number;
  lakeElevationLimit: number;
  threatCalculation: "additive" | "max" | "nonlinear";
  /**
   * How pack.cells.enclosure (harbor/mooring calmness, 0 = open sea, 100 = fully sheltered) is
   * scored for ocean-connected water cells. All three modes override every lake cell to fully
   * enclosed (100) except "radius" — OceanCurrentsModule never models lake current, so there's
   * no current-derived signal for a lake cell either mode-with-currents could use.
   * - "oceanCurrents": reads the resolved current speed at the cell itself
   *   (grid.cells.currentSpeed). Land-shape-responsive, but almost every cell touching land reads
   *   near-zero speed regardless of whether the shore is a sheltered bay or an exposed open
   *   coastline — a structural no-slip boundary-layer effect of the LBM solve — so this mode
   *   saturates most coastal water toward 100 and gives little spread for siting decisions
   *   right at the shoreline (e.g. harbor placement).
   * - "oceanCurrentsAmbient": reads grid.cells.ambientCurrentSpeed instead — currentSpeed
   *   smoothed across nearby ocean cells, so a coastal cell reflects the speed a short distance
   *   offshore rather than the boundary-layer value at the shore itself. Distinguishes a
   *   genuinely enclosed bay (still slow a few hops out) from an exposed coastline (picks up
   *   real open-water speed within a couple of hops) — the mode intended for shoreline siting
   *   decisions.
   * - "radius": the legacy fixed 6-hop land-blocked-ratio heuristic, left completely unmodified
   *   as a genuine point of comparison against both current-based modes.
   * See FeatureModule.applyOceanCurrentEnclosure() (features.ts) and
   * docs/simulation/ocean-currents.md §6.
   */
  enclosureCalculationMode: "oceanCurrents" | "oceanCurrentsAmbient" | "radius";
  /**
   * How the "Ocean Currents" WebGL layer (toggleOceanCurrents) visualizes grid.cells.currentAngle/
   * currentSpeed. "path" draws a short directional line segment per ocean cell, colored by
   * waterTemp — skips any cell reading exactly 0 speed entirely (nothing to draw), so a calm patch
   * is visually indistinguishable from a gap. "intensity" instead fills every ocean cell's polygon
   * by currentSpeed alone (pale = calm, dark = strong), giving full, gapless coverage — useful for
   * spotting continuous calm/rough regions a sparse arrow field can hide. See
   * buildOceanCurrentPaths()/buildOceanCurrentIntensityPolygons() (deckData/windsAndCurrents.ts).
   */
  oceanCurrentRenderMode: "path" | "intensity";
  /**
   * "simple" keeps the classic fixed field-army cap (MAX_FIELD_ARMIES in military-generator.ts).
   * "dynamic" opts into docs/plan/military-movement.md Phase 4: field armies can split off
   * ~150-troop detachments to react to a second simultaneous threat and merge back once it's
   * gone. Read live each movement tick by regimentMovement.ts, not a generation-time-only setting.
   */
  militaryHierarchy: "simple" | "dynamic";
  /**
   * Default for newly generated maps; saved maps retain their value in WorldOptions.
   * Defaults `true` (docs/plan/guns-era.md 2026-08-14 addendum) so Gunpowder/Artillery/Sulfur/
   * Bullets and the "artillery" military unit are visible and producing out of the box —
   * flip off in Military Options to restore the original gunpowder-free default.
   */
  gunpowderEraEnabled: boolean;
  /**
   * New maps normally treat existing firearm units as already equipped. Enable this to begin
   * Muskets and Artillery at zero serviceable units and procure them through the economy.
   */
  initialFirearmsUnstocked: boolean;
  initialPopulationSaturation: number;
  /**
   * Habitability from which a cell's river, coast and lowland terms count in full; below it they
   * scale with habitability (docs/plan/low-habitability-site-bonus.md). 1 keeps the upstream score.
   */
  siteBonusFullHabitability: number;
  /** Initial settlement distribution; Phase 0 keeps "standard" behavior unchanged. */
  initialSettlementPattern: InitialSettlementPattern;
  /**
   * Target share (0–1) of suitable land capacity inside the oikoumene for non-standard
   * settlement patterns. Overrides the pattern preset's settledFootprint when set.
   * Higher → larger state-controlled area; lower → more wilderness / shorter interstate borders.
   * Fantasy defaults use ~0.45 (Marches). Ignored for `standard`.
   */
  oikoumeneLandShare: number;
  /**
   * Foundation-map starting realm size in cells (1 = capital only, 30 = compact
   * core). Oikoumene land share still decides how much countryside is populated.
   * Ignored for `standard`.
   */
  initialPolityRealmSize: number;
  /**
   * Frontier opening story. Ignored unless `initialSettlementPattern` is
   * `frontier`. See docs/simulation/frontier-start-modes.md.
   */
  frontierStartMode: FrontierStartMode;
  /**
   * Frontier capital spacing. Ignored unless `initialSettlementPattern` is
   * `frontier`. See docs/simulation/frontier-start-modes.md.
   */
  frontierPolitySpacing: FrontierPolitySpacing;
  /**
   * Where harbour towns sit relative to the drawn coast. `pinned` (default)
   * keeps each port's shore edge unsimplified/unfractalized so the drawn
   * coast passes through it and the town sits just inland inside its cell;
   * `drawn` follows the drawn coast even outside the town's cell.
   */
  portCoastPlacement: PortCoastPlacement;
  /** Where a harbour's quay may lie: see `WorldState.options.harbourQuayScope`. */
  harbourQuayScope: HarbourQuayScope;
  /** Biome regional profile for auto-assignment masks (Phase 3). */
  biomeRegionProfile: BiomeRegionProfile;
  /**
   * Chance (0-100%) that a single, dominant Hill placement during heightmap generation
   * (count === 1, rolled height >= VolcanoConstants.MIN_PEAK_HEIGHT — see data/constants.ts)
   * becomes a tagged volcanic peak instead of an ordinary mountain. Checked once per qualifying
   * Hill call; most maps end up with only a handful of eligible calls, so even a high value
   * rarely produces more than a few volcanoes. 0 disables volcano tagging entirely.
   */
  volcanismChance: number;
  /**
   * Of the volcanic peaks actually rolled (see volcanismChance), the % flagged "active"
   * (lava crater lake + downhill lava flow; cooled `lavaField` along the flow) rather than
   * dormant (bare `volcanicBarrens` cone whose summit is a freshwater crater lake). Read once
   * per tagged volcano at generation time.
   */
  volcanoActiveChance: number;
  /**
   * How aggressively the fertile `volcanicSoil` ring around a volcano's flanks overrides the
   * ordinary climate biome, 0-100. 0 collapses the ring into the barren crater biome only; 100
   * extends it far down the flank. Read by biome assignment (see biomeAssignment.ts's
   * volcanicSoilThreshold) whenever Biomes.define() runs — a new map generation, or the Biomes
   * Editor's recalculate action — unlike volcanismChance/volcanoActiveChance it doesn't require
   * a new heightmap, since it only rescales an already-tagged per-cell intensity value.
   */
  volcanicSoilStrength: number;
  /**
   * Long-period cold episodes (docs/plan/wind-aspect-climate-variability.md §4). The start mode is a
   * generation option; mode/period/depth/volcanic rate are simulation options that also apply live
   * to the loaded map (written into worldContext.options.climateVariability).
   */
  climateVariabilityStart: ClimateVariabilityStart;
  climateVariabilityMode: ClimateVariabilityMode;
  climateVariabilityPeriodYears: number;
  /** Global-mean cooling at an episode's depth, °C. 0.5 ≈ Little Ice Age; 10–30 freezes the world. */
  climateVariabilityDepthC: number;
  climateVariabilityVolcanicPerCentury: number;
  /**
   * Warm/cold ocean current temperature correction (docs/plan/ocean-current-temperature-correction.md §5.1),
   * copied into worldContext.options.oceanCurrentClimate at generation. "auto" applies only on an
   * Earth-region map left at its own latitude/longitude window; "earth" always samples the real globe.
   */
  oceanCurrentClimateMode: OceanCurrentClimateMode;
  /** Effect multiplier, 0–1.5. */
  oceanCurrentClimateStrength: number;
  /**
   * Ocean current solve (docs/plan/ocean-current-gyre-climate.md §4), copied into
   * worldContext.options.oceanCurrentDynamics at generation. "wind-drag" (default) is the original
   * wind-belt solve; "beta-gyre" adds a beta-plane Coriolis term for gyres and western boundary currents.
   */
  oceanCurrentDynamics: OceanCurrentDynamics;
  /**
   * Fauna population stock model detail level (docs/plan/biome-goods-producer-ecosystem.md §11).
   * "detailed" (default) runs the annual fauna cohort/breeding/carrying-capacity model that gates
   * Game and liveAnimal-tagged goods by a real per-cell headcount. "simplified" skips that model
   * entirely and falls back to Phase 1's cheaper "labour/rate-gated, no population ceiling"
   * formula — a performance escape hatch for large maps once cohort updates get expensive.
   */
  ruralEcosystemDetail: "detailed" | "simplified";
  winterLivestockSlaughter: "off" | "experimental-temperate";
  /** Region and years the economy is calibrated to, applied when generating a new map (docs/plan/economy-region-profile.md). */
  economyRegionProfile: EconomyRegionProfile;
  /** Economy initial-capital and maintenance preset, applied when generating a new map. */
  economyStartMode: EconomyStartMode;
  /** Money scale base applied when generating a new map (docs/plan/money-scale-calibration.md). */
  moneyScaleBase: number;
  /** Multiple of the coin every holder gets on a new map (docs/plan/start-money-scale.md). */
  startMoneyScale: number;
  /** Minimum iron-bearing mineral deposits per active state, applied when generating a new map. */
  ironDepositsPerState: number;
  /**
   * How a new map's mineral deposits are sized (docs/plan/mineral-earth-composition.md §15): "historical" sets the
   * metals' annual capacity to the ratios of European output around 1300; "random" keeps the geology's draw.
   */
  mineralDepositMode: "historical" | "random";
  demographicBirthRate: number;
  demographicChildMortalityRate: number;
  /** Display-only denomination: silver pieces represented by one gold piece. */
  goldToSilverRate: number;
  /** Display-only denomination: copper pieces represented by one silver piece. */
  silverToCopperRate: number;
  /**
   * Advance-time simulation feature toggles — skip expensive subsystems when OFF.
   * Day is the base unit; month/year buttons are multi-day loops of the same ticks.
   */
  /** Aging, births, migration, overpopulation starvation. */
  simDemographics: boolean;
  /** Snapshot the world before each day (or batch) so a failing system rolls it back. */
  simDayRollback: boolean;
  /** Male civilian ↔ under-arms ledger, draft/fill/demobilize, combat loss bookkeeping. */
  simManpower: boolean;
  /** Regiment a→t recovery / dead-regiment cleanup (uses manpower pool when simManpower). */
  simMilitaryRecovery: boolean;
  /**
   * "independent" is the classic behavior: each settlement grows toward its own capacity via
   * births only, with no deliberate rural→urban labor movement. "megacity" additionally runs
   * docs/plan/megacity-food-import-economy.md's rural labor release once a year: each rural
   * cell's labor-safety-margined surplus adults migrate toward nearby cities (Economy must be
   * enabled — this reads Food Ledger-derived `migratableAdults`). Still under active development;
   * default "independent" keeps existing saves' growth behavior unchanged.
   */
  ruralUrbanMigration: "independent" | "megacity";
  /**
   * When true (and simManpower on), scarce male pools may draft a limited share of adult
   * females (manpower-ecosystem Phase 5). Default off.
   */
  femaleLevyEnabled: boolean;
  /**
   * When true, new recruits dilute regiment.quality and combat power scales by quality.
   * Default on with the manpower ledger.
   */
  recruitQualityEnabled: boolean;
  /** Default for newly generated maps; the active map stores its value in WorldOptions. */
  conflictAutonomy: ConflictAutonomy;
  /**
   * Tools' rebuild of the towns or States: the people made again or re-pointed to the new towns and States
   * (docs/plan/economy/regeneration-balance.md §16). A preference of the user, not saved in the map.
   */
  settlementRebuildPeople: SettlementRebuildPeopleMode;
  /** The same for the ships, shipyards and their queues. */
  settlementRebuildShips: SettlementRebuildShipsMode;
  warFrequency: number;
  /**
   * Multiplier on annual knowledge/technology accumulation (Options → Simulation).
   * 1 = historical pace; 100 compresses ~a century of guild/academy/state-secret
   * stock growth and tech diffusion into one simulation year so Age-of-Exploration
   * maps can reach steam pumping without waiting out the full pre-industrial climb.
   */
  technologyDevelopmentSpeed: number;
  /**
   * Divisor on technology evidence gates (Options → Simulation).
   * 1 = historical mines / treasury / trial-years / guild-stock bars;
   * 100 waives those bars so steam and later nodes can climb without the
   * physical evidence the historical path requires. Does not change EWMA rates.
   */
  technologyRequirementEase: number;
  diplomacyHistoryAttempts: number;
  /**
   * Maximum power/force ratio between attacker and defender for historical wars.
   * Wars with disparity exceeding this threshold are skipped to preserve small states.
   */
  maxWarDisparityRatio: number;
  maxWarDisparityRatioEnabled: boolean;

  // Danger settings
  /**
   * Master switch for the Danger/Threat system (monsters, dungeon bosses, the
   * danger field they paint). Defaults on for High/Dark Fantasy culture sets
   * (see changeCultureSet in controllers/options.ts) and off otherwise. When
   * off, Threats.generate/Dungeons.generate leave cells.danger at all-zero,
   * so dangerExpandPolicy's expand cost/ban and settlement suitability
   * penalties never trigger — states and the oikoumene can fill land without
   * the "wilderness stays wild" constraint (docs/plan/wild-oikoumene-frontier.md).
   */
  dangerEnabled: boolean;
  dangerRarity5Min: number;
  dangerRarity5Max: number;
  dangerRarity5Power: number;
  dangerRarity5Type: string;
  dangerRarity4Min: number;
  dangerRarity4Max: number;
  dangerRarity4Power: number;
  dangerRarity4Type: string;
  dangerRarity3Min: number;
  dangerRarity3Max: number;
  dangerRarity3Power: number;
  dangerRarity3Type: string;
  dangerRarity1Min: number;
  dangerRarity1Max: number;
  dangerRarity1Power: number;
  dangerRarity1Type: string;

  /**
   * Fantasy culture option: Fire spirits exist in populated cells and estuary/lava zones,
   * causing explosion risks for gunpowder and ammo unless controlled by elves.
   */
  fireSpiritsEnabled: boolean;
  /**
   * Fantasy culture option: Gremlins proliferate around electrical machines and wires,
   * causing intermittent shutdowns and loss of scientific reproducibility unless banished.
   */
  gremlinsEnabled: boolean;

  // World Configurator settings
  mapSize: number;
  latitude: number;
  longitude: number;
  prec: number;

  // Generation growth/expansion rates
  neutralRate: number;
  statesGrowthRate: number;

  // World scale settings
  populationRate: number;
  distanceScale: number;
  urbanization: number;
  urbanDensity: number;

  // Tool settings
  uiSize: number;
  tooltipSize: number;
  themeColor: string;
  radarChartColor: string;
  transparency: number;
  autosaveInterval: number;
  onloadBehavior: string;
  azgaarAssistant: "show" | "hide";
  /** Shows the current map magnification in the lower-left corner. */
  showZoomLevel: boolean;
  /** The side of the Burg Editor's city preview in town wall diameters (docs/plan/ce-meshless-widened-frame.md §12). */
  cityPreviewWallScale: number;
  speakerVoice: string;
  /** Keeps a note open until it is closed (docs/plan/options-three-sections.md §3.1, K5c). */
  pinNotes: boolean;
  emblemShape: string;
  temperatureScale: string;

  // Units settings
  distanceUnit: string;
  heightUnit: string;
  areaUnit: string;
  weightUnit: string;
  heightExponent: number;

  // Zoom settings
  zoomExtentMin: number;
  zoomExtentMax: number;

  // Rendering settings
  shapeRendering: "crispEdges" | "optimizeSpeed" | "geometricPrecision";
  rescaleLabels: boolean;
  hideLabels: boolean;
  populationRenderingMode: "original" | "contour" | "choropleth";
  /**
   * How the Population cell heatmap maps values to color (SVG choropleth + WebGL).
   * - capacity: rural pop / cell capacity (default) — near-full cells are darkest
   * - relativeDensity: legacy density vs densest cell on the map
   */
  populationColorScale: "capacity" | "relativeDensity";
  /** SVG-only heightmap visualization. WebGL Hybrid continues to use its deck.gl terrain renderer. */
  heightmapRenderingMode: "heatmap" | "contours" | "labeledContours";
  dangerRenderingMode: "contour" | "choropleth";
  /** Contour = density heatmap; choropleth = per-cell battlefield intensity. */
  combatDeathsRenderingMode: "contour" | "choropleth";
}
