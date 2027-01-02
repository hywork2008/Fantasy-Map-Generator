import type { Point } from "lineclip";

/**
 * "Desert", "Marsh", "Industrial" and "Colonial" (2026-08-23,
 * docs/plan/modern-urban-water-treatment-and-governance.md) extend the original geography-driven
 * set: "Desert" splits arid oasis/caravan settlement off of "Nomadic" (both used to share the
 * biome's "nomadic" tag, forcing every desert cell into steppe-pastoralist behavior even next to
 * a river or harbor — see cultures/cultureType.ts's defineCultureType), "Marsh" splits coastal
 * delta/polder farmers off of "Hunting" (which otherwise lumps them in with inland swamp
 * foragers), and "Industrial"/"Colonial" are era-gated archetypes that can only appear once
 * `historicalPeriod` is late enough — see cultures/cultureType.ts's defineCultureType for the exact
 * gates. None of these change the meaning of the pre-existing seven values.
 */
export const CULTURE_TYPES = [
  "Generic",
  "Hunting",
  "Highland",
  "River",
  "Lake",
  "Naval",
  "Nomadic",
  "Desert",
  "Marsh",
  "Industrial",
  "Colonial"
] as const;
export const DEFAULT_CULTURE_TYPE: CultureType = "Generic";
export type CultureType = (typeof CULTURE_TYPES)[number];

/**
 * Dominant corpse-disposal custom of a living culture. Assigned once at generation from
 * CultureType / race priors (src/data/funeralRites.ts). Wildlands (culture 0) omit it.
 */
export const FUNERAL_RITES = [
  "inhumation",
  "cremation",
  "skyBurial",
  "waterBurial",
  "mummification",
  "exposure"
] as const;
export type FuneralRite = (typeof FUNERAL_RITES)[number];

/**
 * How character generation rolls sex for people of this race (nobility / createPerson).
 * - male_dominant: historical feudal court bias (~90% male)
 * - female_only: Amazones-style all-female polities
 * - balanced: ~50/50
 * When omitted, sex ratio is derived from typical lifespan (short-lived ≈ male-biased courts;
 * long-lived ≈ parity with a slight female majority). See `maleShareForLifespan` in raceAge.ts.
 */
export const CHARACTER_GENDER_MODES = ["male_dominant", "female_only", "balanced"] as const;
export type CharacterGenderMode = (typeof CHARACTER_GENDER_MODES)[number];

/**
 * Stable race catalog keys. Cultures reference a race by id; the key survives renames.
 * See `src/data/races.ts` for the built-in catalog.
 */
export type RaceKey =
  | "unknown"
  | "human"
  | "elf"
  | "dark_elf"
  | "dwarf"
  | "goblin"
  | "orc"
  | "giant"
  | "draconic"
  | "demon"
  | "beastfolk"
  /** Bound servitors of draconic realms — no free polities (see raceBoundServitors). */
  | "wyrmkin"
  /** Bound slave-folk of elf realms — no free polities (see raceBoundServitors). */
  | "half_elf"
  /** Bound slave-warriors and thralls of demon realms — no free polities (see raceBoundServitors). */
  | "fallen_angel"
  /** Immortal ruler of the undead realm. */
  | "lich"
  /** Animated skeletal remains serving the undead realm. */
  | "skeleton"
  /** Animated decaying remains serving the undead realm. */
  | "zombie"
  | "arachnid"
  | "amazones"
  /** Immortal aristocratic predator passing among mortals. */
  | "vampire"
  /** Half-human offspring of human and vampire. */
  | "dhampir"
  /** Bound thrall created through vampiric turning. */
  | "lesser_vampire"
  | (string & {});

/** Phenotype axes for character looks (1–100). Not beauty scores. */
export const APPEARANCE_AXIS_IDS = ["stature", "build", "symmetry", "refinement", "vitality", "ornament"] as const;
export type AppearanceAxisId = (typeof APPEARANCE_AXIS_IDS)[number];
export type AppearanceAxes = Record<AppearanceAxisId, number>;
/** Optional per-axis roll clamp. Omitted axes use the global 1–100 looks range. */
export type AppearanceAxisRange = { min: number; max: number };
export type AppearanceRanges = Partial<Record<AppearanceAxisId, AppearanceAxisRange>>;

/**
 * Race-default weights over phenotype axes when judging same-race beauty.
 * Positive weight = prefer high axis values; negative = prefer low.
 */
export interface RaceBeautyIdeal {
  weights: Partial<Record<AppearanceAxisId, number>>;
}

/**
 * Species reproductive defaults (character households / future tick births).
 * Calibrated so R_max = (end−start)/interbirth × litterMean supports multi-race
 * population balance (long-lived races near replacement). See
 * docs/plan/characters/appearance-and-reproduction.md §3.2.
 */
export interface RaceFertility {
  /** Age of reproductive maturity (years). */
  fertilityStart: number;
  /** Soft end of the primary fertile window (years). */
  fertilityEnd: number;
  /** Typical years between successful births for a continuously paired couple. */
  interbirthYears: number;
  /** Mean live births per pregnancy / clutch (1 ≈ singleton norm). */
  litterMean: number;
  /** Cap on live births per pregnancy. */
  litterMax: number;
}

/** A horned animal whose horn shape can be inherited by a Demon character. */
export type DemonHornAnimal = "antelope" | "bison" | "buffalo" | "gazelle" | "goat" | "ibex" | "oryx" | "ram" | "yak";

/** Animal ancestry available to Beastfolk characters. */
export type BeastfolkAnimal =
  | "bear"
  | "cat"
  | "cattle"
  | "deer"
  | "dog"
  | "fox"
  | "goat"
  | "hare"
  | "horse"
  | "lion"
  | "otter"
  | "raccoon"
  | "tiger"
  | "wolf";

/** Race-level configuration for character-specific fantasy appearance rolls. */
export type RaceCharacterAppearance =
  | {
      kind: "demon";
      hornAnimals: readonly DemonHornAnimal[];
    }
  | {
      kind: "beastfolk";
      animals: readonly BeastfolkAnimal[];
      furryScale: { min: number; max: number };
    };

/** A character's generated fantasy appearance, selected from their race configuration. */
export type CharacterRaceAppearance =
  | { kind: "demon"; hornAnimal: DemonHornAnimal }
  | { kind: "beastfolk"; animal: BeastfolkAnimal; furryScale: number };

/** Species-level exceptions to ordinary human environmental carrying capacity. */
export interface RaceEnvironmentalSurvival {
  /** The folk can survive without agricultural or other local food capacity. */
  foodIndependent: boolean;
  /** Ambient temperature does not itself make a place uninhabitable for the folk. */
  temperatureIndependent: boolean;
  /** Maximum local population capacity relative to an equivalent human settlement. */
  populationCapacityMultiplier: number;
}

/**
 * Fantasy-only species supernatural traits. Not a CharacterSkills axis — Arcane uses a
 * cosmic 1–100 scale (human cap 10, Demon cap 100) that must not sit next to Martial 50.
 * Durability is mundane-weapon resistance, not Prowess (skill at fighting).
 * Spec: docs/plan/characters/arcane.md
 */
export interface RaceSupernatural {
  /** Hard cap on named-character Arcane (cosmic 1–100). */
  arcaneCap: number;
  /** Typical named-character Arcane before noise. Well below the cap so masters stay rare. */
  arcaneMedian: number;
  /** 0–1 chance to spend a ready war-working when present at a fight. Draconic is very low. */
  arcaneInclination: number;
  /**
   * Mundane-weapon resistance (1 = human). Incoming casualties scale with 1/√durability;
   * AI attack-force requirement scales with durability.
   */
  durability: number;
}

/**
 * Species / folk traits, independent of culture (language, names, expansion).
 * Index 0 is "Unknown" (Wildlands / unset).
 */
export interface Race {
  i: number;
  /** Stable catalog key (`human`, `elf`, `amazones`, …). */
  key: RaceKey;
  name: string;
  /**
   * Character-generation gender policy for this race.
   * Used by the characters extension (`createPerson`); omitted = male_dominant.
   */
  characterGender?: CharacterGenderMode;
  /**
   * Typical natural lifespan in years (genre-default Western fantasy scale).
   * Soft expectation for aging / mortality; not a hard cap.
   */
  lifespan?: number;
  /**
   * Rare extreme maximum age in years for this race.
   * Should be ≥ `lifespan` when both are set.
   */
  maxLifespan?: number;
  /** Mean phenotype at generation (axes still get individual noise). */
  looksBaseline?: Partial<AppearanceAxes>;
  /** Per-axis min/max for looks rolls. When set, `rollPeakLooks` clamps to this instead of 1–100. */
  looksRange?: AppearanceRanges;
  /** Same-race beauty ideal weights. */
  beautyIdeal?: RaceBeautyIdeal;
  /** Reproductive biology defaults. */
  fertility?: RaceFertility;
  /** Character-level fantasy appearance options (for example Demon horns). */
  characterAppearance?: RaceCharacterAppearance;
  /** Species-level food, temperature, and low-density survival rules. */
  environmentalSurvival?: RaceEnvironmentalSurvival;
  /** Fantasy Arcane caps / inclination and mundane-weapon durability. */
  supernatural?: RaceSupernatural;
  lock?: boolean;
  removed?: boolean;
}

