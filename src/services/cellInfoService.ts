import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { getCoastalHabitatDefinition, getNearshoreHabitatDefinition } from "@/data/coastalHabitatCatalog";
import { ARCTIC_CIRCLE_LATITUDE_DEG } from "@/data/earthConfig";
import { isFantasyCulturesSet } from "@/data/raceCivicStance";
import { getCellClimateNormals } from "@/generators/cellClimateNormals";
import { getCellDiurnalParameters, getCellWind, getDailyWindStats } from "@/generators/cellWindClimate";
import { evaluateCellFireSpiritStatus } from "@/generators/fireSpirits";
import { getForestClearingRate } from "@/generators/forestStock";
import { getFuneralRemainsAtCell } from "@/generators/funeralRites";
import { evaluateStateGremlinStatus } from "@/generators/gremlins";
import { deathWindowDays, getCombatDeathsAtCell } from "@/generators/populationLossTracker";
import { getRiverCellHydrology } from "@/generators/riverHydrology";
import { getCellSubsistenceCapacity, getLivelihoodKind } from "@/generators/subsistenceCapacity";
import { buildStateSignals } from "@/generators/technologyProgress";
import i18n from "@/i18n";
import { getBiomeNameLabel } from "@/i18n/generatedNames";
import { getHabitatLabel } from "@/i18n/habitatNames";
import { mapSetting } from "@/simulation/mapOptions";
import { useCellInfoState } from "@/store/cellInfoState";
import { usePopulationOverviewState } from "@/store/populationOverviewState";
import { usePrecipitationDisplayState } from "@/store/precipitationDisplayState";
import type { PackedGraphFeature } from "@/types/models";
import { getArea, getAreaUnit } from "@/ui/helpers/domUtils";
import { getLatitude, getLongitude } from "@/utils/commonUtils";
import { getCultureFuneralRite } from "@/utils/cultureFuneralRite";
import { findGridCell } from "@/utils/graphUtils";
import { rn } from "@/utils/numberUtils";
import { getAnnualPrecipitationProxy } from "@/utils/precipitationUnits";
import { convertTemperature, formatAnnualPrecipitation, si } from "@/utils/unitUtils";
import { bearingToCompass8, getBeaufortForce, windVectorToFromDeg } from "@/utils/windClimate";
import { getHeight } from "./heightFormat";
import { tooltipExtensions } from "./tooltipExtensions";

/**
 * Air temperatures for Cell Info. The Temperature layer draws `seasonalTemp ?? temp`;
 * crop/biome tools still want the generation-time annual average in `temp`.
 */
export function resolveCellAirTemperatures(
  temp: ArrayLike<number> | undefined,
  seasonalTemp: ArrayLike<number> | undefined,
  gridCellId: number
): { current: number | null; annual: number | null } {
  const annual = temp?.[gridCellId];
  const annualValue = typeof annual === "number" && Number.isFinite(annual) ? annual : null;
  const seasonal = seasonalTemp?.[gridCellId];
  const currentValue = typeof seasonal === "number" && Number.isFinite(seasonal) ? seasonal : annualValue;
  return { current: currentValue, annual: annualValue };
}

/** A value of Cell Info in the display language (`dialogs.cellInfo.values.*`). */
function valueText(key: string, values?: Record<string, string | number>): string {
  return i18n.t(`dialogs.cellInfo.values.${key}`, values ?? {});
}

/** Feature group (`PackedGraphFeature.group`): the generator's groups are translated, a group the user named is kept. */
function featureGroupLabel(group: string): string {
  const key = `dialogs.cellInfo.values.featureGroups.${group}`;
  return i18n.exists(key) ? i18n.t(key) : group;
}

