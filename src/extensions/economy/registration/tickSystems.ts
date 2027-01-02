import { FAST_ADVANCE_COARSE_GATE_DAYS, isStateInActiveConflict, mapSetting } from "@/extensions/hostCore";
import { measureTickStep } from "@/extensions/hostUtils";
import {
  applyHoldingInfrastructureFloors,
  applyHoldingSanitationFloors
} from "@/extensions/nobility/holdings/governanceActions";
import { MEAN_DAYS_PER_MONTH, MEAN_DAYS_PER_YEAR } from "@/runtime/calendarDuration";
import type { DataTopic } from "@/runtime/worldRuntime";
import { getWarRearBurden } from "@/simulation/warStatusSettings";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import { getCadencePhase, setCadencePhase } from "../context/cadencePhases";
import { getBurgMarketLedgers, getMineOperations, getWorldContext } from "../economyContext";
import { AcademyKnowledge } from "../generators/academyKnowledge";
import { AcidPlants } from "../generators/acidPlants";
import { AgTechInvestment } from "../generators/agTechInvestment";
import { ApothecaryWorkshops } from "../generators/apothecaryWorkshops";
import { reconcileAnnualBasicEmploymentWorkers } from "../generators/basicEmployment";
import { settleAllAutonomyMoods, settleBurgDefections } from "../generators/burgDefection";
import { syncBurgMarketLedgers } from "../generators/burgMarketLedgers";
import { Caravans } from "../generators/caravans";
import { settleChemMedPracticeDecay } from "../generators/chemMedPractice";
import { ChlorAlkaliPlants } from "../generators/chlorAlkaliPlants";
import { ChlorinePlants } from "../generators/chlorinePlants";
import { ClimateDisasters } from "../generators/climateDisasters";
import { ColdStorageDepots } from "../generators/coldStorageDepots";
import { ConstructionOperations } from "../generators/constructionEmployment";
import { tickConstructionHiring } from "../generators/constructionHire";
import { Dams } from "../generators/dams";
import { DevelopmentPotential } from "../generators/developmentPotential";
import { ElectrolysisPlants } from "../generators/electrolysisPlants";
import { tickEscortHiring } from "../generators/escortHire";
import { tickEscortJobBoard } from "../generators/escortJobPostings";
import { ExperimentalWorkshops } from "../generators/experimentalWorkshops";
import { updateAnnualFaunaCohorts } from "../generators/faunaPopulation";
import { FertilizerInvestment } from "../generators/fertilizerInvestment";
import { tickForestRegrowth } from "../generators/forestStock";
import { FortificationMastery } from "../generators/fortificationMastery";
import { GasPowerStations } from "../generators/gasPowerStations";
import { GreatLibrary } from "../generators/greatLibrary";
import { GuildChapters } from "../generators/guildChapters";
import { GuildKnowledge } from "../generators/guildKnowledge";
import { GuildSuccession } from "../generators/guildSuccession";
import { GuildTreasury } from "../generators/guildTreasury";
import { getForestRegrowthMultiplier, settleAnnualColdClimateKnowledge } from "../generators/heating";
import { HospitalInstallations } from "../generators/hospitalInstallations";
import { IndustrialTechInvestment } from "../generators/industrialTechInvestment";
import { InnFacilities } from "../generators/innFacilities";
import { Levees } from "../generators/levees";
import { settleAnnualLivestockProgress } from "../generators/livestockBodyPolicy";
import { scheduleLivestockFeedPeriods } from "../generators/livestockFeedSchedule";
import { LNGPlants } from "../generators/lngPlants";
import { Markets } from "../generators/markets-generator";
import { MartialDisciplineKnowledge } from "../generators/martialDisciplineKnowledge";
import { MartialIndividualMastery } from "../generators/martialIndividualMastery";
import { MercurialTherapySupply } from "../generators/mercurialTherapySupply";
import { MercuryPlants } from "../generators/mercuryPlants";
import { MineOperations } from "../generators/mineOperations";
import { NitrogenFertilizerInvestment } from "../generators/nitrogenFertilizerInvestment";
import { OilRefineryPlants } from "../generators/oilRefineryPlants";
import { PhosphateFertilizerPlants } from "../generators/phosphateFertilizerPlants";
import { PotashFertilizerInvestment } from "../generators/potashFertilizerInvestment";
import { PowerGridInvestment } from "../generators/powerGridInvestment";
import { PowerStations } from "../generators/powerStations";
import { PublicWorks } from "../generators/publicWorks";
import { RegionalWaterAuthority } from "../generators/regionalWaterAuthority";
import { tickRetailInventory } from "../generators/retailInventory";
import { releaseRuralLaborSurplus } from "../generators/ruralLaborRelease";
import { SmelterOperations } from "../generators/smelterOperations";
import { StateSecretKnowledge } from "../generators/stateSecretKnowledge";
import { SteamIndustry } from "../generators/steamIndustry";
import { SteelConverters } from "../generators/steelConverters";
import { StrategicProcurement } from "../generators/strategicProcurement";
import { SyntheticAmmoniaPlants } from "../generators/syntheticAmmoniaPlants";
import { decayInstructionResidues, dropExpiredHints, tickInstructMissions } from "../generators/technologyInstruct";
import { tickResearchHiring } from "../generators/technologyResearchHire";
import { TelegraphLines } from "../generators/telegraphLines";
import { tickCullHiring } from "../generators/threatCullHire";
import { tickCullJobBoard } from "../generators/threatCullJobPostings";
import { reconcileUrbanCapacityFromFood } from "../generators/urbanFoodCapacity";
import { UrbanLaborIntake } from "../generators/urbanLaborIntake";
import { tickUrbanPregnancy } from "../generators/urbanPregnancy";
import { UrbanWater } from "../generators/urbanWaterSystem";
import { enemyArmyPositions, stepWarIntensity, warIntensityCap } from "../generators/warFront";
import { settleAnnualWoolHerdFactors } from "../generators/woolHerdBalance";
import { ECONOMY_TICK_SYSTEM_IDS, ECONOMY_TICK_TOPIC_CONTRACTS, type EconomyTickSystemId } from "../tickSystemIds";
import { foundMiningTownsSince } from "./economyGeneration";
import { ECONOMY_EXTENSION_ID } from "./extensionEvents";
import type { SettlementScheduler } from "./settlementScheduler";
import { runStateProspecting } from "./stateProspecting";