import type { Emblem } from "./emblem.ts";

export interface EmblemEl {
  i: number;
  name?: string;
  fullName?: string;
  center?: number;
  pole?: [number, number];
  x?: number;
  y?: number;
}

export type FeatureType = "ocean" | "lake" | "island";

/** Determines how additional connections between ports are selected for sea routes. */
export type SeaRouteGenerationMode = "legacy" | "augmented";

/**
 * Controls whether route generation may add cross-State connections.
 * - settlementDefault preserves the historic behavior: only standard settlement maps add sparse international routes.
 * - peacefulNeighbors additionally joins eligible adjacent States that are on good terms.
 * - allAdjacentStates joins every adjacent State pair with low-grade trails and sea lanes, regardless of relations.
 * - none suppresses automatic cross-State routes altogether.
 */
export type InternationalRoutePolicy = "settlementDefault" | "peacefulNeighbors" | "allAdjacentStates" | "none";

/**
 * Land-route Dijkstra cost model for roads/trails generation.
 * - elevationAware: stronger absolute-height + climb penalties (prefer valleys).
 * - legacy: previous weak heightModifier only (docs/plan/land-route-elevation-cost.md).
 */
export type LandRouteGenerationMode = "legacy" | "elevationAware";

export interface ReligionBase {
  type: "Folk" | "Organized" | "Cult" | "Heresy";
  form: string;
  culture: number;
  center: number;
}

export interface NamedReligion extends ReligionBase {
  name: string;
  deity: string | null | undefined;
  expansion: string;
  expansionism: number;
  color: string;
}

export interface BurgGroup {
  name: string;
  active: boolean;
  order: number;
  /** Optional zoom level at which this group's icons and labels become visible. */
  minZoom?: number;
  isDefault?: boolean;
  features?: {
    capital?: boolean;
    citadel?: boolean;
    walls?: boolean;
    plaza?: boolean;
    port?: boolean;
    temple?: boolean;
  };
  preview?: string;
  percentile?: number;
  min?: number;
  max?: number;
  /** Explicit biome codes (catalog-local; prefer biomeTags when possible). */
  biomes?: number[];
  /** Match if the cell biome has any of these tags (e.g. forest, desert, nomadic). */
  biomeTags?: string[];
  /**
   * Never chosen by `defineGroup`: only given on purpose (a mining town, docs/plan/mineral-earth-composition.md
   * §4.5), and a burg given it keeps it through the automatic reassignment.
   */
  explicitOnly?: boolean;
  states?: number[];
  cultures?: number[];
  religions?: number[];
}

export interface BurgDemographics {
  capacity: number;
  /**
   * Generation-time carrying capacity. Terrain, capital status, and connectivity are
   * baked in once; annual food reconcile clamps live `capacity` around this anchor.
   * Missing on old saves — treat as "not yet migrated" and leave `capacity` unchanged
   * for that year (docs/plan/economy-coupling-audit.md L4).
   */
  seedCapacity?: number;
  /**
   * Population capacity after temporary, external support such as food imports.
   * Falls back to `capacity` for maps saved before this field was introduced.
   */
  effectiveCapacity?: number;
  children: number;
  maleAdults: number;
  femaleAdults: number;
  elders: number;
}