export function updateCellInfo(point: [number, number], i: number, g: number): void {
  const cells = worldContext.pack.cells;
  const na = valueText("na");
  const no = valueText("no");
  const pointX = String(rn(point[0]));
  const pointY = String(rn(point[1]));

  const f = cells.f[i];
  const isOceanCell = f > 0 && worldContext.pack.features[f]?.type === "ocean";
  const riverId = cells.h[i] >= 20 ? cells.r[i] : 0;
  const river = riverId ? worldContext.pack.rivers.find(candidate => candidate.i === riverId) : undefined;
  const riverHydrology = getRiverCellHydrology(river, i);
  const air = resolveCellAirTemperatures(worldContext.grid.cells.temp, worldContext.grid.cells.seasonalTemp, g);

  useCellInfoState.getState().updateInfo({
    cell: String(i),
    cellId: i,
    temperature: air.annual,
    precipitation: getAnnualPrecipitationProxy(worldContext.grid.cells, g) ?? null,
    x: pointX,
    y: pointY,
    lat: toDMS(getLatitude(+pointY, worldContext.mapCoordinates, worldContext.graphHeight, 4), "lat"),
    lon: toDMS(getLongitude(+pointX, worldContext.mapCoordinates, worldContext.graphWidth, 4), "lon"),
    geozone: getGeozone(getLatitude(+pointY, worldContext.mapCoordinates, worldContext.graphHeight, 4)),
    area: cells.area[i] ? `${si(getArea(cells.area[i]))} ${getAreaUnit()}` : na,
    elevation: getElevation(worldContext.pack.features[f], worldContext.pack.cells.h[i]),
    depth: getDepth(worldContext.pack.features[f], point),
    temp: air.current === null ? na : convertTemperature(air.current),
    annualTemp: air.annual === null ? na : convertTemperature(air.annual),
    climateNormals: getCellClimateNormals(worldContext, g, simulationContext.currentYear),
    prec: cells.h[i] >= 20 ? getDisplayedPrecipitation(i) : na,
    river: riverId ? getRiverInfo(riverId) : no,
    riverSurfaceVelocity: riverHydrology ? `${riverHydrology.surfaceVelocity} m/s` : na,
    riverWaterDepth: riverHydrology ? `${riverHydrology.waterDepth} m` : na,
    riverWaterTemperature: riverHydrology ? convertTemperature(riverHydrology.waterTemperature) : na,
    state:
      cells.h[i] >= 20
        ? cells.state?.[i]
          ? `${worldContext.pack.states[cells.state[i]].fullName} (${cells.state[i]})`
          : `${valueText("neutralLands")} (0)`
        : no,
    province: cells.province?.[i]
      ? `${worldContext.pack.provinces[cells.province[i]].fullName} (${cells.province[i]})`
      : no,
    culture: cells.culture?.[i] ? `${worldContext.pack.cultures[cells.culture[i]].name} (${cells.culture[i]})` : no,
    funeralRite: (() => {
      const cultureId = cells.culture?.[i];
      if (!cultureId) return "n/a";
      const rite = getCultureFuneralRite(worldContext.pack.cultures[cultureId]);
      return rite ?? "n/a";
    })(),
    funeralRemains: cells.h[i] < 20 ? na : si(Math.round(getFuneralRemainsAtCell(i))),
    religion: cells.religion?.[i]
      ? `${worldContext.pack.religions[cells.religion[i]].name} (${cells.religion[i]})`
      : no,
    population: getFriendlyPopulation(i),
    livelihood: cells.livelihood
      ? valueText(`livelihood.${getLivelihoodKind(cells.livelihood[i])}`)
      : valueText("legacyMap"),
    subsistenceCapacity: getFriendlySubsistenceCapacity(i),
    burg: cells.burg?.[i] ? `${worldContext.pack.burgs[cells.burg[i]].name} (${cells.burg[i]})` : no,
    danger: cells.danger ? String(cells.danger[i]) : na,
    feature: f ? `${featureGroupLabel(worldContext.pack.features[f].group)} (${f})` : na,
    biome: getBiomeNameLabel(worldContext.biomesData.name[cells.biomeCode[i]]),
    forestClearance:
      cells.h[i] < 20
        ? na
        : !cells.forestCover
          ? valueText("unavailable")
          : cells.forestCover[i] <= 0
            ? valueText("notForested")
            : `${Math.round(getForestClearingRate(cells, i) * 100)}%`,
    coastalHabitat: getHabitatLabel(getCoastalHabitatDefinition(cells.coastalHabitat?.[i] ?? 0)),
    nearshoreHabitat: getHabitatLabel(getNearshoreHabitatDefinition(cells.nearshoreHabitat?.[i] ?? 0)),
    currentDirection: isOceanCell ? `${worldContext.grid.cells.currentAngle?.[g] ?? 0}°` : na,
    currentSpeed: isOceanCell ? getCurrentSpeedLabel(worldContext.grid.cells.currentSpeed?.[g] ?? 0) : na,
    wind: getFriendlyWind(g),
    waterTemp: isOceanCell ? convertTemperature(worldContext.grid.cells.waterTemp?.[g] ?? 0) : na,
    enclosure: cells.h[i] < 20 && cells.enclosure ? `${cells.enclosure[i]}%` : na,
    // Empty when the cultures set has no fire spirits or gremlins: the dialog hides the row.
    fireSpirits: (() => {
      if (!isFantasyCulturesSet(worldContext.options?.culturesSet)) return "";
      const status = evaluateCellFireSpiritStatus(worldContext.pack, i, worldContext.options ?? {});
      if (!status.present) return valueText("none");
      if (status.controlledByElves) return valueText("fireSpiritsControlled");
      return valueText("fireSpiritsActive", { reason: valueText(`fireSpiritReasons.${status.reason}`) });
    })(),
    gremlins: (() => {
      if (!isFantasyCulturesSet(worldContext.options?.culturesSet)) return "";
      const stateId = cells.state?.[i];
      if (!stateId) return valueText("none");
      const signals = buildStateSignals().get(stateId) ?? {};
      const status = evaluateStateGremlinStatus(stateId, worldContext, signals);
      if (!status.infested) return valueText("none");
      if (status.warded === "full") return valueText("gremlinsWarded");
      const level = Math.round(status.infestationLevel * 100);
      if (status.warded === "partial") return valueText("gremlinsPartiallyWarded", { level });
      return valueText("gremlinsInfested", { level });
    })()
  });

  tooltipExtensions.updateCellInfo?.(point, i, g);
}
/**
 * Shared by the SVG hover tooltip (`tooltipService.ts`) and the WebGL hover/pick tooltip
 * (`mapInteraction.ts`) so a cell resolves to the same "province, state" text in either render
 * mode instead of two independently-maintained implementations drifting apart.
 */
