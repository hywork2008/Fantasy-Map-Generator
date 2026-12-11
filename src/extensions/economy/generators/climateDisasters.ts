/**
 * Year-to-year harvest weather and the harvest-failure disaster cycle (docs/plan/disaster-mode.md
 * Priority 0/1): a hysteretic stage machine, famine relief by form of rule (famineRelief.ts) and a
 * chronicle log.
 *
 * Each climate zone draws one weather value a year (harvestWeather.ts); every land cell turns it into
 * this year's harvest factor, whose long-run mean is 1, so normal yields keep the historical
 * average that already contains bad years. A State's stage follows its weighted harvest shortfall
 * and is used for the chronicle, the treasury overview and relief only. Relief is granted after every
 * State's stage is known (docs/plan/famine-relief-and-discontent.md §4.3).
 * Design: docs/plan/harvest-weather-variability.md (replaces climate-disaster-drought.md §3.1/§3.5).
 */

import { getSliceArray, setSliceArray } from "@/extensions/economy/context/economyApi";
import {
  ANNUAL_GATE,
  getAnnualGateYear,
  getHarvestWeatherFactor as getCellHarvestFactors,
  getFoodPotential,
  getHarvestWeatherByZone,
  getIrrigationDevelopment,
  getSimulationYear,
  getWorldContext,
  setHarvestWeatherByZone,
  setHarvestWeatherFactor,
  settleAnnualOnce
} from "@/extensions/economy/economyContext";
import { createCellClimateNormalsReader, type WorldContext } from "@/extensions/hostCore";
import type { State } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getColdEpisodeDepth, getColdExposure, normalizeClimateVariability } from "@/utils/climateVariability";
import { getClimateZones } from "@/utils/climateZones";
import { getAnnualPrecipitationProxy } from "@/utils/precipitationUnits";
import { clamp01 } from "./chemMedCommon";
import { type FamineReliefOutcome, getReliefGrantedThisYear, settleFamineRelief } from "./famineRelief";
import {
  advanceZoneWeather,
  drawZoneWeatherShocks,
  getCellHarvestVariability,
  getHarvestWeatherFactor
} from "./harvestWeather";
import { settleStateReliefGrievance } from "./reliefGrievance";

export type DisasterStage = "calm" | "watch" | "active" | "severe" | "recovering";
export type DisasterKind = "drought" | "coldHarvest" | "wetHarvest";

export interface DisasterLogEntry {
  id: number;
  kind: DisasterKind;
  stage: DisasterStage;
  year: number;
  severity: number;
  reliefSpent?: number;
  summary: string;
}

const LAND_HEIGHT = 20;
const DISASTER_LOG_MAX = 24;

/** Harvest shortfall (1 − weighted harvest factor) at which a State enters each stage (§4.5). */
export const HARVEST_WATCH_AT = 0.1;
export const HARVEST_ACTIVE_AT = 0.2;
export const HARVEST_SEVERE_AT = 0.35;
/** Below this, a watching or recovering State returns to calm. */
export const HARVEST_CALM_BELOW = 0.05;
/** Consecutive active/severe years before an active-shortfall year is escalated straight to severe. */
export const HARVEST_ESCALATION_YEARS = 2;
/** Precipitation proxy (100 mm) below which a State's land counts as dry in the chronicle. */
const DRY_STATE_PRECIPITATION = 6;
/** Mean growing-season cooling (°C) from which a State's bad year is reported as a cold harvest. */
const COLD_HARVEST_REPORT_COOLING_C = 0.01;

/**
 * Hysteretic stage machine — escalates immediately on threshold crossing, but de-escalates through
 * "recovering" for at least one full year before returning to "calm" rather than flipping straight
 * back to normal. docs/plan/climate-disaster-drought.md §3.2.
 */
export function advanceDisasterStage(
  currentStage: DisasterStage,
  shortfall: number,
  consecutiveActiveYears: number
): DisasterStage {
  if (
    shortfall >= HARVEST_SEVERE_AT ||
    (shortfall >= HARVEST_ACTIVE_AT && consecutiveActiveYears >= HARVEST_ESCALATION_YEARS)
  ) {
    return "severe";
  }
  if (shortfall >= HARVEST_ACTIVE_AT) return "active";
  if (shortfall >= HARVEST_WATCH_AT) return "watch";
  if (currentStage === "active" || currentStage === "severe") return "recovering";
  if (currentStage === "recovering") return shortfall < HARVEST_CALM_BELOW ? "calm" : "recovering";
  if (currentStage === "watch") return shortfall < HARVEST_CALM_BELOW ? "calm" : "watch";
  return "calm";
}

/** Economy slice field of the forced harvest disasters (docs/plan/famine-relief-and-discontent.md §7, P0). */
export const DEBUG_DISASTER_PINS_FIELD = "debugDisasterPins";