export interface Burg {
  landUseProfile?: import("./landUse").LandUseProfile;
  landUseSettings?: import("./landUse").LandUseSettings;
  /** Local FMG river site; the source cell remains the logical political owner. */
  /** River-Port Lab debug generation: the site kind this burg was forced onto. */
  labSiteKind?: import("@/debug/riverPortLab/classifyRiverSite").LabSiteKind;
  riverPlacement?: {
    /** Both river access and a nearby drawn ocean shore were checked by placement. */
    coastConstrained?: boolean;
    riverId: number;
    bank: "left" | "right";
    widthMeters: number;
    physicalCellId?: number;
    bankDistanceMeters?: number;
    geometryVersion?: number;
    arcLengthMeters?: number;
    sourceSegmentId?: number;
    sourceParameter?: number;
    footprintMeters?: [number, number][];
    accessMeters?: [number, number][];
    accessWidthMeters?: number;
    accessFootprintMeters?: [number, number][];
  };
  /** placed: on a bank of the river; unresolved: no bank found, the town stays where it was (it may
   * stand in the river); inland: no bank in its own cell, so the town stands on dry land in that
   * cell, clear of the river (harbour-model maps, docs/plan/fmg-harbour-model.md §21.3). `reason`
   * is why no bank was found. */
  riverSiteStatus?: { riverId: number; status: "placed" | "unresolved" | "inland"; reason?: string };
  /**
   * Reserved town radius Rres (docs/plan/fmg-harbour-model.md §4.1), on maps with
   * `options.harbourModel`: the waterfront town was sited for this radius, from its provisional
   * population × HARBOUR_RESERVATION_FACTOR. The final population only shrinks the town inside it;
   * the town is never moved again, and its waterfront is checked against this radius.
   */
  siteRadiusMeters?: number;
  /** The provisional population (people) `siteRadiusMeters` was reserved from, before × the factor. */
  sitePopulation?: number;
  /** Set when this port fails the waterfront check (src/services/waterfrontSettlement.ts):
   * FMG placement must be fixed; City Editor never moves the water to the town. */
  waterfrontCheck?: { status: "failed"; issues: import("./waterfrontSettlement").WaterfrontIssue[] };
  /** Water contact and usable port frontages, refreshed from FMG cell topology. */
  waterAccess?: import("./burgWater").BurgWaterAccess;
  cell: number;
  x: number;
  y: number;
  i?: number;
  state?: number;
  culture?: number;
  name?: string;
  feature?: number;
  capital?: number;
  lock?: boolean;
  port?: number;
  seaPort?: boolean;
  riverPort?: boolean;
  removed?: boolean;
  population?: number;
  type?: CultureType;
  coa?: Emblem;
  citadel?: number;
  plaza?: number;
  walls?: number;
  /**
   * Design/construction quality of walls and citadel, 0–100. Missing on old saves and
   * unfortified burgs — treat as 50 (the classic 3× siege ratio). Higher values come from
   * military engineers with fortification craft skill plus local masonry technique.
   */
  fortificationQuality?: number;
  shanty?: number;
  temple?: number;
  group?: string;
  link?: string;
  MFCG?: number | string;
  province?: number;
  product?: number;
  treasury?: number;
  /**
   * Multi-ledger PR-7 domain fiscal policy for this seat (province lord UI).
   * balanced = default; extract = auto-remit/personal skim; fortify = local works + security.
   */
  domainFiscalPolicy?: "balanced" | "extract" | "fortify";
  /**
   * PR-8 domain levy intensity multiplier (default 1). Scales extract remits; lord-adjustable.
   * Clamped ~0.5–1.5 in domain fiscal policy helpers. PR-12 also scales state poll-tax collection.
   */
  domainLevyRate?: number;
  /**
   * PR-8 fortify works progress 0–100. Accumulates under fortify policy; at 100 completes the
   * queued construction target (PR-12 domainWorksTarget).
   */
  domainWorksProgress?: number;
  /** Share of undead population in this burg that is Zombie (vs Skeleton), 0..1. Decays over time as flesh rots into bone. */
  zombieShare?: number;
  /**
   * PR-12 next fortify completion target: walls | citadel | plaza.
   */
  domainWorksTarget?: "walls" | "citadel" | "plaza";
  /** Public-order score from 0 (unsafe) to 100 (secure). Seeded at 50; no simulation effects yet. */
  security?: number;
  /**
   * Public-health and cleanliness score from 0 (unsanitary) to 100 (sanitary).
   * Seeded at 50; when Economy is enabled, UrbanWater.settleAnnual/generate overwrites this
   * from UrbanWaterSystem (docs/plan/urban-water-and-sanitation-system.md Phase 1).
   */
  sanitation?: number;
  /**
   * Local medical-care civic score from 0 (no usable care) to 100 (fueled hospital).
   * Seeded at 50 ("folk / household care, never simulated as a hospital town").
   * Missing on old saves means never simulated — treat as 50, same as the host seed.
   * When Economy is on, HospitalInstallations.settleAnnual writes this from
   * medicalCareRelief (docs/plan/chemistry-medicine-knowledge-accumulation.md §8.1).
   */
  medicalCare?: number;
  /**
   * Drinking-water quality civic score from 0 (contaminated) to 100 (secure). Unset
   * without Economy (no water-borne deaths then); when it is enabled, UrbanWater.settleAnnual/generate overwrites this from
   * UrbanWaterSystem's drinkingWaterSecurity/waterContamination — deliberately independent of
   * `sanitation`, which blends in waste disposal, flood, and odor too.
   * See docs/plan/epidemic-cholera-and-water-security.md §3.1.
   */
  waterSecurity?: number;
  /**
   * Urban staple-food security from 0 (famine) to 1 (fully fed). Economy writes this at
   * food-ledger quarter-end from the town's own shortfall over the quarter and its severe-deficit streak
   * (`FoodLedger.urbanSevereDeficitQuartersByBurg`, docs/plan/grain-price-integration.md §10.11).
   * Missing on old saves and Economy-off maps — treat as 1 (no famine pressure).
   * Host demography reads this without importing Economy (same shape as `waterSecurity`).
   * docs/plan/economy-coupling-audit.md L3.
   */
  foodSecurity?: number;
  /**
   * How well fed the town's people have been, from 1 (strong) to 0 (the reserve is spent) and on to -2.5 (hungerDeaths.ts, where people die of hunger). Economy lowers it in a month short of
   * food and lets it recover in a full one; host demography multiplies the deaths of cold, bad water and childhood
   * by up to `weaknessDeathMultiple`. Missing on old saves, new towns and Economy-off maps: treat as 1.
   * docs/plan/living-shortfall-penalties.md §3.4.
   */
  bodyReserve?: number;
  /**
   * The same for the part of the town's people who live by the day (`townPoorShare`), who go short first; `bodyReserve`
   * is then that of the rest. Missing where the share is 0. docs/plan/famine-mortality-japan.md §4.
   */
  poorBodyReserve?: number;
  /**
   * Famine refugees in the town over its own people (0..1 and more), while there are any. Economy writes it monthly
   * (famineRefugees.ts); host demography turns it into the sickness the townspeople catch (`refugeeSicknessRate`).
   * docs/plan/famine-mortality-japan.md §8.
   */
  refugeeCrowding?: number;
  /**
   * How cold the town's people were this month (0..1): the unheated share of the heating need, joined with thin
   * bedding and clothes (`householdTextiles`), weighted by how cold the month is. Economy writes it; host demography turns it
   * into deaths among the old and the young, and the urban health pressure into illness. Missing
   * on old saves and Economy-off maps — treat as 0. docs/plan/farm-labour-calibration.md §23.
   */
  coldExposure?: number;
  /**
   * Yearly shortfall of births as a share of the town's people (0..0.005). Economy writes it each
   * year in great towns while rural people migrate to towns (`ruralUrbanMigration` "megacity");
   * host demography takes it off the births. Missing = 0.
   * docs/plan/megacity-food-import-economy.md §4.8.
   */
  birthDeficitRate?: number;
  /**
   * The bedding and clothes the town's households hold, each a share (0..1) of the full set they need, and the
   * population points the shares were last counted for. Economy wears and refills them each month; a thin set adds to
   * `coldExposure`. Missing on old saves, new towns and Economy-off maps: treat the shares as 1.
   * docs/plan/living-shortfall-penalties.md §3.2.
   */
  householdTextiles?: { blankets: number; clothes: number; population: number };
  /**
   * Civic discontent from 0 (quiet) to 100 (open unrest). Economy writes this each tax cycle
   * from food stress, effective tax, and war intensity, and drains it from treasury slack and
   * Ecclesiastica funding. Missing on old saves and Economy-off maps — treat as 0.
   * Distinct from `state.militaryDiscontent` and `state.religiousUnrest`.
   * docs/plan/economy-coupling-audit.md L9.
   */
  discontent?: number;
  /**
   * Famine relief that fell short of what the town's people expect of their rulers: `value` 0..1
   * (the gap between expected and received relief) works on `discontent` for the `months` left.
   * Set by Economy when a famine year's relief is settled; missing when none is running.
   * `foreignStateId` is the foreign State, also in famine, whose better relief the town's people
   * heard of most (`foreignGap`, its weighted lead over the town's relief, scaled 0..1 like `value`, §4.5); the migration queue sends some of the
   * town's leavers there (§4.7). docs/plan/famine-relief-and-discontent.md §4.4–§4.7.
   */
  reliefGrievance?: { value: number; months: number; foreignStateId?: number; foreignGap?: number };
  /**
   * The town's protest against its rulers (docs/plan/famine-relief-and-discontent.md §4.8), set by
   * Economy each tax cycle while `fmg-burg-uprisings` is on: `petition` (it has petitioned the
   * ruler) or `uprising` (it and its countryside withhold their taxes). Missing = none.
   * `unrestMonths` counts the months in a row the discontent has stood at the next stage's
   * threshold; `unrestSince` is the month (year × 12 + month) the petition began, from which the
   * ruler answers again every 12 months.
   */
  unrestStage?: "petition" | "uprising";
  unrestMonths?: number;
  unrestSince?: number;
  /**
   * The month (year × 12 + month) until which the ruler, answering the town's petition, remits the
   * poll tax of the town and its hinterland (docs/plan/famine-relief-and-discontent.md §4.8,
   * decision 17). Missing = no remission.
   */
  pollTaxRemittedUntil?: number;
  /** The month (year × 12 + month) the town rose in uprising (docs/plan/burg-defection.md §4.2). */
  uprisingSince?: number;
  /** The town in uprising whose invitation this town took up when it rose (burg-defection.md §4.1). */
  unrestInvitedBy?: number;
  /** The month the ruler last answered this town's petition with alms or a remission (burg-defection.md §4.2). */
  lastConcessionMonth?: number;
  /**
   * The town's last departure from a State (docs/plan/burg-defection.md §4.3–§4.4): `kind`
   * `autonomy` (it and its hinterland became a town of no State, in the league `leagueId` when it
   * left with others) or `defection` (it and its hinterland joined `toStateId`). `cells` are the
   * hinterland cells that left with it, which go back with it if it is incorporated again.
   */
  defection?: {
    year: number;
    month: number;
    fromStateId: number;
    toStateId: number;
    kind: "autonomy" | "defection";
    cells: number[];
  };
  /**
   * Weapons (market stock units) stolen from, or lost out of, this burg's market since the map
   * began, and the same by good name. Counted by armsTheft.ts as a risk factor for an armed
   * uprising: a town that holds any rises after fewer months of high discontent (burgUnrest.ts).
   * Missing = 0.
   */
  armsStolen?: number;
  armsStolenByGood?: Record<string, number>;
  /** Small local staple-food buffer (Grain-equivalent units), independent of the Market's pooled stock. */
  foodReserve?: number;
  /**
   * State public-works stock built out of the Public Works department budget
   * (`departmentBalances.publicWorks`, docs/plan/economy-coupling-audit.md L8 stage 2). Each
   * level is 0..1, decays a little every year without funding, and is absent until the burg has
   * received its first works grant — treat a missing object or key as 0 (no works).
   */
  publicWorks?: {
    /**
     * Quays, cranes and dredging at a port burg. Shortens the mode-transfer penalty a caravan
     * pays when it changes between land and water at this burg (tradeRouteDuration.ts).
     * Only ever raised on burgs with `port` set.
     */
    harbor?: number;
    /** Public granaries. Raises this burg's target `foodReserve` in days of urban need. */
    granary?: number;
  };
  market?: number;
  demographics?: BurgDemographics;
  /**
   * Every state that has ever owned this burg, oldest first, ending with the current owner
   * (`state`) — appended to on every capture (see localDefense.ts's `captureBurg`). Lets
   * reconquest logic answer "was this ever legitimately ours?" instead of only seeing whoever
   * holds it now: regimentMovement.ts's garrison logic uses it to route patrols into a lost
   * enclave (a burg previously owned by their own state) so they retake it in passing, and it's
   * available for any future UI/AI decision that needs to judge a reclaim's legitimacy.
   */
  stateHistory?: number[];
  /**
   * Calendar year this Burg was founded. Initial-generation Burgs (BurgModule.generate) record
   * the world's starting year (`options.year`); every Burg created afterward — frontier
   * incorporation's overseas beachheads, rural settlement promotion, interactive Burg placement —
   * records the live `simulationContext.currentYear` at creation (BurgModule.add). Undefined on
   * saves made before this field existed; absence means "unknown", not "founded at year 0".
   */
  foundedYear?: number;
  foundedSource?: "initial" | "observed" | "explicit";
  /**
   * Where the settlement's living quarters actually are: on the surface, or inside a
   * SubterraneanDomain reached through `entranceCell` (docs/plan/
   * underground-realm-and-supernatural-areas.md §2.1/§7.5). Undefined/"surface" behaves exactly
   * like today. `Burg.type` (CultureType) is unrelated and stays "Highland" for Dwarf holds —
   * this field is about the map/city-generator site, not the culture economy table.
   */
  settlementSite?: "surface" | "underground";
  /** Surface cell this underground Burg opens onto. Equal to `cell` until a dedicated entrance
   *  placement exists (docs/temp/races/dwarf.md §5). */
  entranceCell?: number;
  /** Governance structure, NPC rulers, factions, and diplomatic stance for neutral / independent burgs. */
  independentGovernance?: IndependentBurgGovernance;
}

export type IndependentGovernanceForm = "autocracy" | "patrician_council" | "free_commune";

export interface IndependentBurgFaction {
  targetStateId: number; // 0 represents isolationist / independentist faction
  weight: number; // 0..100 share of political influence
  label: string;
}