export function getCellPoliticalSummary(cellId: number): string {
  // In map-creation mode (heightmap/template editing before states-generator has run),
  // pack.cells.state/province may not be populated yet, so guard against undefined arrays.
  const stateId = worldContext.pack.cells.state?.[cellId];
  if (!stateId) return "";

  const stateName = getStateName(stateId);
  const provinceId = worldContext.pack.cells.province?.[cellId];
  if (!provinceId) return stateName;
  return `${getProvinceName(provinceId)}, ${stateName}`;
}

export function getStateName(stateId: number): string {
  const state = worldContext.pack.states[stateId];
  return state?.fullName || state?.name || valueText("stateId", { id: stateId });
}

export function getProvinceName(provinceId: number): string {
  const province = worldContext.pack.provinces[provinceId];
  return province?.fullName || province?.name || valueText("provinceId", { id: provinceId });
}

export function getGeozone(latitude: number): string {
  return valueText(`geozones.${getGeozoneKey(latitude)}`);
}

function getGeozoneKey(latitude: number): string {
  if (latitude > ARCTIC_CIRCLE_LATITUDE_DEG) return "arctic";
  if (latitude > 35) return "temperateNorth";
  if (latitude > 23.5) return "subtropicalNorth";
  if (latitude > 1) return "tropicalNorth";
  if (latitude > -1) return "equatorial";
  if (latitude > -23.5) return "tropicalSouth";
  if (latitude > -35) return "subtropicalSouth";
  if (latitude > -ARCTIC_CIRCLE_LATITUDE_DEG) return "temperateSouth";
  return "antarctic";
}
export function toDMS(coord: number, c: "lat" | "lon"): string {
  const degrees = Math.floor(Math.abs(coord));
  const minutesNotTruncated = (Math.abs(coord) - degrees) * 60;
  const minutes = Math.floor(minutesNotTruncated);
  const seconds = Math.floor((minutesNotTruncated - minutes) * 60);
  const cardinal = c === "lat" ? (coord >= 0 ? "N" : "S") : coord >= 0 ? "E" : "W";
  return `${degrees}°${minutes}′${seconds}″${cardinal}`;
}
export function getElevation(f: PackedGraphFeature, h: number): string {
  if (f.land) return `${getHeight(h)} (${h})`;
  if (f.border) return `0 ${mapSetting("heightUnit")}`;
  if (f.type === "lake") return `${getHeight(f.height)} (${f.height})`;
  return "";
}
export function getDepth(f: PackedGraphFeature, p: [number, number]): string {
  if (f.land) return `0 ${mapSetting("heightUnit")}`;

  const gridH = worldContext.grid.cells.h[findGridCell(p[0], p[1], worldContext.grid)];
  if (f.type === "lake") {
    const depth = gridH === 19 ? f.height / 2 : gridH;
    return getHeight(depth, "abs");
  }

  return getHeight(gridH, "abs");
}
export function getPrecipitation(prec: number): string {
  return formatAnnualPrecipitation(prec);
}
/**
 * `grid.cells.currentSpeed` has no physical unit — it's an arbitrary 0-255 output scale from the
 * LBM fluid solve (`docs/simulation/ocean-currents.md`) — so display it as a percentage of that
 * scale rather than inventing a fake speed unit.
 */