/**
 * A State's harvest disaster forced by `debug.climate.setDisaster`: every land cell of the State gets
 * the harvest factor `1 − shortfall` and the State takes `stage`, whatever the weather drew. `once`
 * pins are dropped by the annual settlement that used them.
 */
export interface DebugDisasterPin {
  stateId: number;
  stage: DisasterStage;
  shortfall: number;
  kind: DisasterKind;
  once?: boolean;
}

export const DISASTER_STAGES: readonly DisasterStage[] = ["calm", "watch", "active", "severe", "recovering"];
export const DISASTER_KINDS: readonly DisasterKind[] = ["drought", "coldHarvest", "wetHarvest"];

export function getDebugDisasterPins(): DebugDisasterPin[] {
  return getSliceArray<DebugDisasterPin>(DEBUG_DISASTER_PINS_FIELD);
}

export function setDebugDisasterPins(pins: readonly DebugDisasterPin[]): void {
  setSliceArray(DEBUG_DISASTER_PINS_FIELD, pins);
}

function nextDisasterLogId(state: State): number {
  const log = state.disasterLog;
  if (!log?.length) return 1;
  return (log[log.length - 1]?.id ?? 0) + 1;
}

function appendDisasterLog(state: State, entry: Omit<DisasterLogEntry, "id">): void {
  const log = state.disasterLog ? [...state.disasterLog] : [];
  log.push({ id: nextDisasterLogId(state), ...entry });
  while (log.length > DISASTER_LOG_MAX) log.shift();
  state.disasterLog = log;
}

function reliefText(reliefSpent: number, none: string): string {
  return reliefSpent > 0 ? ` Emergency relief funded ${rn(reliefSpent, 1)} SP.` : none;
}

function summarizeColdHarvestChange(stage: DisasterStage, pct: number, reliefSpent: number): string {
  switch (stage) {
    case "watch":
      return `Cold seasons: late frosts and short summers cut the harvest (${pct}% short).`;
    case "active":
      return `Harvest failure from cold and wet weather (${pct}% short).${reliefText(reliefSpent, " Treasury funded no relief.")}`;
    case "severe":
      return `Famine weather: crops fail across the realm (${pct}% short).${reliefText(reliefSpent, " Treasury could not fund relief.")}`;
    case "recovering":
      return `Summers warming again: harvests recovering (${pct}% short).`;
    case "calm":
      return "Cold seasons over: harvests have returned to normal.";
  }
}

function summarizeDroughtChange(stage: DisasterStage, pct: number, reliefSpent: number): string {
  switch (stage) {
    case "watch":
      return `Dry year: the harvest is ${pct}% short. Wells and granaries should be inspected.`;
    case "active":
      return `Drought declared: crops wither (${pct}% short).${reliefText(reliefSpent, " Treasury funded no relief.")}`;
    case "severe":
      return `Severe drought: widespread crop failure (${pct}% short).${reliefText(reliefSpent, " Treasury could not fund relief.")}`;
    case "recovering":
      return `Drought easing: harvests recovering (${pct}% short).`;
    case "calm":
      return "Drought over: harvests have returned to normal.";
  }
}

function summarizeWetHarvestChange(stage: DisasterStage, pct: number, reliefSpent: number): string {
  switch (stage) {
    case "watch":
      return `Poor harvest weather: the harvest is ${pct}% short.`;
    case "active":
      return `Bad harvest from rain and storms (${pct}% short).${reliefText(reliefSpent, " Treasury funded no relief.")}`;
    case "severe":
      return `Harvest failure: rotting fields across the realm (${pct}% short).${reliefText(reliefSpent, " Treasury could not fund relief.")}`;
    case "recovering":
      return `Weather settling: harvests recovering (${pct}% short).`;
    case "calm":
      return "Harvests have returned to normal.";
  }
}

export function summarizeHarvestStageChange(
  kind: DisasterKind,
  stage: DisasterStage,
  shortfall: number,
  reliefSpent: number
): string {
  const pct = Math.round(Math.max(0, shortfall) * 100);
  if (kind === "coldHarvest") return summarizeColdHarvestChange(stage, pct, reliefSpent);
  if (kind === "drought") return summarizeDroughtChange(stage, pct, reliefSpent);
  return summarizeWetHarvestChange(stage, pct, reliefSpent);
}

interface StateHarvestAccumulator {
  weight: number;
  weightedFactor: number;
  sumPrec: number;
  sumCooling: number;
  count: number;
}

class ClimateDisastersModule {
  clear(): void {
    setHarvestWeatherFactor(new Float32Array());
    setHarvestWeatherByZone(new Float32Array());
  }