export interface IndependentBurgStance {
  targetStateId: number;
  affinity: number; // -100..100 (Culture, religion, past interactions)
  threat: number; // 0..100 (Geopolitical pressure, military proximity)
  economicDependence: number; // 0..100 (Trade connections, vital supplies)
  overallStance: "friendly" | "cautious" | "hostile" | "submissive";
}

export interface IndependentBurgGovernance {
  form: IndependentGovernanceForm;
  rulerCharacterId?: number;
  councilCharacterIds?: number[];
  factions: IndependentBurgFaction[];
  stances: Record<number, IndependentBurgStance>;
  autonomyStatus?: "full_independent" | "protectorate" | "tributary";
  protectorStateId?: number;
  leagueId?: number;
  defenseResolve: number; // 0..100 (willingness to resist military subjugation)
}

/** Optional cultural context for character romance descriptions; not a marriage simulation policy. */
export interface CultureRomanceNorms {
  marriage?: "monogamous" | "plural" | "episodic";
  /** 0–100: social importance of looks, distinct from a race's beauty ideal. Unset = unknown. */
  appearanceImportance?: number;
}

export interface Culture {
  landUseProfile?: import("./landUse").LandUseProfile;
  landUseSettings?: import("./landUse").LandUseSettings;
  romanceNorms?: CultureRomanceNorms;
  /** City Editor Lot occupancy guide (0–1). Unset uses DEFAULT_LOT_OCCUPANCY (80%). */
  lotOccupancy?: number;
  /** Alternate-history faith/fortification that ignores the period (unset follows the period). */
  traditionOverride?: import("@/data/civilizationTraditions").TraditionOverride;
  name: string;
  i: number;
  base: number;
  /**
   * Optional **person-name** cultural sphere (real-world name_base_id).
   * Place names still use `base`. Long-lived races draw mythic/ancient CC0 names
   * only from this sphere (or from a fantasy→sphere map when unset) so one
   * homeland never mixes Greek + Norse + Japanese labels.
   */
  personNameBase?: number;
  shield: string;
  lock?: boolean;
  code?: string;
  center?: number;
  sort?: (i: number) => number;
  odd?: number;
  color?: string;
  type?: CultureType;
  expansionism?: number;
  origins?: (number | null)[];
  removed?: boolean;
  cells?: number;
  area?: number;
  rural?: number;
  urban?: number;
  /**
   * `pack.races` id for this culture's dominant folk.
   * Culture = language / names / expansion; race = species traits (e.g. Amazones gender).
   * Defaults to Human (1) when omitted on legacy maps.
   */
  race?: number;
  /**
   * Generation-time only: catalog key resolved to `race` id when cultures are seeded.
   * Never persisted on saved maps.
   */
  raceKey?: RaceKey;
  /**
   * When true (default for most races), states of this culture are mono-racial.
   * When false, rare multi-folk polities (human/elf/dwarf cosmopolitan only).
   * Enemy colonies (orc/goblin/arachnid) and distant folk are always mono.
   * See docs/world/help/multi-race-geopolitics.md and raceCivicStance.ts.
   */
  monoRacial?: boolean;
  /**
   * @deprecated Prefer race.characterGender. Still read as a fallback for pre-split maps.
   */
  characterGender?: CharacterGenderMode;
  /**
   * How much this culture's people value learning/scholarship, 0..1. Rolled once at generation
   * from a per-CultureType prior (docs/plan/great-library.md KD-2) and persisted so it stays
   * stable across saves. Read via `getCultureKnowledgeValue()` (src/utils/cultureKnowledgeValue.ts)
   * rather than directly, so legacy saves without this field fall back to the type's prior.
   */
  knowledgeValue?: number;
  /**
   * How readily this culture's people adopt permanent modern infrastructure and institutions
   * (piped water, sewers, chartered municipal government, …), 0..1. Rolled once at generation
   * from a per-CultureType prior (docs/plan/modern-urban-water-treatment-and-governance.md) and
   * persisted so it stays stable across saves. Read via `getCultureModernizationAffinity()`
   * (src/utils/cultureModernizationAffinity.ts) rather than directly, so legacy saves without
   * this field fall back to the type's prior. A low value (e.g. Nomadic) is not "backward" —
   * it reflects that a mobile lifestyle has no fixed site to invest permanent works into, and a
   * settled culture forced onto that lifestyle can regain a high value once it resettles.
   */
  modernizationAffinity?: number;
  /**
   * Dominant funeral / corpse-disposal custom. Rolled once at generation from the culture's
   * type and race (src/utils/cultureFuneralRite.ts). Read via `getCultureFuneralRite()` so
   * legacy saves without the field fall back to the type's modal rite. Wildlands omit it.
   */
  funeralRite?: FuneralRite;
  /**
   * Detailed burial tradition and cemetery profile (docs/plan/cultures/).
   * Either a preset ID string (e.g. 'roman_via_appia') or a full BurialCultureProfile object.
   * Read via `getCultureBurialProfile()` in src/generators/cultureBurialProfile.ts.
   */
  burialProfile?: import("@/data/burialCultures").BurialCultureProfile | string;
}

export interface PackedGraphFeature {
  i: number;
  type: FeatureType;
  land: boolean;
  border: boolean;
  cells: number;
  firstCell: number;
  vertices: number[];
  area: number;
  shoreline: number[];
  height: number;
  group: string;
  temp: number;
  flux: number;
  evaporation: number;
  name: string;
  inlets?: number[];
  outlet?: number;
  river?: number;
  enteringFlux?: number;
  closed?: boolean;
  outCell?: number;
}

export interface GridFeature {
  i: number;
  land: boolean;
  border: boolean;
  type: FeatureType;
}

export type IceGlacier = { i: number; points: [number, number][]; type: "glacier"; offset?: [number, number] };
export type IceIceberg = {
  i: number;
  points: [number, number][];
  type: "iceberg";
  cellId: number;
  size: number;
  offset?: [number, number];
};
export type IceElement = IceGlacier | IceIceberg;

export interface Marker {
  i: number;
  type: string;
  icon: string;
  dx?: number;
  dy?: number;
  px?: number;
  cell: number;
  lock?: boolean;
  x?: number;
  y?: number;
  size?: number;
  pin?: string;
  fill?: string;
  stroke?: string;
  pinned?: boolean;
  hidden?: boolean;
}

/**
 * Standalone frontier fort/marcher-castle marker guarding a hostile land border at a
 * chokepoint (river crossing, mountain pass, or road). Independent of any burg — distinct
 * from the "fort" burg group (see getDefaultGroups() in generators/burgs/burgGroups.ts) and from a burg's
 * own `citadel` flag.
 */
export interface FrontierFort {
  i: number;
  /** Owning state — the side this fort defends. */
  state: number;
  /** The chokepoint cell the fort sits on. Never a burg cell — a town's own citadel already covers that. */
  cell: number;
  x: number;
  y: number;
  /** Why this cell was chosen; drives icon/legend flavor. */
  siteType: "river" | "mountain" | "road";
  /** The hostile state from FrontierSegment.neighborState. */
  neighborState: number;
  /** Snapshot of FrontierSegment.threatWeight at generation time. */
  threatWeight: number;
  /**
   * Design/construction quality of this chokepoint fort, 0–100. Missing on old saves —
   * treat as 50, same default as a burg's walls. Seeded from the owning state's military
   * engineers when Economy is enabled.
   */
  fortificationQuality?: number;
  name: string;
  icon: string;
  pin: string;
  size?: number;
  hidden?: boolean;
}

export interface Monster {
  i: number;
  cell: number;
  name: string;
  rarity: number;
  /** Current influence radius / strength (may drop as hunts progress). */
  power: number;
  /**
   * Spawn-time power used by Phase 4 rewilding to regenerate pressure toward
   * the original threat level when a hunt does not finish the creature.
   */
  basePower?: number;
  type: string;
}

/**
 * Fixed fantasy dungeon site: boss danger + independent treasure tier.
 * Spec: docs/plan/high-fantasy-dungeons.md
 *
 * Not the same as roaming Monster (cull/rewild) or legacy Watabou marker dungeons.
 * Defeat boss → remove from pack.dungeons (map presence only; no interior sim).
 */
export type DungeonKind = "wealth_lair" | "problem_lair" | "lost_vault" | "empty_ruin";

export interface Dungeon {
  i: number;
  cell: number;
  x: number;
  y: number;
  name: string;
  /** Boss strength ladder — same semantic as Monster.rarity (1–3 High Fantasy). */
  bossRarity: number;
  /** Influence radius for danger paint; scales with rarity like Monster.power. */
  bossPower: number;
  bossBasePower?: number;
  bossType: string;
  /**
   * Independent of boss strength: 0 = barren lair, higher = richer haul.
   * Soft-correlated with rarity at spawn, never guaranteed.
   */
  treasureTier: number;
  kind: DungeonKind;
  /** Optional economy mineral deposit id when placed on/near one. */
  mineralDepositId?: number | null;
  /** Year appeared (generation year or spontaneous spawn). */
  appearedYear: number;
  /** Linked markers layer id (`type: "dungeon-site"`). */
  markerId?: number | null;
}