export function getCurrentSpeedLabel(speed: number): string {
  return `${rn((speed / 255) * 100)}%`;
}
/**
 * "W 6.2 m/s (Beaufort 4), lee side; afternoon sea breeze 2.1 m/s; windmill 63% of the day" for
 * the current simulation month (docs/plan/wind-aspect-climate-variability.md §5.5, §5.7).
 */
export function getFriendlyWind(gridCellId: number): string {
  const month = simulationContext.currentMonth;
  const wind = getCellWind(worldContext, gridCellId, month);
  if (!wind) return valueText("na");
  const parts = [
    wind.speed < 0.5
      ? valueText("wind.calm")
      : valueText("wind.speed", {
          direction: bearingToCompass8(windVectorToFromDeg(wind.u, wind.v)),
          speed: rn(wind.speed, 1),
          force: getBeaufortForce(wind.speed)
        })
  ];
  if (wind.foehnProne) parts.push(valueText("wind.foehnProneLee"));
  else if (wind.leeSide) parts.push(valueText("wind.leeSide"));
  const diurnal = getCellDiurnalParameters(worldContext, gridCellId, month);
  const notes: string[] = [];
  if (diurnal && diurnal.breezeAmp >= 0.5) notes.push(valueText("wind.seaBreeze", { speed: rn(diurnal.breezeAmp, 1) }));
  if (diurnal && diurnal.slopeAmp >= 0.5) notes.push(valueText("wind.valleyWinds", { speed: rn(diurnal.slopeAmp, 1) }));
  const daily = getDailyWindStats(worldContext, gridCellId, month);
  if (daily) notes.push(valueText("wind.windmill", { percent: Math.round(daily.windmillFraction * 100) }));
  return notes.length ? `${parts.join(", ")}; ${notes.join("; ")}` : parts.join(", ");
}
export function getDisplayedPrecipitation(i: number): string {
  if (usePrecipitationDisplayState.getState().mode === "annual")
    return valueText("annualPrecipitation", { value: getFriendlyPrecipitation(i) });
  const normals = getCellClimateNormals(worldContext, worldContext.pack.cells.g[i], simulationContext.currentYear);
  return valueText("monthlyPrecipitation", {
    month: simulationContext.currentMonth,
    value: (normals?.monthlyPrecipitationMm[simulationContext.currentMonth - 1] ?? 0).toFixed(1)
  });
}

export function getFriendlyPrecipitation(i: number): string {
  return getPrecipitation(getAnnualPrecipitationProxy(worldContext.grid.cells, worldContext.pack.cells.g[i]) ?? 0);
}
export function getRiverInfo(id: number): string {
  const r = worldContext.pack.rivers.find(r => r.i === id);
  return r ? `${r.name} ${r.type} (${id})` : valueText("na");
}
export function getCellPopulation(i: number): [number, number] {
  const rural = worldContext.pack.cells.pop[i] * worldContext.populationRate;
  const urban = worldContext.pack.cells.burg[i]
    ? (worldContext.pack.burgs[worldContext.pack.cells.burg[i]].population ?? 0) *
      worldContext.populationRate *
      worldContext.urbanization
    : 0;
  return [rural, urban];
}
export function getFriendlyPopulation(i: number): string {
  const [rural, urban] = getCellPopulation(i);
  return valueText("population", { total: si(rural + urban), rural: si(rural), urban: si(urban) });
}
export function getFriendlySubsistenceCapacity(i: number): string {
  const cells = worldContext.pack.cells;
  if (!cells.subsistenceCapacity) return valueText("legacyMap");
  const capacity = getCellSubsistenceCapacity(cells, i) * worldContext.populationRate;
  const rural = cells.pop[i] * worldContext.populationRate;
  return valueText("subsistenceCapacity", { capacity: si(capacity), rural: si(rural) });
}
export function getPopulationTip(i: number): string {
  const [rural, urban] = getCellPopulation(i);
  return valueText("populationTip", { total: si(rural + urban), rural: si(rural), urban: si(urban) });
}

/** Tip for the Combat Deaths layer (rolling battlefield casualties). */
export function getCombatDeathsTip(cellId: number): string {
  const window = usePopulationOverviewState.getState().deathWindow;
  const deaths = getCombatDeathsAtCell(cellId, window);
  const days = deathWindowDays(window);
  if (deaths <= 0) return valueText("combatDeathsNone", { days });
  return valueText("combatDeaths", { days, deaths: si(Math.round(deaths)) });
}