  /**
   * Once-per-simulation-year: draws each climate zone's weather, writes every land cell's harvest
   * factor, advances each State's stage from its shortfall, spends emergency relief and appends
   * chronicle entries. Runs before DevelopmentPotential.updateAnnualAgriculture() in the same tick
   * so this year's weather feeds this year's harvest. `drawShocks` is replaceable for tests.
   */
  settleAnnual(drawShocks: typeof drawZoneWeatherShocks = drawZoneWeatherShocks): boolean {
    const year = getSimulationYear();
    if (!settleAnnualOnce(ANNUAL_GATE.climateDisasters)) return false;

    const world = getWorldContext();
    const { cells, states } = world.pack;
    const cellCount = cells?.i?.length ?? 0;
    const gridCells = world.grid?.cells;
    if (!cellCount || !gridCells) return true;

    const coordinates = world.mapCoordinates as { latN?: number; latT?: number } | undefined;
    const zones = getClimateZones({
      cells,
      gridCells,
      latN: coordinates?.latN ?? 90,
      latT: coordinates?.latT ?? 180,
      graphHeight: world.graphHeight,
      distanceScale: world.distanceScale
    });
    const weather = advanceZoneWeather(getHarvestWeatherByZone(), drawShocks(world.seed ?? "", year, zones.neighbours));
    setHarvestWeatherByZone(weather);

    const variability = normalizeClimateVariability(world.options?.climateVariability);
    const coldDepth = getColdEpisodeDepth(variability, world.seed ?? "", year);
    const readNormals =
      variability.start !== "off" && gridCells.i?.length && world.grid.points?.length && world.graphHeight > 0
        ? createCellClimateNormalsReader(world as WorldContext, year)
        : undefined;
    const { harvestVariability } = getMarketSettings();
    const irrigation = getIrrigationDevelopment();
    const potential = getFoodPotential();
    const factor = new Float32Array(cellCount).fill(1);
    const accByState = new Map<number, StateHarvestAccumulator>();
    const pins = getDebugDisasterPins();
    const pinByState = new Map(pins.map(pin => [pin.stateId, pin]));

    for (const cellId of cells.i) {
      if ((cells.h?.[cellId] ?? 0) < LAND_HEIGHT) continue;
      const zone = zones.zoneByCell[cellId];
      const gridCellId = cells.g?.[cellId] ?? cellId;
      const precipitation = getAnnualPrecipitationProxy(gridCells, gridCellId) ?? 6;
      const sigma = getCellHarvestVariability(precipitation, irrigation[cellId] ?? 0, harvestVariability, coldDepth);
      const stateId = cells.state?.[cellId] ?? 0;
      const pin = pinByState.get(stateId);
      const h = pin ? 1 - pin.shortfall : zone >= 0 ? getHarvestWeatherFactor(sigma, weather[zone] ?? 0) : 1;
      factor[cellId] = h;

      if (!stateId) continue;
      const acc = accByState.get(stateId) ?? { weight: 0, weightedFactor: 0, sumPrec: 0, sumCooling: 0, count: 0 };
      const weight = potential.length === cellCount ? Math.max(0, potential[cellId] ?? 0) : 1;
      acc.weight += weight;
      acc.weightedFactor += weight * h;
      acc.sumPrec += precipitation;
      if (readNormals) {
        const normals = readNormals(gridCellId);
        if (normals)
          acc.sumCooling += getColdExposure(normals.monthlyMeanTemperatureC, normals.climateAnomalyC).cooling;
      }
      acc.count++;
      accByState.set(stateId, acc);
    }

    const settled: { state: State; kind: DisasterKind; shortfall: number; previousStage: DisasterStage }[] = [];
    for (const state of states ?? []) {
      if (!state?.i || state.removed) continue;
      // The aridity walk of the old drought rule is gone (docs/plan/harvest-weather-variability.md §4.3).
      Reflect.deleteProperty(state, "climateAnomaly");
      Reflect.deleteProperty(state, "coldHarvestYears");
      const acc = accByState.get(state.i);
      const shortfall = acc && acc.weight > 0 ? clamp01(1 - acc.weightedFactor / acc.weight) : 0;
      const pin = pinByState.get(state.i);
      const cold = acc ? acc.sumCooling / Math.max(1, acc.count) >= COLD_HARVEST_REPORT_COOLING_C : false;
      const dry = acc ? acc.sumPrec / Math.max(1, acc.count) < DRY_STATE_PRECIPITATION : false;
      const kind: DisasterKind = pin ? pin.kind : cold ? "coldHarvest" : dry ? "drought" : "wetHarvest";
      const previousStage: DisasterStage = state.droughtStage ?? "calm";
      settleStateStage(state, {
        shortfall,
        kind,
        stage: pin?.stage,
        previousStage,
        consecutiveActiveYears: state.droughtYears ?? 0
      });
      settled.push({ state, kind, shortfall, previousStage });
    }

    // Relief after every State's stage is known, so a seller's famine embargo reads this year's stage.
    const reliefs = settled.map(entry => ({
      entry,
      relief: settleStateRelief(entry.state, entry.kind, entry.shortfall, entry.previousStage, year, 0)
    }));
    // Towns weigh their relief against foreign States' this year, so every State's relief comes first (§4.5).
    for (const { entry, relief } of reliefs)
      settleStateReliefGrievance(entry.state, entry.state.droughtStage ?? "calm", entry.shortfall, relief);
    setHarvestWeatherFactor(factor);
    if (pins.some(pin => pin.once)) setDebugDisasterPins(pins.filter(pin => !pin.once));
    return true;
  }