export interface Province {
  i: number;
  removed?: boolean;
  state: number;
  lock?: boolean;
  center: number;
  burg: number;
  name: string;
  formName: string;
  fullName: string;
  color: string;
  coa: Emblem | null;
  pole?: [number, number];
  area?: number;
  rural?: number;
  urban?: number;
  burgs?: number[];
  /** Regional public-order score from 0 (unsafe) to 100 (secure). */
  security?: number;
  /** Regional public-health and cleanliness score from 0 (unsanitary) to 100 (sanitary). */
  sanitation?: number;
  /** Regional medical-care civic score from 0 (no usable care) to 100 (fueled hospital). */
  medicalCare?: number;
  /** Regional drinking-water quality score from 0 (contaminated) to 100 (secure). */
  waterSecurity?: number;
}

export interface Religion extends NamedReligion {
  i: number;
  code?: string;
  origins?: number[] | null;
  lock?: boolean;
  removed?: boolean;
  cells?: number;
  area?: number;
  rural?: number;
  urban?: number;
}

/**
 * A downhill lava flow from an active volcanic crater. Same variable-width polyline geometry
 * as a river, but it is not water: no flux, no erosion, no navigation, no `cells.r` write.
 */
export interface LavaFlow {
  i: number;
  /** Packed crater (source) cell. */
  source: number;
  /** Last cell of the flow (land terminus or the water cell it poured into). */
  mouth: number;
  cells: number[];
  points?: Point[];
  widthFactor: number;
  sourceWidth: number;
  /** Grid cell of the tagged volcanic peak this flow belongs to. */
  volcanoGridCell: number;
}

export interface River {
  i: number;
  source: number;
  mouth: number;
  parent: number;
  basin: number;
  length: number;
  discharge: number;
  width: number;
  widthFactor: number;
  sourceWidth: number;
  /** User-controlled source height above sea level, in metres. */
  sourceElevation?: number;
  /** Whether the source elevation follows terrain automatically or was entered in the editor. */
  sourceElevationMode?: "auto" | "manual";
  /** User-controlled temperature at the uppermost river cell, in degrees Celsius. */
  sourceWaterTemperature?: number;
  /**
   * Derived surface conditions keyed by packed-cell id. Values are deterministic
   * estimates, not a full hydraulic simulation.
   */
  cellHydrology?: Record<number, RiverCellHydrology>;
  name: string;
  type: string;
  cells: number[];
  points?: Point[];
}

export interface RiverCellHydrology {
  /** Estimated surface-flow velocity in metres per second. */
  surfaceVelocity: number;
  /** Estimated channel depth in metres. This is a display estimate, not terrain data. */
  waterDepth: number;
  /** Estimated surface-water temperature in degrees Celsius. */
  waterTemperature: number;
}

/** A candidate route removed by route generation, kept for debugging network gaps. */
export interface PrunedRoute {
  /** The removed route as generated, including its planned river crossings. */
  route: Route;
  reason: "impassableRiverCrossing" | "seaShipPassage" | "riverNavigation";
  /**
   * Gap repair outcome for an impassable land route: "connected" when the surviving local
   * network already joins its burgs and junctions, "detoured" when detour routes were added,
   * "partial"/"failed" when some/all local components stayed apart.
   */
  repair?: "connected" | "detoured" | "partial" | "failed";
  /** Ids of the routes added as detours for this gap. */
  detourRouteIds?: number[];
}

export interface Route {
  /** A surveyed dry city connection must retain all waypoints, including same-cell points. */
  fixedSettlementApproach?: boolean;
  /** Unsmooth shared bridge geometry. Original points allow fresh revalidation after water edits/load. */
  riverRoadConvergence?: { originalPoints: [number, number, number][]; pointsKey: string; burgIds: number[] };
  /** Exact physical shape is resolved through the current world registry. */
  registeredConnectionId?: number;
  /** Actual road/channel intersections resolved after candidate water routes. */
  riverCrossings?: import("@/utils/riverCrossing.types").RiverRouteCrossing[];
  i: number;
  group: string;
  feature: number;
  points: [number, number, number][];
  cells?: number[];
  /**
   * Legacy marker of a river lane (maps generated before stage H4). Read the vessel of any
   * water lane with `routeVessel` (utils/routeVessel.ts), never this field directly.
   */
  navigation?: "river";
  /**
   * The vessel that sails a water lane (group "searoutes"; docs/plan/fmg-harbour-model.md §6.3):
   * "sea" for sea-going ships, "river" for river craft. A river lane follows the directed
   * RiverNavigationGraph and is deliberately excluded from `pack.cells.routes`, which is
   * bidirectional. Written by generation from stage H4; absent on older maps.
   */
  vessel?: "sea" | "river";
  /**
   * "waterMesh": a water lane laid on the drawn water (stage H4b, docs/plan/fmg-harbour-model.md
   * §18): its points are the drawn line, so renderers join them straight instead of curving them.
   * "bankGraph": a land road laid on the graph that keeps river banks apart (stage H5, §20): its
   * points are the drawn line too (corners already rounded), and it crosses rivers only on its
   * straight crossings.
   */
  geometry?: "waterMesh" | "bankGraph";
  /** A cross-State trade or pilgrimage trail, rather than State-maintained infrastructure. */
  international?: boolean;
  merged?: boolean;
  name?: string;
  /** Runtime: computed by editor */
  length?: number;
  /** Runtime: set by user in editor */
  lock?: boolean;
  /**
   * Accumulated commercial traffic on this route: one point per caravan that departed along it,
   * decayed each simulation year (`ROUTE_TRAFFIC_ANNUAL_RETENTION`). Written by the Economy
   * extension only; absent on maps that never ran a trade cycle. Public Works promotes a busy
   * enough `trails` route to `roads` once its owning state can pay for the paving
   * (docs/plan/economy-coupling-audit.md L8 stage 2).
   */
  traffic?: number;
  /**
   * Pin from a future route editor. Absent means classifyRouteSurface derives
   * the wearing course. Generators and publicWorks promotion must not write this.
   */
  surface?: import("@/utils/roadSurface").RoadSurfaceId;
}

export interface WarForces {
  infantry: number;
  cavalry?: number;
  naval?: number;
  total: number;
}

export interface WarPledge {
  type: "burg_cession" | "war_subsidies" | "trade_privilege" | "none";
  burgId?: number;
  burgName?: string;
  amount?: number;
  description: string;
}

export interface WarParticipant {
  stateId: number;
  side: "attacker" | "defender";
  role: "leader" | "ally" | "vassal";
  motivation?: string;
  motivationLabel?: string;
  pledge?: WarPledge;
  transitType?: "naval_expedition" | "military_transit" | "direct_border";
  transitDetail?: string;
  vesselsUsed?: number;
  forces: WarForces;
}

export interface WarNonBelligerent {
  stateId: number;
  targetStateId?: number;
  action: "severed_defense_pact" | "avoided_war";
  reason: string;
}

export interface WarDetails {
  id: string;
  name: string;
  casusBelliCategory: string;
  casusBelliAction: string;
  casusBelliReason: string;
  startYear: number;
  endYear?: number;
  attackerLeader: number;
  defenderLeader: number;
  targetBurgId?: number;
  participants: WarParticipant[];
  nonBelligerents?: WarNonBelligerent[];
  outcome?: string;
}

export interface Campaign {
  name: string;
  start: number;
  end?: number;
  attacker: number;
  defender: number;
  details?: WarDetails;
  /** The war's key in an imported chronicle, so importing it again replaces this record. */
  chronicleKey?: string;
}

export interface ChronicleEvent {
  id: string;
  yearsAgo: number;
  from: number;
  to: number;
  fromBurg?: number;
  toBurg?: number;
  action: string;
  rawText: string;
  warId?: string;
  transitType?: "naval_expedition" | "military_transit" | "direct_border";
  tacticalRole?: "concentrated" | "divide" | "leader";
  routeCells?: number[];
}

/** How races compose a polity — derived from culture.monoRacial on generation. */
export type StateRacialComposition = "mono" | "mixed";