/** Registers the economy's steps of a simulated day; `owe` receives the calendar months that came due. */
export function registerEconomyTickSystems(api: SimulationExtensionAPI, owe: SettlementScheduler["owe"]): () => void {
  const unregisterTickSystems: (() => void)[] = [];

  // Depleted cells recover a little on every advanceTime() call, independent of
  // whether Shipbuilding (or logging on that cell) is still active — a logged-out
  // shipyard's forest should eventually recover even if the extension is disabled
  // afterward. Harmless no-op while nothing has ever been depleted.
  // Annual State-led surveys replace the former global, omniscient pass. A
  // discovered unclaimed site is reported to Frontier; it is not mined until
  // ordinary expansion has incorporated it into a market area.
  const PROSPECTING_INTERVAL_DAYS = 365;
  /**
   * The economy tick, as a chain of `after`-ordered simulation systems rather than one
   * `economy.tick` run() with ~50 hand-sequenced calls inside it.
   *
   * The host registry already resolves order from declared dependencies
   * (src/generators/simulationSystem.ts), so the sequencing that used to live only in prose
   * comments — "Must run before updateAnnualAgriculture()", "Must run after
   * reconcileAnnualBasicEmploymentWorkers()" — is now `after: [previousId]` the registry
   * enforces, and each step gets its own profiler row instead of hiding inside one
   * `economy:annualUrbanKnowledge` bucket that spanned chemistry plants through great libraries.
   *
   * Ordering constraints that still hold, and why the chain is strictly linear rather than a
   * sparser dependency graph: this is step 1 of docs/plan/economy-coupling-audit.md T1, whose
   * whole point is to freeze *today's* execution order in a machine-readable form before anyone
   * re-derives which of those orderings are real. Relaxing an edge is a deliberate follow-up,
   * not something to guess at during the extraction.
   *
   * Every id sorts lexically before `shipbuilding.tick`, which the registry's tie-break relies on
   * to keep forest regrowth (`economy.forestProspect`) ahead of Shipbuilding's logging in the same
   * phase — the constraint the old single-system comment recorded. Keep the `economy.` prefix.
   *
   * Each step's reads/writes contract lives beside this ordering list in tickSystemIds.ts. This
   * keeps the execution edge and the data edge independently reviewable.
   */
  type EconomyTickSystem = Parameters<typeof api.registerSimulationSystem>[0];

  let nextEconomyTickSystemIndex = 0;
  /**
   * Appends one step to the chain with its own topic contract, and depends on the step registered
   * before it. Unregister handles are collected so cleanup() can drop them in reverse — the
   * registry refuses to remove a system another one still declares `after`.
   *
   * The id must match ECONOMY_TICK_SYSTEM_IDS at this position: that list, not the order these
   * calls happen to appear in below, is the declared execution order, and a call inserted at the
   * wrong place in a 3,700-line file would otherwise silently reorder the tick.
   */
  const registerEconomyTickSystem = (id: EconomyTickSystemId, run: EconomyTickSystem["run"]): void => {
    const index = nextEconomyTickSystemIndex++;
    if (ECONOMY_TICK_SYSTEM_IDS[index] !== id) {
      throw new Error(
        `Economy tick system '${id}' registered at position ${index}, ` +
          `where tickSystemIds.ts declares '${ECONOMY_TICK_SYSTEM_IDS[index] ?? "(past the end)"}'`
      );
    }
    const previous = index > 0 ? ECONOMY_TICK_SYSTEM_IDS[index - 1] : null;
    const after = previous ? [previous] : undefined;
    const topics = ECONOMY_TICK_TOPIC_CONTRACTS[id];
    unregisterTickSystems.push(
      api.registerSimulationSystem({
        id,
        phase: "economy",
        reads: topics.reads,
        writes: topics.writes,
        after,
        cadence: { every: 1 },
        profileLabel: id.replace("economy.", "economy:"),
        run: (context, writer) => {
          if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) return;
          run(context, writer);
          // Compatibility mutations are still direct. Preserve the previous per-tick
          // Economy/State invalidation, but only for a system that declares that topic.
          const compatibilityWrites = topics.writes.filter(
            topic => topic === "extension.economy" || topic === "simulation.states"
          );
          if (compatibilityWrites.length) writer.markChanged(...compatibilityWrites);
        }
      })
    );
  };

  registerEconomyTickSystem("economy.burgDefection", (_context, writer) => {
    // Towns in uprising for a year leave their State (docs/plan/burg-defection.md §4.1).
    if (settleBurgDefections())
      writer.markChanged("map.politics", "map.settlements", "simulation.burgs", "simulation.cells");
    // An autonomous town's mind toward its old State follows its discontent (burg-defection.md D2).
    if (settleAllAutonomyMoods()) writer.markChanged("simulation.burgs");
  });

  registerEconomyTickSystem("economy.marketTerritorySync", (_context, _writer) => {
    // Incorporate last tick's political claims before this cycle's rural
    // production. Same-tick claims are stamped in the finalize-phase sync.
    if (Markets.syncStateBoundedTerritories()) syncBurgMarketLedgers();
  });

  registerEconomyTickSystem("economy.annualAgTech", (_context, writer) => {
    // Must run before updateAnnualAgriculture() so this year's Tools investment feeds
    // this year's yieldPerArea/farmLaborRequired recompute, not next year's
    // (docs/plan/rural-agtech-investment.md §3.5). Industrial tech runs right after so
    // mine/smelter investment claims each market's treasury only after farms have (§6.3).
    let agricultureRefreshed = false;
    AgTechInvestment.settleAnnual();
    // Phosphate Fertilizer purchase, same shared marketTreasury.balance as Tools above but a
    // separate stock/budget calculation — runs before industrial tech so farm investment
    // (Tools + Fertilizer) keeps priority over mine/smelter claims (docs/plan/
    // phosphate-fertilizer-vertical-slice.md §3.8; docs/plan/rural-agtech-investment.md §6.3).
    FertilizerInvestment.settleAnnual();
    // Nitrogen Fertilizer purchase, same shared marketTreasury.balance but a separate
    // stock/budget calculation — runs right after Phosphate Fertilizer so both farm-fertilizer
    // investments keep priority over mine/smelter claims together (docs/plan/
    // synthetic-ammonia-vertical-slice.md §3.7; docs/plan/rural-agtech-investment.md §6.3).
    NitrogenFertilizerInvestment.settleAnnual();
    // Potash purchase (existing wood-ash Good, otherwise sold for glass/soap), same shared
    // marketTreasury.balance but a separate stock/budget calculation — runs right after the
    // other two farm-fertilizer investments so all three keep priority over mine/smelter
    // claims together (docs/plan/fallow-reduction-fertilizer-rotation.md §4.5; docs/plan/
    // rural-agtech-investment.md §6.3).
    PotashFertilizerInvestment.settleAnnual();
    IndustrialTechInvestment.settleAnnual();
    // Allocates last year's PowerStations/GasPowerStations generation capacity (era-6/7 plant
    // block below) to markets by population. Does not touch marketTreasury — PowerStations/
    // GasPowerStations already paid the capital/operating cost
    // (docs/plan/electric-power-and-telegraph.md §3.10, docs/plan/natural-gas-lng-power-
    // generation.md §3.10).
    PowerGridInvestment.settleAnnual();
    // Draws this year's harvest weather per climate zone and writes each cell's harvest factor —
    // must run before the year's harvests so this year's weather feeds this year's harvest
    // (docs/plan/harvest-weather-variability.md §4.3).
    ClimateDisasters.settleAnnual();
    // Smooth per-state livestock husbandry progress (herd-generation lag) after fertilizer
    // investments and before fauna/agriculture recompute (docs/plan/economy/livestock-era-and-tech-hybrid.md §4.3).
    settleAnnualLivestockProgress();
    // The flocks' target follows last year's wool price, before the herds are counted against it
    // (docs/plan/wool-closed-market.md §2.1).
    settleAnnualWoolHerdFactors();
    // Fauna population cohort update (docs/plan/biome-goods-producer-ecosystem.md §4, Phase 2):
    // its own once-per-year guard, independent of agriculture's — no-ops entirely when
    // options.ruralEcosystemDetail === "simplified" (§11.3). Runs before the occupation
    // allocation so herders and haymakers are hired for this year's herd after births, not
    // last year's (E1 §7.58). Herd capacity reads last year's committed pasture.
    updateAnnualFaunaCohorts();
    // Must run before the quarter's food ledger so annual demographic changes
    // alter cultivated area and farm labour without waiting an extra quarter.
    agricultureRefreshed = DevelopmentPotential.updateAnnualAgriculture();
    // Urban counterpart of reconcileSubsistenceCapacityFromFood: hinterland surplus +
    // last-quarter imports rewrite burg.demographics.capacity around seedCapacity.
    // Must run on the same annual refresh so this year's AgTech / drought / fertilizer
    // already sit in ruralFoodCapacity. docs/plan/economy-coupling-audit.md L4.
    if (agricultureRefreshed && reconcileUrbanCapacityFromFood()) {
      writer.markChanged("simulation.burgs");
    }
    // Only release this year's freshly recomputed migratableAdults surplus — running on a
    // tick where agriculture wasn't refreshed would re-read last year's (already-extracted) figures.
    // Options -> Simulation "Settlement growth" gate: "independent" keeps the classic
    // births-only-toward-own-capacity behavior with no deliberate rural→urban movement.
    if (agricultureRefreshed && mapSetting("ruralUrbanMigration") === "megacity") {
      releaseRuralLaborSurplus(getWorldContext());
    }
  });

  registerEconomyTickSystem("economy.caravans", (context, _writer) => {
    const { years: deltaYears, months: deltaMonths, days: deltaDays } = context.delta;
    const effectiveDays = deltaDays + deltaMonths * 30 + deltaYears * 365;
    const caravanTick = measureTickStep("economy:caravanMovement", () => Caravans.tick(effectiveDays));
    measureTickStep("economy:retailInventory", () => tickRetailInventory());
    measureTickStep("economy:strategicProcurement", () =>
      StrategicProcurement.reconcileCaravans(caravanTick.arrived, caravanTick.lost)
    );
    // Trade animation redraw is owned by registerDrawLayerHook after extension.economy
    // commits through RenderCoordinator (P2-12) — do not call draw* from the tick.
  });

  registerEconomyTickSystem("economy.warIntensity", (context, _writer) => {
    const { years: deltaYears, months: deltaMonths, days: deltaDays } = context.delta;
    const effectiveDays = deltaDays + deltaMonths * 30 + deltaYears * 365;
    // Only conflicts that are currently progressing affect the wartime economy.
    const states = getWorldContext().pack.states;
    const statesAtWar = new Set<number>();
    if (states) {
      for (const state of states) {
        if (!state.removed && isStateInActiveConflict(state.i)) {
          statesAtWar.add(state.i);
        }
      }
    }

    const enemyArmies = states ? enemyArmyPositions(states, statesAtWar) : new Map();
    const rearBurden = getWarRearBurden();

    // Update war duration and intensity for burgs; roll up supplyStrain onto states for manpower draft
    const ledgers = getBurgMarketLedgers();
    const burgs = getWorldContext().pack.burgs;
    const supplyByState = new Map<number, { sum: number; n: number }>();
    if (ledgers.length && burgs) {
      for (const ledger of ledgers) {
        const burg = burgs[ledger.burgId];
        if (!burg || burg.removed) continue;

        if (burg.state && statesAtWar.has(burg.state)) {
          // Front-line towns reach the full cap, rear towns the rear share (war-status-review.md §5.3).
          const cap = warIntensityCap(burg, enemyArmies.get(burg.state) ?? [], rearBurden);
          ledger.warIntensity = stepWarIntensity(ledger.warIntensity || 0, cap);
          ledger.warDurationTicks = (ledger.warDurationTicks || 0) + effectiveDays;
        } else if (ledger.warIntensity && ledger.warIntensity > 0) {
          ledger.warIntensity = Math.max(0, ledger.warIntensity - 0.1);
          if (ledger.warIntensity <= 0.001) {
            ledger.warIntensity = 0;
            ledger.warDurationTicks = 0;
          }
        }

        if (burg.state && ledger.warIntensity) {
          const entry = supplyByState.get(burg.state) ?? { sum: 0, n: 0 };
          entry.sum += ledger.warIntensity;
          entry.n += 1;
          supplyByState.set(burg.state, entry);
        }
      }
    }
    // Manpower Phase 5: 0..1 supply strain from average burg warIntensity (cap 2.5 → 1.0)
    if (states) {
      for (const state of states) {
        if (!state?.i || state.removed) continue;
        const entry = supplyByState.get(state.i);
        state.supplyStrain = entry && entry.n > 0 ? Math.min(1, entry.sum / entry.n / 2.5) : 0;
      }
    }
  });

  registerEconomyTickSystem("economy.dailyHiring", (context, writer) => {
    const { years: deltaYears, months: deltaMonths, days: deltaDays } = context.delta;
    const tickDays = deltaDays + deltaMonths * MEAN_DAYS_PER_MONTH + deltaYears * MEAN_DAYS_PER_YEAR;
    // Fast-Forward Phase 4 (docs/plan/advance-time-fast-forward.md §8): defer the hire-board body to
    // a ~monthly cadence during a Fast-Forward bulk advance. Outside Fast-Forward nothing changes —
    // `effectiveDays`/`effectiveDeltaYears` keep their exact previous expressions and the body runs
    // every tick. Everything below is scaled by `effectiveDays`, so one batched call is the same
    // shape an Advance Month step already produces.
    const ffActive = context.fastAdvanceRates !== null;
    let hiringDaysAccumulated = getCadencePhase("fastAdvanceHiringDays");
    if (ffActive) {
      hiringDaysAccumulated += tickDays;
      setCadencePhase("fastAdvanceHiringDays", hiringDaysAccumulated);
      if (hiringDaysAccumulated < FAST_ADVANCE_COARSE_GATE_DAYS) return;
    }
    const effectiveDays = ffActive ? hiringDaysAccumulated : tickDays;
    const effectiveDeltaYears = ffActive
      ? hiringDaysAccumulated / MEAN_DAYS_PER_YEAR
      : deltaYears + deltaMonths / 12 + deltaDays / MEAN_DAYS_PER_YEAR;
    if (ffActive) setCadencePhase("fastAdvanceHiringDays", 0);
    // Pregnancy observability (PR-P1): age/conceive after demography in the same advanceTime.
    // When PR-P2 registers a birth-floor provider, tickUrbanPregnancy is a no-op (provider owns mutation).
    tickUrbanPregnancy(effectiveDeltaYears);
    // Construction hire-board lag + slow anonymous fills (job postings Phase 2).
    tickConstructionHiring(effectiveDays);
    // Research workshop / mine-labor hire lag (technology-bias PR-3).
    tickResearchHiring(effectiveDays);
    tickInstructMissions(effectiveDays, { spreadNeighborhood: true });
    // Threat cull / pest job board expiry + monthly top-up (PR-2).
    tickCullJobBoard(effectiveDays);
    // Cull hire lag / accept / combat resolve + ecology (PR-3b).
    const cullTopics: readonly DataTopic[] = tickCullHiring(effectiveDays, context.rng).topics;
    // Escort (護衛) board + hire resolve — all culture sets.
    tickEscortJobBoard(effectiveDays);
    const escortTopics: readonly string[] = tickEscortHiring(effectiveDays, context.rng).topics;

    // Cull ecology topics (cells/annotations) — only when resolve actually mutated host data.
    if (cullTopics.length) {
      const hostTopics = cullTopics.filter(t => t === "simulation.cells" || t === "map.annotations");
      if (hostTopics.length) writer.markChanged(...hostTopics);
    }
    // Escort resolve already mutates extension.economy + simulation.states (marked above).
    void escortTopics;
  });

  registerEconomyTickSystem("economy.annualUrbanLabor", (context, writer) => {
    // Fast-Forward (docs/plan/advance-time-fast-forward.md §4.6): UrbanLaborIntake bases its
    // rural<->burg migration decisions on this year's craft/employment records, which
    // Production.produce() normally refreshes every month. Skipping produce() during Fast-Forward
    // leaves those records stale (frozen at whatever they were when Fast-Forward engaged), and
    // running the real migration logic against stale demand caused runaway population
    // reallocation between burgs in live testing — some burgs collapsing over 99%, others growing
    // several-fold, within a single Advance Year, nothing like the intended flat preset growth
    // applyFastForwardPopulation() already wrote. Skip it entirely instead; reconcileAnnual
    // BasicEmploymentWorkers()/ConstructionOperations.constrainEffectiveCapacity() below are
    // naturally skipped too since they're gated on `urbanMobility` being non-null.
    const urbanMobility = context.fastAdvanceRates
      ? null
      : UrbanLaborIntake.updateAnnualState(getWorldContext(), context.rng);
    const settledAdultsFromMobility = urbanMobility?.settledAdults ?? 0;
    // Reuses UrbanLaborIntake's once-per-simulation-year gate (non-null only on the year
    // transition) so administration/mining/smelting employment reconciles annually, not
    // every economy tick.
    if (urbanMobility) {
      reconcileAnnualBasicEmploymentWorkers();
      // Must run after reconciliation, not before: it clamps effectiveCapacity from this
      // year's buildingStock (docs/plan/urban-construction-industry.md §3.3, decision §7.1-2b).
      ConstructionOperations.constrainEffectiveCapacity();
    }
    // Inn facilities use the same local builders and Wood/Stone/Brick market stock as
    // construction, but settle through their own non-dwelling work orders.
    InnFacilities.settleAnnual();
    // Cold-climate knowledge advances from accumulated local heating exposure before
    // health is recalculated, so new insulation/hearth techniques affect future fuel use
    // while this year's coal smoke remains visible in the civic health score.
    settleAnnualColdClimateKnowledge();

    if (settledAdultsFromMobility > 0) writer.markChanged("simulation.burgs", "simulation.cells", "map.settlements");
  });

  registerEconomyTickSystem("economy.annualPlants", (_context, _writer) => {
    // Chemistry / medicine workshops and hospitals must publish headcount and
    // burg.medicalCare before Guild/Academy EWMA and UrbanWater sanitation writes.
    // docs/plan/chemistry-medicine-knowledge-accumulation.md §9
    dropExpiredHints();
    decayInstructionResidues();
    ApothecaryWorkshops.settleAnnual();
    ExperimentalWorkshops.settleAnnual();
    HospitalInstallations.settleAnnual();
    AcidPlants.settleAnnual();
    // Depends on AcidPlants's Sulfuric Acid output for its own recipe
    // (docs/plan/phosphate-fertilizer-vertical-slice.md §3.7); runs right after.
    PhosphateFertilizerPlants.settleAnnual();
    // Also depends on AcidPlants's Sulfuric Acid output (catalytic Deacon-process oxidation
    // with Salt); runs alongside PhosphateFertilizerPlants for the same reason.
    // docs/plan/chlorine-production-vertical-slice.md §3.6.
    ChlorinePlants.settleAnnual();
    // Bessemer-converter Steel supply — independent of the chemistry plants above; the
    // second supply route for the existing Steel Good (docs/plan/modern-steelmaking-and-
    // high-pressure-apparatus.md §3.2).
    SteelConverters.settleAnnual();
    // Consumes only Coke (hydrogen source + process-energy proxy), independent of the plants
    // above — grouped here as the era 6 plant block (docs/plan/synthetic-ammonia-vertical-
    // slice.md §3.6).
    SyntheticAmmoniaPlants.settleAnnual();
    // Coal/Copper Wire/Machine Parts only, independent of the other era-6 plants above.
    // PowerGridInvestment (annualAgTech block above) reads this year's output starting next
    // year (docs/plan/electric-power-and-telegraph.md §3.9).
    PowerStations.settleAnnual();
    // LNG/Copper Wire/Machine Parts only — the second fuel source joining the same
    // generationCapacity pool via PowerGridInvestment. docs/plan/natural-gas-lng-power-
    // generation.md §3.9.
    GasPowerStations.settleAnnual();
    // Copper Wire/Machine Parts only, no fuel — grouped here as part of the era-6 plant block.
    TelegraphLines.settleAnnual();
    // Stone/Timber founding/upkeep, plus Copper Wire/Machine Parts once electrified (no Coal —
    // water is the fuel). Runs after AgTechInvestment (annualAgTech block above, earlier in
    // this same tick) so its floodProtectionByCell floor is applied on top of, not overwritten
    // by, that block's own EWMA write. PowerGridInvestment reads this year's generationCapacity
    // starting next year, the same one-year lag PowerStations already has.
    // docs/plan/dam-flood-control-and-hydropower.md §3.
    Dams.settleAnnual();
    // Stone/Timber founding/upkeep, no electrification stage. Runs right after Dams so its
    // floodProtectionByCell floor is applied on top of both Dams' and AgTechInvestment's
    // writes earlier in this same tick. docs/plan/river-levee-and-flood-damage.md §3.
    Levees.settleAnnual();
    // Re-apply lord-funded cell infrastructure floors (flood, irrigation, drainage) using max()
    // composition after AgTechInvestment, Dams, and Levees settle (nobility-roster-ui-and-domain-governance.md §4).
    applyHoldingInfrastructureFloors();
    // Reads this year's Market.electricityStock, already written by PowerGridInvestment
    // earlier in this same annual tick (investment block runs before this production block).
    // Alumina/Coke/Firebrick consumption is independent of the other era-6 plants above.
    // docs/plan/electrolytic-industry-vertical-slice.md §3.7.
    ElectrolysisPlants.settleAnnual();
    // Chlor-alkali brine electrolysis — a THIRD supply route for Chlorine/Caustic Soda
    // (craft-worker recipes + ChlorinePlants' Deacon-process route already exist). Consumes
    // Salt/Firebrick/Market.electricityStock only — no Coal, no Sulfuric Acid, no AcidPlants
    // dependency — independent of every other era-6 plant above. Competes with ChlorinePlants
    // and the craft-worker Chlorine recipe for the same Salt Good (a modeling nuance, not a
    // blocker). docs/plan/chlor-alkali-electrolysis-vertical-slice.md §3.1.
    ChlorAlkaliPlants.settleAnnual();
    // Cinnabar/Coal/Firebrick only, independent of every other era-6 plant above — a small,
    // deliberately minor-scale chemistry plant (§9.5's "少量生産"), not a bulk industrial
    // process. docs/plan/cinnabar-mercury-vertical-slice.md §3.7.
    MercuryPlants.settleAnnual();
    // Apothecaries draw this year's Mercury (after the plants' output) or Cinnabar for the great
    // pox (docs/plan/technology-tree-and-erroneous-knowledge.md §6.3 Phase 4).
    MercurialTherapySupply.settleAnnual();
    // Crude Oil/Coal/Firebrick only, independent of every other plant above — the era-7
    // refining step. docs/plan/petroleum-and-internal-combustion-vertical-slice.md §3.7.
    OilRefineryPlants.settleAnnual();
    // Natural Gas/Coal/Machine Parts only, independent of every other plant above — the
    // era-7 liquefaction step. docs/plan/natural-gas-lng-power-generation.md §3.8.
    LNGPlants.settleAnnual();
    // LNG/Machine Parts only, independent of every other plant above. storageCapacity is a
    // State-wide pool (no powerGrid-style two-stage abstraction) that settleCellFreshFood()
    // (generators/markets/cellFreshFood.ts) reads directly. docs/plan/mechanical-refrigeration-and-cold-
    // chain.md §3.5.
    ColdStorageDepots.settleAnnual();
    settleChemMedPracticeDecay();
  });

  registerEconomyTickSystem("economy.annualInfrastructure", (_context, writer) => {
    // Urban water / sanitation: recompute demand vs capacity and write burg.sanitation.
    // Self-gates once per simulation year (docs/plan/urban-water-and-sanitation-system.md Phase 1).
    const urbanWaterChanged = UrbanWater.settleAnnual();
    const sanitationFloorsChanged = applyHoldingSanitationFloors();
    // Regional water schemes: advance each scheme's proposed→...→operating lifecycle and
    // propose new ones for eligible, not-yet-covered burgs. Runs right after UrbanWater above so
    // it can read this year's freshly-settled hasUpstreamIntake per burg; an operating scheme's
    // benefit is folded back into hasUpstreamIntake/etc. starting NEXT year's UrbanWater
    // settleAnnual() call — same one-year lag as PowerGridInvestment reading last year's Dam/
    // PowerStation output. docs/plan/modern-urban-water-treatment-and-governance.md §9, §14.
    RegionalWaterAuthority.settleAnnual();
    // Returns true only when new "railways" route track was laid this call
    // (docs/plan/steam-industrial-implementation.md §7) — drives map.networks below.
    const railwayNetworkChanged = SteamIndustry.settleAnnual();
    // Spends state.departmentBalances.publicWorks on road promotions, harbour works and public
    // granaries; true only when a trail was promoted to "roads" this call
    // (docs/plan/economy-coupling-audit.md L8 stage 2). Self-gates once per simulation year.
    const publicWorks = PublicWorks.settleAnnual();

    if (urbanWaterChanged || sanitationFloorsChanged) writer.markChanged("simulation.burgs", "map.settlements");
    // New railway track was laid into pack.routes/pack.cells.routes this tick
    // (steamIndustry.ts's settleRailways), or a trail changed group to "roads"
    // (publicWorks.ts) — redraw routes and invalidate the WebGL cache.
    if (railwayNetworkChanged || publicWorks.networkChanged) writer.markChanged("map.networks");
    // Public works also move Burg.publicWorks levels, which feed food reserves and port throughput,
    // and draw this year's spend out of state.departmentBalances.publicWorks.
    if (publicWorks.worksChanged) writer.markChanged("simulation.burgs");
    if (publicWorks.settled) writer.markChanged("simulation.states");
  });

  registerEconomyTickSystem("economy.annualKnowledge", (context, _writer) => {
    // Must run after reconcileAnnualBasicEmploymentWorkers(), not before: it reads this year's
    // freshly-reconciled SmelterOperation.workers headcount as the Metallurgy guild's
    // practitioner coverage (docs/plan/knowledge-guild-system.md §9 Phase 1). Self-gates to
    // once per simulation year regardless of how often this tick runs.
    GuildKnowledge.settleAnnual();
    GuildChapters.settleAnnual(context.rng);
    // Must run after GuildKnowledge above: reads this year's freshly-settled metallurgy
    // GuildKnowledgeStock for apprentice growth-rate/eligibility checks (docs/plan/
    // knowledge-guild-system.md §9 Phase 6). Self-gates to once per simulation year.
    // One-time working-capital + starter-material seed for every guild that got its first-ever
    // master this pass — otherwise a brand-new guild has no funding source but its own finished
    // goods clearing the market at a margin, which can stay permanently at 0 (unlike a Province
    // Lord, who always draws from their seated Burg regardless of any other pool).
    for (const { burgId, domain } of GuildSuccession.settleAnnual(probability => context.rng.P(probability))) {
      GuildTreasury.seedNewGuildWorkingCapital(burgId, domain);
    }
    // Same ordering requirement as GuildKnowledge above: reads this year's freshly-reconciled
    // AdministrationEmploymentRecord headcount as the law/administration academy's practitioner
    // coverage (docs/plan/knowledge-guild-system.md §9 Phase 3). Self-gates to once per
    // simulation year.
    AcademyKnowledge.settleAnnual();
    // Spends state.treasury before StateSecretKnowledge below sees it, deliberately
    // (docs/plan/great-library.md 年次フロー: "威信を火薬より先に請求"). No ordering dependency on
    // reconcileAnnualBasicEmploymentWorkers() — reads state.treasury/diplomacy/ruler directly.
    GreatLibrary.settleAnnual(context.rng);
    // No ordering dependency on reconcileAnnualBasicEmploymentWorkers() (unlike Guild/Academy
    // above) — it reads MilitaryResourceLedger and state.treasury, not a headcount reconciliation
    // output. Self-gates to once per simulation year (docs/plan/knowledge-guild-system.md §9 Phase 4).
    StateSecretKnowledge.settleAnnual();
    // Reads state.military directly (not a reconciled employment record), so no ordering
    // dependency either — self-gates to once per simulation year (docs/plan/
    // knowledge-guild-system.md §9 Phase 5).
    MartialDisciplineKnowledge.settleAnnual();
    // Builds on the freshly-settled State training stock, but only creates records for
    // named commanders; ordinary regiment members remain aggregate headcount.
    MartialIndividualMastery.settleAnnual();
    FortificationMastery.settleAnnual();
    // No ordering dependency on the guild/academy settles above — sweeps burg.treasury surplus
    // into market/state treasury regardless of guild presence. Self-gates to once per simulation
    // year (docs/plan/burg-treasury-equilibrium.md §3.3).
    GuildTreasury.settleAnnual();
  });

  registerEconomyTickSystem("economy.annualBurgGroups", (_context, writer) => {
    const burgGroupsChanged = DevelopmentPotential.updateAnnualBurgGroups();

    if (burgGroupsChanged) writer.markChanged("simulation.burgs", "map.settlements");
  });

  registerEconomyTickSystem("economy.forestProspect", (context, writer) => {
    const { years: deltaYears, months: deltaMonths, days: deltaDays } = context.delta;
    const effectiveDays = deltaDays + deltaMonths * 30 + deltaYears * 365;
    const effectiveDeltaYears = deltaYears + deltaMonths / 12 + deltaDays / 365.2425;
    tickForestRegrowth(effectiveDeltaYears, getForestRegrowthMultiplier);

    const daysSinceLastProspecting = getCadencePhase("prospectingDays") + effectiveDays;
    setCadencePhase("prospectingDays", daysSinceLastProspecting % PROSPECTING_INTERVAL_DAYS);
    if (daysSinceLastProspecting >= PROSPECTING_INTERVAL_DAYS) {
      const discoveries = runStateProspecting(api, () => context.rng.rand());
      const reanchoredOperations = MineOperations.reanchorOperations();
      const operationCount = getMineOperations().length;
      const openedOperations = MineOperations.openDiscoveredAccessibleOperations();
      const miningTowns = foundMiningTownsSince(operationCount);
      if (miningTowns.length) {
        writer.markChanged("simulation.burgs", "map.settlements");
        if (miningTowns.some(town => town.routeAdded)) writer.markChanged("map.networks");
      }
      if (discoveries || openedOperations || reanchoredOperations) SmelterOperations.generate();
    }
  });

  // Only counts the calendar months crossed: the months' food and production are steps of the monthly
  // settlement (MONTHLY_SETTLEMENT_STEPS, monthlySettlement.ts).
  registerEconomyTickSystem("economy.foodCalendar", (context, _writer) => {
    // Worlds saved without a feed period start counting from the first day that runs, before the settlement.
    scheduleLivestockFeedPeriods(0);
    // Settle on calendar month starts. A fixed 30-day cycle drifted ~5 days earlier every year
    // against 28-31 day months and fitted 13 settlements into some years.
    const monthsDue = Math.max(0, context.calendarMonthsCrossed ?? 0);
    if (monthsDue === 0) return;
    const currentMonth = api.simulationContext.currentMonth;
    const months: number[] = [];
    for (let ago = monthsDue; ago > 0; ago--) months.push(((((currentMonth - ago - 1) % 12) + 12) % 12) + 1);
    // Runs after all the day's systems, so logging events from Shipbuilding (same tick, economy
    // phase after this system by lexical id) are included. Fast-Forward (docs/plan/advance-time-fast-forward.md
    // §4.3(b)) is passed on from here, the one place in this chain that still has `context`.
    owe(months, context.fastAdvanceRates !== null);
  });

  // Reverse order: the registry refuses to remove a system while another still declares it in
  // `after`, and the tick systems form a linear chain (see registerEconomyTickSystem).
  return () => {
    for (const unregister of unregisterTickSystems.reverse()) unregister();
  };
}