  /**
   * `debug.climate.setDisaster`. Before this year's settlement has run, the pin waits for it (a
   * `once` pin unless `keep`); after it, the State's cells and stage are rewritten now for the rest
   * of the year, relief topping up only what the year's settlement did not already spend. Returns
   * whether it was applied now.
   */
  forceStateDisaster(pin: DebugDisasterPin, keep: boolean): boolean {
    const others = getDebugDisasterPins().filter(other => other.stateId !== pin.stateId);
    const year = getSimulationYear();
    const settled = getAnnualGateYear(ANNUAL_GATE.climateDisasters) === year;
    if (!settled) {
      setDebugDisasterPins([...others, keep ? { ...pin } : { ...pin, once: true }]);
      return false;
    }
    setDebugDisasterPins(keep ? [...others, { ...pin }] : others);

    const { cells, states } = getWorldContext().pack;
    const state = states?.[pin.stateId];
    const cellCount = cells?.i?.length ?? 0;
    if (!state || state.removed || !cellCount) return false;
    const current = getCellHarvestFactors();
    const factor = current.length === cellCount ? Float32Array.from(current) : new Float32Array(cellCount).fill(1);
    for (const cellId of cells.i) {
      if ((cells.h?.[cellId] ?? 0) >= LAND_HEIGHT && cells.state?.[cellId] === state.i)
        factor[cellId] = 1 - pin.shortfall;
    }
    // This year's settlement already counted this year when the State was active or severe.
    const previousStage: DisasterStage = state.droughtStage ?? "calm";
    const years = state.droughtYears ?? 0;
    const counted = previousStage === "active" || previousStage === "severe";
    settleStateStage(state, {
      shortfall: pin.shortfall,
      kind: pin.kind,
      stage: pin.stage,
      previousStage,
      consecutiveActiveYears: counted ? Math.max(0, years - 1) : years
    });
    setHarvestWeatherFactor(factor);
    const relief = settleStateRelief(
      state,
      pin.kind,
      pin.shortfall,
      previousStage,
      year,
      getReliefGrantedThisYear(state)
    );
    settleStateReliefGrievance(state, state.droughtStage ?? "calm", pin.shortfall, relief);
    return true;
  }
}

interface StateStageInput {
  shortfall: number;
  kind: DisasterKind;
  /** A forced stage (debug); otherwise the stage machine decides. */
  stage?: DisasterStage;
  previousStage: DisasterStage;
  consecutiveActiveYears: number;
}

/** Writes one State's disaster stage and severity for the year. */
function settleStateStage(state: State, input: StateStageInput): void {
  const { shortfall, kind, previousStage, consecutiveActiveYears } = input;
  const stage = input.stage ?? advanceDisasterStage(previousStage, shortfall, consecutiveActiveYears);
  const cold = kind === "coldHarvest";
  state.droughtYears = stage === "active" || stage === "severe" ? consecutiveActiveYears + 1 : 0;
  state.droughtStage = stage;
  state.droughtSeverity = rn(shortfall, 3);
  state.coldHarvestStage = cold ? stage : "calm";
  state.coldHarvestSeverity = cold ? rn(shortfall, 3) : 0;
}

/**
 * The year's famine relief for one State (famineRelief.ts) and its chronicle line on a stage change.
 * `alreadyGranted` is relief granted earlier this year (a debug force after the settlement).
 */
function settleStateRelief(
  state: State,
  kind: DisasterKind,
  shortfall: number,
  previousStage: DisasterStage,
  year: number,
  alreadyGranted: number
): FamineReliefOutcome {
  const stage: DisasterStage = state.droughtStage ?? "calm";
  const relief = settleFamineRelief(state, stage, shortfall, alreadyGranted);
  state.climateFoodStress = relief.foodStress;
  const reliefSpent = rn(relief.alms + relief.grain, 2);
  if (stage !== previousStage) {
    appendDisasterLog(state, {
      kind,
      stage,
      year,
      severity: rn(shortfall, 3),
      reliefSpent: reliefSpent > 0 ? reliefSpent : undefined,
      summary: summarizeHarvestStageChange(kind, stage, shortfall, reliefSpent)
    });
  }
  return relief;
}

export const ClimateDisasters = new ClimateDisastersModule();