export interface State {
  i: number;
  name: string;
  expansionism: number;
  capital: number;
  type: string;
  center: number;
  culture: number;
  /**
   * Fantasy multi-race maps: `mono` = purity ethnostate of the culture's race;
   * `mixed` = multi-racial society (default / non-fantasy).
   */
  racialComposition?: StateRacialComposition;
  coa: Emblem | null;
  lock?: boolean;
  removed?: boolean;
  pole?: [number, number];
  neighbors?: number[];
  color?: string;
  cells?: number;
  area?: number;
  burgs?: number;
  rural?: number;
  urban?: number;
  campaigns?: Campaign[];
  diplomacy?: (string | string[] | ChronicleEvent[] | [string, ChronicleEvent])[];
  formName?: string;
  fullName?: string;
  form?: string;
  military?: MilitaryRegiment[];
  provinces?: number[];
  temp?: Record<string, number> & { platoons?: Platoon[] };
  alert?: number;
  salesTax?: number;
  pollTax?: number;
  /**
   * Duty this state levies on goods a market inside its territory imports from a market in a
   * *different* state (no charge on inter-market trade within the same state). Seeded from
   * `salesTax` (`IMPORT_DUTY_SALES_TAX_SHARE`) — see `taxes-generator.ts`'s `defineTaxRates()`.
   * docs/plan/economy-coupling-audit.md L10.
   */
  importDuty?: number;
  /** L2 public treasury stock (institutional cash). */
  treasury?: number;
  /**
   * The State's income of its last twelve tax cycles, newest last. Its reserve is kept against their
   * yearly mean, so a harvest season's thin sales tax is not read as a lasting fall
   * (docs/plan/state-reserve-annual-income.md).
   */
  reserveIncomeMonths?: number[];
  /**
   * L1 crown household purse — court/institutional household cash, distinct from the ruler's
   * personal Character.wealth (L0) and from public treasury (L2).
   * docs/plan/multi-ledger-fiscal-architecture.md PR-2.
   */
  householdPurse?: number;
  /**
   * L3a department spendable balances (marshalcy…ecclesiastica). Credited each cycle from the
   * form's nominal department shares; office personal stipends draw from here. Military troop
   * upkeep and field-commander pay prefer L3a.marshalcy before L2 (PR-5). Vacant offices leave
   * balances parked. docs/plan/multi-ledger-fiscal-architecture.md PR-3/PR-5.
   */
  departmentBalances?: {
    marshalcy: number;
    chancery: number;
    stewardship: number;
    spymastery: number;
    ecclesiastica: number;
    /**
     * Public Works (roads, harbours, granaries). Like marshalcy — and unlike the other four —
     * this balance has a real spending sink and is exempt from the L3a over-cap remit, so a
     * small state can save toward one paving project across several years
     * (docs/plan/economy-coupling-audit.md L8 stage 2).
     */
    publicWorks: number;
  };
  /**
   * 0..1 EWMA gauge of how well-funded each non-marshalcy department has *been* recently
   * (liquidity scale, not an objective Need like Marshalcy's). Undefined until Economy's
   * allocateTreasury() has run at least once; reads as 1 (healthy) via
   * treasuryAllocation.ts's ensureDepartmentServiceLevel(). Downstream effects (e.g.
   * Stewardship → administrative-upkeep in taxes-generator.ts) read this with a 1-cycle lag.
   * docs/plan/department-budget-spending-effects.md §3/PR-17b.
   */
  departmentServiceLevel?: {
    chancery: number;
    stewardship: number;
    spymastery: number;
    ecclesiastica: number;
    publicWorks: number;
  };
  /**
   * Player policy lever (PR-17c): per-department multiplier (0.5-1.5) on top of the form
   * baseline share, Chancery/Stewardship/Spymastery/Ecclesiastica only — Marshalcy already has
   * War Footing, Household has its own living-cost texture. Missing key = 1 (unchanged from
   * baseline). A value below 1 is a deliberate spending cut: the freed share is not
   * redistributed to other departments, so it stays in state.treasury as real savings.
   * docs/plan/department-budget-spending-effects.md §4.
   */
  departmentBudgetMultiplier?: {
    chancery?: number;
    stewardship?: number;
    spymastery?: number;
    ecclesiastica?: number;
    publicWorks?: number;
  };
  /** Fraction of population-equivalent grain paid to the suzerain each generation (Vassal states only). */
  tributeRate?: number;
  /** Computed grain-equivalent tribute amount paid to the suzerain (Vassal states only). */
  tributePaid?: number;

  // ── Treasury department allocation (docs/plan/state-treasury-department-budget.md §4) ──
  /** Marshalcy funding ratio (allocated Budget ÷ getStateMilitaryUpkeep Need). Undefined until Economy's allocateTreasury() has run at least once. */
  militaryFundingRatio?: number;
  /**
   * Accumulates while militaryFundingRatio stays below the well-funded tier, decays while
   * above it (§4.3). Crossing the event threshold dispatches "fmg:military-discontent-threshold"
   * once per upward crossing; no consequence is wired to that event yet (deferred to a future
   * nobility coup/mutiny mechanic).
   */
  militaryDiscontent?: number;
  /**
   * Explicit war-economy policy lever (multi-ledger PR-6). When true, allocateTreasury reweights
   * department shares toward marshalcy (and form-protected secondaries). Not the same as
   * diplomacy Enemy — AI may sync this from Enemy diplomacy unless warFootingPlayerLocked.
   */
  warFooting?: boolean;
  /**
   * When true, AI will not auto-toggle warFooting (player set it via HUD). Cleared when the
   * state leaves war and AI demobilizes, or when the player toggles again into the AI-aligned state.
   * Multi-ledger PR-7.
   */
  warFootingPlayerLocked?: boolean;
  /**
   * Temporary troop-target uplift fraction (0..~0.25) written by Economy when warFooting is on
   * and marshalcy Budget exceeds Need. Read by `effectiveTroopTarget` (manpower.ts). 0 / unset
   * when inactive. docs/plan/state-treasury-department-budget.md §4.4 case β.
   */
  militaryMobilizationBoost?: number;
  /**
   * Outstanding public debt principal (L2 liability). Serviced each tax cycle; Republic/Monarchy
   * may issue thin war debt when war footing and cash-strapped. Multi-ledger PR-7.
   * Counterparty is `creditPoolBalance` (PR-9 anonymous moneylender pool).
   */
  publicDebt?: number;
  /**
   * PR-9 anonymous credit pool (moneylender v0) — liquid reserves that fund publicDebt issues
   * and receive interest, principal repayments, and most tax-farm skims.
   */
  creditPoolBalance?: number;
  /**
   * PR-10 primary named moneylender (usually capital market manager) for UI / diplomacy hooks.
   */
  primaryMoneylenderId?: number;
  /** Display name of primaryMoneylenderId (last tax-cycle snapshot). */
  primaryMoneylenderName?: string;
  /**
   * PR-10 effective monthly interest rate on publicDebt (greed/form/support scaled).
   * Written each fiscal cycle; undefined until Economy has run allocate/collectTaxes once.
   */
  debtInterestRate?: number;
  /**
   * PR-11 relative negotiation modifier on the computed rate (−0.25 … +0.25).
   * Negative = ruler successfully pressed for cheaper credit.
   */
  debtRateNegotiation?: number;
  /**
   * PR-11: consecutive tax cycles where interest was not fully paid.
   */
  debtMissedInterestCycles?: number;
  /**
   * PR-11: true while missed-interest streak is at/above threshold — new borrowing frozen.
   */
  debtInDefault?: boolean;
  /**
   * PR-12: military coup risk sticky flag while discontent is high during default.
   */
  debtCoupRisk?: boolean;
  /**
   * PR-13: consecutive tax cycles at acute debt-coup risk (toward success).
   */
  debtCoupRiskStreak?: number;
  /**
   * PR-12: sticky assembly-support penalty after debt coup-risk (subtracted in getCouncilSupport).
   */
  debtCoupSupportPenalty?: number;
  /** PR-12: last-cycle credit-pool flight amount while in default. */
  lastDebtPoolFlight?: number;
  /** PR-12: last-cycle syndicate personal wealth haircut while in default. */
  lastDebtMerchantHaircut?: number;
  /**
   * PR-13: last successful debt-coup ruler transfer snapshot.
   */
  lastDebtCoup?: {
    oldRulerId: number;
    newRulerId: number;
    oldRulerName?: string;
    newRulerName?: string;
  };
  /**
   * PR-14: post-coup legitimacy 0–100 (undefined = no recent coup).
   */
  coupLegitimacy?: number;
  /**
   * PR-14: sticky civil unrest after a debt coup.
   */
  civilUnrest?: boolean;
  /** PR-14: tax cycles while civil unrest has been active. */
  civilUnrestCycles?: number;
  /**
   * PR-15: living deposed ruler id for legitimacy war.
   */
  legitimacyPretenderId?: number;
  legitimacyPretenderName?: string;
  /** PR-15: legitimacy war (pretender vs regime) is active. */
  legitimacyWarActive?: boolean;
  /** PR-15: ticks while legitimacy war has been open. */
  legitimacyWarTicks?: number;
  /**
   * PR-15: trade income multiplier while foreign debt is in default (< 1 when sanctioned).
   */
  tradeSanctionMult?: number;
  /** PR-15: creditor state ids applying trade sanctions. */
  tradeSanctionCreditorIds?: number[];
  /** PR-15: income blocked by trade sanctions this tax cycle. */
  lastTradeSanctionBlocked?: number;
  /**
   * PR-15 sovereign credit rating (bond market).
   */
  creditRating?: "AAA" | "AA" | "A" | "BBB" | "BB" | "B" | "CCC" | "D";
  creditRatingScore?: number;
  /** PR-15 effective bond-market monthly rate after rating. */
  bondMarketRate?: number;
  /** PR-15 last secondary-market bond transfer amount. */
  lastBondSecondaryTransfer?: number;
  /**
   * PR-15 council session replay snapshots (faction graphs).
   */
  councilSessionSnapshots?: {
    sessionNumber: number;
    year: number;
    month: number;
    support: number;
    debtVoteYes: number;
    lineVotes: {
      debtIssue: number;
      warFooting: number;
      extraordinaryTax: number;
      militaryExpansion: number;
    };
    factions: { faction: string; share: number; lean: number; contribution: number }[];
    councilFailed: boolean;
    notes: string;
  }[];
  /**
   * PR-13 foreign/international debt principal total (sum of foreignLoans).
   */
  foreignDebt?: number;
  /**
   * PR-13/14 bilateral or bond-market foreign loans (外債).
   */
  foreignLoans?: {
    creditorStateId: number;
    creditorName: string;
    principal: number;
    interestRate: number;
    missedInterestCycles?: number;
    inDefault?: boolean;
    viaBondMarket?: boolean;
  }[];
  /** PR-14: any foreign loan currently in default. */
  foreignDebtInDefault?: boolean;
  /** PR-13 last-cycle foreign debt issued. */
  lastForeignDebtIssued?: number;
  /** PR-13 last-cycle foreign interest paid. */
  lastForeignDebtInterest?: number;
  /** PR-13 last-cycle foreign principal repaid. */
  lastForeignDebtRepaid?: number;
  /** PR-14 last-cycle bond-market issue amount. */
  lastBondMarketIssue?: number;
  /** PR-14 diplomacy chill count last foreign-service cycle. */
  lastForeignDiplomacyWorsened?: number;
  /** PR-14 diplomacy thaw count last foreign-service cycle. */
  lastForeignDiplomacyImproved?: number;
  /**
   * PR-13 council session chronicle (ring buffer).
   */
  councilSessionLog?: {
    id: number;
    kind: string;
    summary: string;
    year: number;
    month: number;
    support?: number;
    yesShare?: number;
    amount?: number;
    factionDetail?: string;
    messageKey?: string;
    messageParams?: Record<string, string | number>;
  }[];
  /** PR-13 assembly session counter. */
  councilSessionNumber?: number;
  /** Harvest-failure stage machine position, judged from the State's harvest shortfall.
   *  docs/plan/harvest-weather-variability.md §4.5. */
  droughtStage?: "calm" | "watch" | "active" | "severe" | "recovering";
  /** 0..1 this year's weather harvest shortfall before relief (1 − weighted harvest factor). */
  droughtSeverity?: number;
  /** Consecutive years at droughtStage active/severe — feeds the severity escalation rule. */
  droughtYears?: number;
  /** The same stage while a cold episode lasts, "calm" otherwise; the chronicle calls it a cold harvest. */
  coldHarvestStage?: "calm" | "watch" | "active" | "severe" | "recovering";
  /** droughtSeverity while a cold episode lasts, 0 otherwise. */
  coldHarvestSeverity?: number;
  /** 0..1 this year's weather harvest shortfall after the grain famine relief carried in. */
  climateFoodStress?: number;
  /** Money paid this year in famine relief, alms and grain (0 outside a famine or with nothing to pay
   *  with). For a Union, its towns paid it. docs/plan/famine-relief-and-discontent.md §4.3. */
  lastDisasterRelief?: number;
  /** This year's famine relief by means: remission granted, alms and grain paid, grain delivered
   *  (lots). docs/plan/famine-relief-and-discontent.md §4.3. */
  lastReliefByMeans?: { year: number; remission: number; alms: number; grain: number; grainDelivered: number };
  /** 0..1 this year's relief granted against the value of the people's grain shortfall (§4.4). */
  reliefCoverage?: number;
  /** Poll tax still to be forgone this year as famine remission; collectTaxes() draws it down (§4.3). */
  reliefRemissionCredit?: number;
  /**
   * This year's adults (population points) who fled the State's famine-stricken countryside
   * (`fled`), settled in another State's towns (`out`) and came from another State (`in`).
   * docs/plan/famine-relief-and-discontent.md §4.7.
   */
  emigration?: { year: number; fled: number; out: number; in: number };
  /**
   * Taxes the State did not collect in the last tax cycle because its towns were in uprising
   * (docs/plan/famine-relief-and-discontent.md §4.8): the poll tax (lord's levy included) of the
   * towns and their countryside, left in the households' purses, and the towns' sales tax, handed
   * back to the town treasuries; and the poll tax it remitted to towns answering their petitions.
   * Missing = none withheld or remitted.
   */
  /**
   * Towns that left this State in the last 12 months (month index and burg id), for the civil
   * unrest that many departures bring (docs/plan/burg-defection.md §4.6).
   */
  defectionLog?: { month: number; burgId: number }[];
  uprisingWithheld?: {
    pollTax: number;
    salesTax: number;
    towns: number;
    /** Poll tax forgone in the towns (and their hinterlands) whose petition the ruler answered with a remission. */
    remittedPollTax: number;
    remittedTowns: number;
  };
  /**
   * Generic disaster chronicle (ring buffer, max 24), appended only on stage transitions.
   * Same "summary is a required plain string, no dialog required" shape as councilSessionLog.
   * docs/plan/climate-disaster-drought.md §3.4.
   */
  disasterLog?: {
    id: number;
    kind: "drought" | "coldHarvest" | "wetHarvest";
    stage: "calm" | "watch" | "active" | "severe" | "recovering";
    year: number;
    severity: number;
    reliefSpent?: number;
    summary: string;
  }[];
  /**
   * PR-8 assembly support snapshot (0–100) from the last tax cycle / support refresh.
   */
  councilSupport?: number;
  /**
   * PR-12 faction bloc shares (court/merchants/military/clergy), last refresh.
   */
  councilFactionShares?: {
    court: number;
    merchants: number;
    military: number;
    clergy: number;
  };
  /** PR-12 last debt-issue vote yes share (0–1). */
  councilLastDebtVoteYes?: number;
  /**
   * PR-14 last debt-issue vote per-faction detail.
   */
  councilLastVoteFactionDetail?: {
    faction: string;
    share: number;
    lean: number;
    contribution: number;
  }[];
  /**
   * PR-14 last yes-share snapshot for each budget line.
   */
  councilLastLineVotes?: {
    debtIssue: number;
    warFooting: number;
    extraordinaryTax: number;
    militaryExpansion: number;
  };
  /**
   * PR-11 thin budget-line approvals (support thresholds + PR-12 faction votes). Refreshed each tax cycle.
   * PR-17f adds the 4 department-budget-cut lines (docs/plan/department-budget-spending-effects.md
   * §4): gates a player's departmentBudgetMultiplier < 1 for that department —
   * applyDepartmentBudgetOverride() reverts an unapproved cut to baseline (1.0) for the cycle.
   */
  councilApprovals?: {
    debtIssue: boolean;
    warFooting: boolean;
    extraordinaryTax: boolean;
    militaryExpansion: boolean;
    cutChancery: boolean;
    cutStewardship: boolean;
    cutSpymastery: boolean;
    cutEcclesiastica: boolean;
    cutPublicWorks: boolean;
  };
  /** PR-8: whether the last wartime assembly vetoed part of revenue. */
  councilLastFailed?: boolean;
  /** PR-8: last cycle tax-farm leak amount (for UI). */
  lastTaxFarmLeak?: number;
  /** PR-8: last cycle auto debt issued. */
  lastDebtIssued?: number;
  /** PR-8: last cycle debt principal repaid. */
  lastDebtRepaid?: number;
  /**
   * PR-12 domain-levy → poll-tax collection multiplier applied last collectTaxes (≈0.9–1.13).
   */
  domainPollTaxMultiplier?: number;
  /**
   * PR-17g — 0..100 accumulated diplomatic reputation, driven by Chancery's departmentServiceLevel
   * (recovers while well-funded, decays while neglected — same accumulate/decay shape as
   * militaryDiscontent, mirrored rather than inverted: high is good here). Undefined reads as 100
   * (healthy) until Economy's chanceryDiplomacy.ts has run at least once.
   * docs/plan/department-budget-spending-effects.md §3.4.
   */
  diplomaticReliability?: number;
  /**
   * PR-17h — 0..100 accumulated religious unrest, driven by Ecclesiastica's departmentServiceLevel
   * (grows while neglected — Theocracy faster, decays while well-funded). Feeds a councilSupport
   * penalty above RELIGIOUS_UNREST_SUPPORT_PENALTY_FLOOR (ecclesiasticaUnrest.ts), which in turn
   * gates debt issuance, war footing, and every department-budget cut (PR-17f).
   * docs/plan/department-budget-spending-effects.md §3.3.
   */
  religiousUnrest?: number;
  /** Salt trading rights and retail levy; absent legacy policy starts open and untaxed. */
  saltPolicy?: {
    mode: "open" | "monopoly";
    taxRate: number;
    automated: boolean;
    compulsoryPurchase: boolean;
    unrest: number;
    revolt: boolean;
    lastDecisionMonth?: number;
    lastDecision?: "approved" | "rejected" | "unchanged";
  };

  // ── Manpower simulation ──
  /**
   * True after initial under-arms headcount has been deducted from civilian maleAdults
   * so troops are not double-counted in the population pyramid.
   */
  manpowerReconciled?: boolean;
  /** 0..1 wartime supply strain (Economy warIntensity / food logistics). */
  supplyStrain?: number;
  /**
   * Raw-score-unit aggregate stock of food-tagged goods reachable by this state (Economy
   * extension, burg-weighted apportionment across market territories; refreshed every
   * production cycle by stateEconomySummary.ts's refreshStateEconomySummaries()).
   */
  foodStock?: number;
  /** State-wide public-order score from 0 (unsafe) to 100 (secure). */
  security?: number;
  /** State-wide public-health and cleanliness score from 0 (unsanitary) to 100 (sanitary). */
  sanitation?: number;
  /** State-wide medical-care civic score from 0 (no usable care) to 100 (fueled hospital). */
  medicalCare?: number;
  /** State-wide drinking-water quality score from 0 (contaminated) to 100 (secure). */
  waterSecurity?: number;
  /**
   * Practice shares (0..1) of erroneous medical doctrines, written by settleTechnologyAnnual()
   * so Characters can read them from the pack (docs/plan/technology-tree-and-erroneous-knowledge.md
   * §6.1). Absent when the erroneous-knowledge setting is off; a missing field is 0.
   */
  medicalDoctrine?: { bloodletting?: number; mercurialTherapy?: number; miasma?: number; arsphenamine?: number };
  /**
   * 0..1 how much strangers mix in this State (technology era and war), written by
   * settleTechnologyAnnual(); Characters multiply it by town size for the great-pox pressure
   * (technology-tree-and-erroneous-knowledge.md §6.3). Absent when the setting is off.
   */
  contactMobility?: number;
}

export interface Zone {
  i: number;
  name: string;
  type: string;
  cells: number[];
  color: string;
  hidden?: boolean;
}

/**
 * A face of super-natural/underground geography projected onto surface cells
 * (docs/plan/underground-realm-and-supernatural-areas.md §2.2, §5.1/§5.3).
 * Distinct from `Zone` (a manual, unstructured map annotation): this is generator-owned,
 * causal data — economy, danger, and political systems read and write it.
 */
export type SubterraneanDomainKind = "dwarfHold" | "wildCavern" | "chasmHive" | "wormReach";

export interface SubterraneanDomain {
  i: number;
  kind: SubterraneanDomainKind;
  name?: string;
  /** Owning race (unclaimed wildCavern has none). Independent of `cells.state`. */
  raceId?: number;
  /** Surface cells this domain occupies the underside of — the "face" of the domain. */
  cells: number[];
  /** Surface cells where the domain opens to daylight (Burg / cave marker placement). */
  entrances: number[];
  /** Deepest reachable layer: 1 shallow, 2 deep, 3 abyssal (docs §1.2). */
  depth: 1 | 2 | 3;
  /** Abstract total cavity volume — Σ area × void × depth factor. Physical ceiling on capacity. */
  voidVolume: number;
}

export type MilitaryFormation = "square" | "wedge" | "line" | "loose";

export interface MilitaryUnit {
  icon: string;
  name: string;
  rural: number;
  urban: number;
  crew: number;
  power: number;
  type: string;
  separate: number;
  /** Whether the unit can be recruited. Omitted/undefined counts as enabled — only `false` disables it. */
  enabled?: boolean;
  biomes?: number[];
  states?: number[];
  cultures?: number[];
  religions?: number[];
  /**
   * Per-State technology gate (docs/plan/military-era-progression.md §3). Omitted = always
   * recruitable (matches every pre-existing unit's behavior). When present, a State can only
   * recruit this unit once its own technologyProgress stage for `id` reaches `minimum`; below
   * that the unit is skipped entirely for that State (see passUnitLimits() in
   * military-generator.ts). `TechnologyStage` is intentionally inlined as a string union here
   * (not imported from generators/technologyTypes.ts) to keep this base types module free of
   * generator dependencies — keep the literals in sync with TECHNOLOGY_STAGES.
   */
  requiresTechnology?: { id: string; minimum: "known" | "demonstrated" | "adopted" | "diffused" };
  /**
   * Name(s) of older unit(s) this one gradually supersedes as `requiresTechnology`'s adoption
   * share grows (docs/plan/military-era-progression.md §3.3). Accepts a single name or an array —
   * e.g. riflemen obsoletes both "musketeers" (the unit it's a direct upgrade of) and "archers"
   * (a separate, older ranged lineage that never had its own obsoletes relationship — see §3.3's
   * "riflemen also obsoletes archers" addendum). An obsoleted unit is never deleted or
   * force-replaced — only its effective recruitment share shrinks as this unit's share grows.
   */
  obsoletes?: string | string[];
}

export interface MilitaryRegiment {
  i: number;
  /** Recruitment ceiling; excludes undead units in a mixed regiment. */
  t: number;
  name: string;
  a: number;
  s: number;
  cell: number;
  x: number;
  y: number;
  bx: number;
  by: number;
  u: Record<string, number>;
  /**
   * Equipment-gated unit establishment. These soldiers are intended for this regiment but are
   * not yet under arms; their equipment is procured by the Economy before they join `u`.
   */
  plannedU?: Record<string, number>;
  n: number;
  type: string;
  icon?: string;
  children?: MilitaryRegiment[];
  state: number;
  angle?: number;
  /** State id of the vassal territory this regiment is garrisoned in, if not stationed at home. */
  garrisonHost?: number;
  /**
   * Primary recruitment province for manpower fill/draft (docs/plan/military/manpower-ecosystem.md §4.2).
   * Set at Military.generate from the spawn anchor cell; 0 = no province / statewide pool.
   */
  homeProvince?: number;
  /**
   * Combat effectiveness 0..1 (1 = fully trained). Fresh recruits dilute quality
   * (manpower-ecosystem Phase 5). Omitted/undefined treated as 1 for legacy data.
   */
  quality?: number;
  /** True for the state's dedicated capital guard regiment (never merged with field armies). */
  isCapitalGuard?: boolean;
  /**
   * Raised from burial remains by a Lich, not recruited from the living. Excluded from the
   * manpower ledger (src/generators/manpower.ts's landRegiments) so undead headcount does
   * not draft or demobilize civilians.
   */
  isRisen?: boolean;
  /** pack.characters id of the officer commanding this regiment, if one has been assigned. */
  commanderId?: number;
  /** Tactical formation adopted by this regiment. */
  formation?: MilitaryFormation;
  /**
   * Movement (docs/plan/military-movement.md Phase 2), all set together by
   * regimentMovement.ts and cleared together once the destination is reached or abandoned.
   * `undefined` destinationCell/path means the regiment is holding its current position.
   */
  /** Cell this regiment is currently marching toward. */
  destinationCell?: number;
  /** Ordered land/sea-route (or off-road BFS) cell sequence from march start to `destinationCell`, inclusive. */
  path?: number[];
  /** Index into `path` of the last fully-reached node; `path[pathIndex]` === `cell`. */
  pathIndex?: number;
  /** Map-unit distance advanced past `path[pathIndex]` toward `path[pathIndex + 1]`, used to interpolate `x`/`y` between ticks. */
  edgeProgress?: number;
  /** True when `path` came from the off-road cells.c fallback (no charted road/trail) rather than a route graph — see regimentMovement.ts's OFF_ROAD_SPEED_MULTIPLIER. */
  offRoad?: boolean;
  /**
   * `i` of the field army this regiment was split off from as a detachment (docs/plan/military-movement.md
   * Phase 4, dynamic hierarchy mode only). Undefined for ordinary regiments. Only meaningful until the next
   * full `Military.generate()` rebuild — like `i` itself, it is not a stable cross-rebuild identity.
   */
  parentId?: number;
  /** Current tactical status for rendering action icons (e.g. 🎯 for battled, 🎪 for waiting) */
  actionStatus?: "battled" | "waiting";
  /**
   * `targetBurg` of the owning state's StrategicGoal (simulationContext.ts) this regiment is
   * currently counted toward, if any — set by strategic-planner.ts's advanceTension() when it
   * tallies a regiment within reinforcement range of a siege target. Lets evaluatePlans() clear
   * march orders only for regiments tied to a cancelled goal instead of the whole army (see
   * docs/plan/military-time-advance-review-findings.md §1.7). A regiment left without a goal
   * this way isn't immediately re-tasked — it falls back to its own local reaction-layer
   * decision (regimentMovement.ts's applyReactionMarchOrder) until the ruler issues a new one.
   */
  goalTargetBurg?: number;
}

export interface Platoon {
  cell: number;
  a: number;
  t: number;
  x: number;
  y: number;
  u: string;
  n: number;
  s: number;
  type: string;
  children?: Platoon[];
  /** Province id this platoon was recruited in (0 = no province). */
  province: number;
  /** Ocean/sea feature id for naval units. */
  waterBody?: number;
}

export interface NameBase {
  name: string;
  i: number;
  min: number;
  max: number;
  d: string;
  m: number;
  b: string;
}
