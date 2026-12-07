import { geoGraticule, geoOrthographic, geoPath, interpolateSpectral, range, scaleSequential, select } from "d3";
import type { TFunction } from "i18next";
import type React from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { worldContext } from "@/context/worldContext";
import { setRequestedMapSetting } from "@/controllers/simulationSettings";
import { unitsEditorActions } from "@/controllers/units-editor";
import { updateClimateDuringStagedGeneration, updateWorld } from "@/controllers/world-configurator";
import {
  DEFAULT_WINDS,
  GLOBE_MERIDIAN_STEP_DEG,
  globeMeridianSliderRange,
  longitudeCenterToShift,
  longitudeShiftToCenter,
  mapLatitudeSliderRange,
  snapGlobeMeridian,
  unwrapLongitudeForRange,
  wrapLongitude
} from "@/data/earthConfig";
import { getTemplateDistanceScale, getTemplateLatitudeSpan } from "@/data/earthRegions";
import { currentMapExtent, type MapExtent } from "@/generators/mapCoordinates";
import {
  getLoadedOceanCurrentClimateRaster,
  loadOceanCurrentClimateRaster,
  normalizeOceanCurrentClimate,
  OCEAN_CURRENT_CLIMATE_MODES,
  OCEAN_CURRENT_CLIMATE_STRENGTH_MAX,
  type OceanCurrentClimateMode,
  type OceanCurrentClimateOptions,
  type OceanCurrentClimateSummary,
  summarizeOceanCurrentClimate
} from "@/generators/oceanCurrentClimateCorrection";
import {
  normalizeOceanCurrentDynamics,
  OCEAN_CURRENT_DYNAMICS,
  type OceanCurrentDynamics
} from "@/generators/oceanCurrentDynamics";
import { mapSetting } from "@/simulation/mapOptions";
import { generationRequestStore } from "@/state/generationRequestStore";
import { removeStoredOption, writeStoredOption } from "@/state/optionLocks";
import { useDialogState } from "@/store/dialogState";
import { useGenerationProgressState } from "@/store/generationProgressState";
import { useGenerationRequest } from "@/store/generationRequestState";
import { editMapOptions, useMapSetting } from "@/store/mapOptionsState";
import { useWorldConfiguratorFormStore } from "@/store/worldConfiguratorFormStore";
import { LockIconButton } from "@/ui/components/LockIconButton";
import { lock, locked } from "@/ui/helpers/domUtils";
import { syncRangeProgressInElement } from "@/ui/rangeInputStyles";
import { convertTemperature, debounce, minmax, parseTransform, rn, round } from "@/utils";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

const debouncedWorldUpdates = {
  full: debounce(updateWorld, 300),
  climate: debounce(updateClimateDuringStagedGeneration, 300)
};

export const WorldConfiguratorDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("worldConfigurator"));
  const isClimateReview = useGenerationProgressState(
    state => state.isOpen && !state.isGenerating && !state.autoRun && state.currentStage === 1
  );
  const globeRef = useRef<SVGSVGElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const [autoChange, setAutoChange] = useState(true);
  const [centralMeridian, setCentralMeridian] = useState(0);

  const temperatureEquator = useWorldConfiguratorFormStore(state => state.temperatureEquator);
  const temperatureNorthPole = useWorldConfiguratorFormStore(state => state.temperatureNorthPole);
  const temperatureSouthPole = useWorldConfiguratorFormStore(state => state.temperatureSouthPole);
  const axialTilt = useWorldConfiguratorFormStore(state => state.axialTilt);
  const [oceanCurrentClimate, setOceanCurrentClimate] = useState<OceanCurrentClimateOptions>(() =>
    normalizeOceanCurrentClimate(worldContext.options.oceanCurrentClimate)
  );
  const oceanCurrentStrengthPct = rn(oceanCurrentClimate.strength * 100);
  const [oceanCurrentDynamics, setOceanCurrentDynamics] = useState<OceanCurrentDynamics>(() =>
    normalizeOceanCurrentDynamics(worldContext.options.oceanCurrentDynamics)
  );
  // Bumped after recalculation so the status line re-reads coordinates and the loaded raster.
  const [oceanCurrentSummaryVersion, setOceanCurrentSummaryVersion] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: settings and version are triggers; the summary reads worldContext.
  const oceanCurrentSummary = useMemo(
    () => (isOpen ? summarizeOceanCurrentClimate(worldContext) : null),
    [isOpen, oceanCurrentClimate, oceanCurrentDynamics, oceanCurrentSummaryVersion]
  );
  // The map's extent (docs/plan/options-three-sections.md K5b): generation writes it to the map only, so
  // the form shows the map's, taken when the dialog opens. An edit locks it, and the request follows.
  const mapSize = useWorldConfiguratorFormStore(s => s.mapSize);
  const template = useGenerationRequest(s => s.template);
  const latitude = useWorldConfiguratorFormStore(s => s.latitude);
  const longitude = useWorldConfiguratorFormStore(s => s.longitude);
  // A map value since docs/plan/options-three-sections.md K4; an edit locks it, and the request follows.
  const prec = useMapSetting("prec");
  const lonT = rn(Math.min((mapSize / 100) * 360, 360), 1);
  const centerLongitude = longitudeShiftToCenter(longitude, lonT);
  const longitudeSlider = globeMeridianSliderRange(centralMeridian, lonT);
  const sliderLongitude = minmax(
    unwrapLongitudeForRange(centerLongitude, longitudeSlider.min, longitudeSlider.max),
    longitudeSlider.min,
    longitudeSlider.max
  );
  const latitudeSlider = mapLatitudeSliderRange(
    mapSize,
    worldContext.graphWidth,
    worldContext.graphHeight,
    getTemplateLatitudeSpan(template, mapSize, worldContext.graphWidth, worldContext.graphHeight)
  );
  const sliderLatitude = minmax(latitude, latitudeSlider.min, latitudeSlider.max);
  const rangeControlValues = useMemo(
    () => [
      { id: "temperatureEquatorOutput", value: temperatureEquator },
      { id: "temperatureNorthPoleOutput", value: temperatureNorthPole },
      { id: "temperatureSouthPoleOutput", value: temperatureSouthPole },
      { id: "axialTiltOutput", value: axialTilt },
      { id: "oceanCurrentClimateStrengthOutput", value: oceanCurrentStrengthPct },
      { id: "mapSizeOutput", value: mapSize },
      { id: "latitudeOutput", value: sliderLatitude },
      { id: "longitudeOutput", value: sliderLongitude },
      { id: "globeMeridianOutput", value: centralMeridian },
      { id: "precOutput", value: prec }
    ],
    [
      axialTilt,
      centralMeridian,
      oceanCurrentStrengthPct,
      mapSize,
      sliderLatitude,
      prec,
      sliderLongitude,
      temperatureEquator,
      temperatureNorthPole,
      temperatureSouthPole
    ]
  );

  // Compute temperature conversions for display
  const tempEqF = convertTemperature(temperatureEquator, "°F");
  const tempNpF = convertTemperature(temperatureNorthPole, "°F");
  const tempSpF = convertTemperature(temperatureSouthPole, "°F");

  const getProjectionPath = useCallback(() => {
    // Rotate so the blue vertical line is `centralMeridian` rather than 0°.
    const projection = geoOrthographic().translate([100, 100]).scale(100).rotate([-centralMeridian, 0]);
    return geoPath(projection);
  }, [centralMeridian]);

  const updateGlobeTemperature = useCallback(() => {
    if (!globeRef.current) return;
    const globe = select(globeRef.current);
    const tEq = worldContext.options.temperatureEquator;
    const tNP = worldContext.options.temperatureNorthPole;
    const tSP = worldContext.options.temperatureSouthPole;

    const colorScale = scaleSequential(interpolateSpectral);
    const getColor = (value: number) => colorScale(1 - value);
    const [tMin, tMax] = [-25, 30];
    const tDelta = tMax - tMin;

    globe.select("#grad90").attr("stop-color", getColor((tNP - tMin) / tDelta));
    globe.select("#grad60").attr("stop-color", getColor((tEq - ((tEq - tNP) * 2) / 3 - tMin) / tDelta));
    globe.select("#grad30").attr("stop-color", getColor((tEq - ((tEq - tNP) * 1) / 4 - tMin) / tDelta));
    globe.select("#grad0").attr("stop-color", getColor((tEq - tMin) / tDelta));
    globe.select("#grad-30").attr("stop-color", getColor((tEq - ((tEq - tSP) * 1) / 4 - tMin) / tDelta));
    globe.select("#grad-60").attr("stop-color", getColor((tEq - ((tEq - tSP) * 2) / 3 - tMin) / tDelta));
    globe.select("#grad-90").attr("stop-color", getColor((tSP - tMin) / tDelta));
  }, []);

  // Derive globe statistics from the current world state on every render.
  const globeStats = getGlobeStats();

  /** Redraws the map's area on the globe; with `extent` (an edit) the map's coordinates move there first. */
  const updateGlobePosition = useCallback(
    (extent?: MapExtent) => {
      if (!globeRef.current) return;
      const globe = select(globeRef.current);
      const path = getProjectionPath();

      if (extent)
        document.dispatchEvent(new CustomEvent("fmg:world-recalculate", { detail: { coords: true, extent } }));

      const mc = worldContext.mapCoordinates;
      const area = geoGraticule().extent([
        [mc.lonW!, mc.latN!],
        [mc.lonE!, mc.latS!]
      ]);
      globe.select("#globeArea").attr("d", round(path(area.outline()) ?? "", 1));
    },
    [getProjectionPath]
  );

  const updateWindDirections = useCallback(() => {
    if (!globeRef.current) return;
    let idx = 0;
    select(globeRef.current)
      .select("#globeWindArrows")
      .selectAll<SVGPathElement, unknown>("path")
      .each(function (this: SVGPathElement) {
        const tr = parseTransform(this.getAttribute("transform") ?? "");
        this.setAttribute("transform", `rotate(${worldContext.options.winds[idx]} ${tr[1]} ${tr[2]})`);
        idx++;
      });
  }, []);

  const refreshGlobe = useCallback(() => {
    updateGlobeTemperature();
    updateGlobePosition();
    if (!globeRef.current) return;
    const globe = select(globeRef.current);
    const path = getProjectionPath();
    const graticule = geoGraticule();
    globe.select("#globeGraticule").attr("d", round(path(graticule()) ?? "", 1));
    updateWindDirections();
  }, [getProjectionPath, updateGlobePosition, updateGlobeTemperature, updateWindDirections]);

  // Point the blue line at the current map when the dialog opens so regions
  // east of 90°E / west of 90°W (Japan, etc.) land on the visible hemisphere.
  useLayoutEffect(() => {
    if (!isOpen) return;
    setCentralMeridian(deriveGlobeMeridian());
  }, [isOpen]);

  // Initialize on open
  useLayoutEffect(() => {
    if (!isOpen) return;
    useWorldConfiguratorFormStore
      .getState()
      .syncFromWorldContext(
        worldContext.options.temperatureEquator,
        worldContext.options.temperatureNorthPole,
        worldContext.options.temperatureSouthPole,
        worldContext.options.axialTilt,
        currentMapExtent().mapSize,
        currentMapExtent().latitude,
        currentMapExtent().longitude,
        mapSetting("prec")
      );
    setOceanCurrentClimate(normalizeOceanCurrentClimate(worldContext.options.oceanCurrentClimate));
    setOceanCurrentDynamics(normalizeOceanCurrentDynamics(worldContext.options.oceanCurrentDynamics));
    refreshGlobe();
  }, [isOpen, refreshGlobe]);

  // React updates range input values programmatically, which does not emit an
  // input event for the shared track-style synchronizer. Keep its CSS progress
  // value aligned when the dialog opens or a preset updates the form state.
  useLayoutEffect(() => {
    if (!isOpen || !controlsRef.current) return;
    for (const { id, value } of rangeControlValues) {
      const input = controlsRef.current.querySelector<HTMLInputElement>(`#${id}`);
      if (input) input.value = String(value);
    }
    syncRangeProgressInElement(controlsRef.current);
  }, [isOpen, rangeControlValues]);

  // Refresh when map regenerates while dialog is open
  useEffect(() => {
    const handler = () => {
      if (!isOpen) return;
      setOceanCurrentClimate(normalizeOceanCurrentClimate(worldContext.options.oceanCurrentClimate));
      setOceanCurrentDynamics(normalizeOceanCurrentDynamics(worldContext.options.oceanCurrentDynamics));
      setOceanCurrentSummaryVersion(version => version + 1);
      refreshGlobe();
    };
    document.addEventListener("fmg:world-configurator-refresh", handler);
    return () => document.removeEventListener("fmg:world-configurator-refresh", handler);
  }, [isOpen, refreshGlobe]);

  useEffect(() => {
    const handler = () => setOceanCurrentSummaryVersion(version => version + 1);
    document.addEventListener("fmg:world-configurator-updated", handler);
    return () => document.removeEventListener("fmg:world-configurator-updated", handler);
  }, []);

  function handleControlsChange(
    event: React.ChangeEvent<HTMLInputElement> | React.FormEvent<HTMLFieldSetElement>
  ): void {
    const target = event.target as HTMLInputElement;
    const stored = target.dataset.stored;
    if (!stored) return;

    applyStoredValue(stored, Number(target.value));
  }

  function handleGlobeClick(event: React.MouseEvent<SVGElement>): void {
    if ((event.target as Element).closest("#globeWindArrows")) return;
    const svg = globeRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
    const inverted = geoOrthographic()
      .translate([100, 100])
      .scale(100)
      .rotate([-centralMeridian, 0])
      .invert?.([point.x, point.y]);
    if (!inverted) return; // outside the sphere
    const [clickLon, clickLat] = inverted;
    applyStoredValue("latitude", rn(minmax(clickLat, latitudeSlider.min, latitudeSlider.max), 1));
    applyStoredValue("longitude", rn(wrapLongitude(clickLon), 1));
  }

  function applyStoredValue(stored: string, val: number): void {
    const formStore = useWorldConfiguratorFormStore.getState();

    if (stored === "temperatureEquator") {
      editMapOptions({ options: { temperatureEquator: val } });
      formStore.setTemperatureEquator(val);
      updateGlobeTemperature();
    } else if (stored === "temperatureNorthPole") {
      editMapOptions({ options: { temperatureNorthPole: val } });
      formStore.setTemperatureNorthPole(val);
      updateGlobeTemperature();
    } else if (stored === "temperatureSouthPole") {
      editMapOptions({ options: { temperatureSouthPole: val } });
      formStore.setTemperatureSouthPole(val);
      updateGlobeTemperature();
    } else if (stored === "axialTilt") {
      editMapOptions({ options: { axialTilt: val } });
      formStore.setAxialTilt(val);
    } else if (stored === "prec") {
      setRequestedMapSetting("prec", val, true);
      formStore.setPrec(val);
      if (autoChange) scheduleWorldUpdate();
      return;
    } else if (stored === "mapSize" || stored === "latitude" || stored === "longitude") {
      const optionValue = stored === "longitude" ? rn(longitudeCenterToShift(val, lonT), 1) : val;
      // Also sync to form store
      if (stored === "mapSize") {
        formStore.setMapSize(val);
        syncEarthDistanceScale(val);
      } else if (stored === "latitude") formStore.setLatitude(val);
      else if (stored === "longitude") {
        formStore.setLongitude(optionValue);
        const unwrapped = unwrapLongitudeForRange(val, longitudeSlider.min, longitudeSlider.max);
        if (unwrapped < longitudeSlider.min || unwrapped > longitudeSlider.max) {
          setCentralMeridian(snapGlobeMeridian(val));
        }
      }

      updateGlobePosition(formExtent());
      lock(stored, String(optionValue));
      if (autoChange) scheduleWorldUpdate();
      return;
    }

    lock(stored, String(val));
    if (autoChange) scheduleWorldUpdate();
  }

  function applyOceanCurrentClimate(change: { mode?: OceanCurrentClimateMode; strength?: number }): void {
    const current = normalizeOceanCurrentClimate(worldContext.options.oceanCurrentClimate);
    const next = normalizeOceanCurrentClimate({ ...current, ...change });
    editMapOptions({ options: { oceanCurrentClimate: next } });
    setOceanCurrentClimate(next);
    // Editing locks the choice, and the request follows the lock (docs/plan/options-three-sections.md §6 2.).
    lock("oceanCurrentClimateMode", next.mode);
    lock("oceanCurrentClimateStrength", String(next.strength));

    const recalculate = () => {
      setOceanCurrentSummaryVersion(version => version + 1);
      if (autoChange) scheduleWorldUpdate();
    };
    // calculateTemperatures() is synchronous and reads only the cached raster (docs §5.2).
    if (next.mode !== "off" && getLoadedOceanCurrentClimateRaster() === undefined)
      void loadOceanCurrentClimateRaster().then(recalculate);
    else recalculate();
  }

  /**
   * Ocean current dynamics (docs/plan/ocean-current-gyre-climate.md §6): changes the solved currents, and
   * with them sea-route speeds, enclosure and (simulated correction) temperatures, so the whole world
   * update runs (currents → temps → prec → rivers → biomes).
   */
  function applyOceanCurrentDynamics(value: string): void {
    const next = normalizeOceanCurrentDynamics(value);
    editMapOptions({ options: { oceanCurrentDynamics: next } });
    setOceanCurrentDynamics(next);
    lock("oceanCurrentDynamics", next);
    setOceanCurrentSummaryVersion(version => version + 1);
    if (autoChange) scheduleWorldUpdate();
  }

  function handleOceanCurrentStrengthChange(event: React.ChangeEvent<HTMLInputElement>): void {
    const percent = Number(event.target.value);
    if (!Number.isFinite(percent)) return;
    applyOceanCurrentClimate({ strength: percent / 100 });
  }

  function handleMeridianSliderChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setCentralMeridian(snapGlobeMeridian(Number(event.target.value)));
  }

  function handleMeridianInputChange(event: React.ChangeEvent<HTMLInputElement>): void {
    const raw = Number(event.target.value);
    if (!Number.isFinite(raw)) return;
    setCentralMeridian(minmax(raw, -180, 180));
  }

  function handleMeridianInputBlur(event: React.FocusEvent<HTMLInputElement>): void {
    setCentralMeridian(snapGlobeMeridian(Number(event.target.value)));
  }

  function applyWorldUpdate(): void {
    if (isClimateReview) updateClimateDuringStagedGeneration();
    else updateWorld();
  }

  function scheduleWorldUpdate(): void {
    if (isClimateReview) debouncedWorldUpdates.climate();
    else debouncedWorldUpdates.full();
  }

  function handleWindChange(event: React.MouseEvent<SVGGElement>): void {
    const arrow = (event.target as Element)?.nextElementSibling as SVGElement | null;
    if (!arrow) return;
    const tier = +(arrow.dataset.tier ?? 0);
    // A new array: the patch commits only a changed reference (docs/plan/options-sections.md §15).
    const winds = [...worldContext.options.winds] as typeof worldContext.options.winds;
    winds[tier] = (winds[tier] + 45) % 360;
    editMapOptions({ options: { winds } });
    const tr = parseTransform(arrow.getAttribute("transform") ?? "");
    arrow.setAttribute("transform", `rotate(${winds[tier]} ${tr[1]} ${tr[2]})`);
    writeStoredOption("winds", String(winds));

    const mapTiers = range(worldContext.mapCoordinates.latN!, worldContext.mapCoordinates.latS!, -30).map(
      c => ((90 - c) / 30) | 0
    );
    if (autoChange && mapTiers.includes(tier)) applyWorldUpdate();
  }

  function restoreDefaultWinds(): void {
    const defaultWinds: [number, number, number, number, number, number] = [...DEFAULT_WINDS];
    const mapTiers = range(worldContext.mapCoordinates.latN!, worldContext.mapCoordinates.latS!, -30).map(
      c => ((90 - c) / 30) | 0
    );
    const needsUpdate = autoChange && mapTiers.some(t => worldContext.options.winds[t] !== defaultWinds[t]);
    editMapOptions({ options: { winds: defaultWinds } });
    // The stored winds are the next map's request; the next map takes the defaults too.
    removeStoredOption("winds");
    updateWindDirections();
    if (needsUpdate) applyWorldUpdate();
  }

  /** The extent the form shows, which an edit asks the map to take. */
  function formExtent(): MapExtent {
    const { mapSize, latitude, longitude } = useWorldConfiguratorFormStore.getState();
    return { mapSize, latitude, longitude };
  }

  function applyWorldPreset(size: number, centerLatitude: number): void {
    useWorldConfiguratorFormStore.getState().setMapSize(size);
    useWorldConfiguratorFormStore.getState().setLatitude(centerLatitude);
    syncEarthDistanceScale(size);
    // Preset buttons update the same coordinates as the inputs, so redraw the
    // globe selection immediately instead of waiting for a later input event.
    updateGlobePosition(formExtent());
    lock("mapSize", String(size));
    lock("latitude", String(centerLatitude));
    if (autoChange) applyWorldUpdate();
  }

  function syncEarthDistanceScale(mapSize: number): void {
    if (locked("distanceScale")) return;
    const distanceScale = getTemplateDistanceScale(
      generationRequestStore.getState().template,
      mapSize,
      worldContext.graphWidth
    );
    unitsEditorActions.changeDistanceScale(distanceScale);
  }

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.worldConfigurator")}
      className="fmg-dialog--world-configurator"
      onClose={() => closeDialog("worldConfigurator")}
    >
      <div ref={controlsRef} id="worldConfiguratorContainer">
        <div className="world-configurator__content">
          <div className="world-configurator__main">
            <fieldset id="worldControls" onInput={handleControlsChange}>
              <div>
                <LockIconButton id="temperatureEquator" />
                <label data-tip={t("dialogs.worldConfig.equatorTip")}>
                  <i>{t("dialogs.worldConfig.equator")}</i>
                  <input
                    id="temperatureEquatorInput"
                    data-stored="temperatureEquator"
                    type="number"
                    min={-50}
                    max={50}
                    value={temperatureEquator}
                    onChange={handleControlsChange}
                  />
                  <span>
                    °C = <span id="temperatureEquatorF">{tempEqF}</span>
                  </span>
                  <input
                    id="temperatureEquatorOutput"
                    data-stored="temperatureEquator"
                    type="range"
                    min={-50}
                    max={50}
                    value={temperatureEquator}
                    onChange={handleControlsChange}
                  />
                </label>
              </div>
              <div>
                <label data-tip={t("dialogs.worldConfig.northPoleTip")}>
                  <LockIconButton id="temperatureNorthPole" />
                  <i>{t("dialogs.worldConfig.northPole")}</i>
                  <input
                    id="temperatureNorthPoleInput"
                    data-stored="temperatureNorthPole"
                    type="number"
                    min={-50}
                    max={50}
                    value={temperatureNorthPole}
                    onChange={handleControlsChange}
                  />
                  <span>
                    °C = <span id="temperatureNorthPoleF">{tempNpF}</span>
                  </span>
                  <input
                    id="temperatureNorthPoleOutput"
                    data-stored="temperatureNorthPole"
                    type="range"
                    min={-50}
                    max={50}
                    value={temperatureNorthPole}
                    onChange={handleControlsChange}
                  />
                </label>
              </div>
              <div>
                <label data-tip={t("dialogs.worldConfig.setSouthPoleAverage")}>
                  <LockIconButton id="temperatureSouthPole" />
                  <i>{t("dialogs.worldConfig.southPole")}</i>
                  <input
                    id="temperatureSouthPoleInput"
                    data-stored="temperatureSouthPole"
                    type="number"
                    min={-50}
                    max={50}
                    value={temperatureSouthPole}
                    onChange={handleControlsChange}
                  />
                  <span>
                    °C = <span id="temperatureSouthPoleF">{tempSpF}</span>
                  </span>
                  <input
                    id="temperatureSouthPoleOutput"
                    data-stored="temperatureSouthPole"
                    type="range"
                    min={-50}
                    max={50}
                    value={temperatureSouthPole}
                    onChange={handleControlsChange}
                  />
                </label>
              </div>
              <div>
                <LockIconButton id="oceanCurrentDynamics" />
                <label data-tip={t("dialogs.worldConfig.oceanCurrentClimate.dynamicsTip")}>
                  <i>{t("dialogs.worldConfig.oceanCurrentClimate.dynamics")}</i>
                  <select
                    id="oceanCurrentDynamicsInput"
                    value={oceanCurrentDynamics}
                    onChange={event => applyOceanCurrentDynamics(event.target.value)}
                  >
                    {OCEAN_CURRENT_DYNAMICS.map(dynamics => (
                      <option key={dynamics} value={dynamics}>
                        {t(`dialogs.worldConfig.oceanCurrentClimate.dynamicsModes.${dynamics}`)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div>
                <LockIconButton id="oceanCurrentClimateMode" />
                <label data-tip={t("dialogs.worldConfig.oceanCurrentClimate.modeTip")}>
                  <i>{t("dialogs.worldConfig.oceanCurrentClimate.mode")}</i>
                  <select
                    id="oceanCurrentClimateModeInput"
                    value={oceanCurrentClimate.mode}
                    onChange={event =>
                      applyOceanCurrentClimate({ mode: event.target.value as OceanCurrentClimateMode })
                    }
                  >
                    {OCEAN_CURRENT_CLIMATE_MODES.map(mode => (
                      <option key={mode} value={mode}>
                        {t(`dialogs.worldConfig.oceanCurrentClimate.modes.${mode}`)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div>
                <LockIconButton id="oceanCurrentClimateStrength" />
                <label data-tip={t("dialogs.worldConfig.oceanCurrentClimate.strengthTip")}>
                  <i>{t("dialogs.worldConfig.oceanCurrentClimate.strength")}</i>
                  <input
                    id="oceanCurrentClimateStrengthInput"
                    type="number"
                    min={0}
                    max={OCEAN_CURRENT_CLIMATE_STRENGTH_MAX * 100}
                    step={5}
                    value={oceanCurrentStrengthPct}
                    disabled={oceanCurrentClimate.mode === "off"}
                    onChange={handleOceanCurrentStrengthChange}
                  />
                  %
                  <input
                    id="oceanCurrentClimateStrengthOutput"
                    type="range"
                    min={0}
                    max={OCEAN_CURRENT_CLIMATE_STRENGTH_MAX * 100}
                    step={5}
                    value={oceanCurrentStrengthPct}
                    disabled={oceanCurrentClimate.mode === "off"}
                    onChange={handleOceanCurrentStrengthChange}
                  />
                </label>
              </div>
              <div id="oceanCurrentClimateStatus" data-tip={formatOceanCurrentEffectList(oceanCurrentSummary, t)}>
                {formatOceanCurrentStatus(oceanCurrentSummary, t)}
              </div>
              <div>
                <LockIconButton id="axialTilt" />
                <label data-tip={t("dialogs.worldConfig.setWorldSAxial")}>
                  <i>{t("dialogs.worldConfig.axialTilt")}</i>
                  <input
                    id="axialTiltInput"
                    data-stored="axialTilt"
                    type="number"
                    min={0}
                    max={90}
                    step="0.1"
                    value={axialTilt}
                    onChange={handleControlsChange}
                  />
                  °
                  <input
                    id="axialTiltOutput"
                    data-stored="axialTilt"
                    type="range"
                    min={0}
                    max={90}
                    step="0.1"
                    value={axialTilt}
                    onChange={handleControlsChange}
                  />
                </label>
              </div>
              <div>
                <LockIconButton id="mapSize" />
                <label data-tip={t("dialogs.worldConfig.setMapWidthShare")}>
                  <i>{t("dialogs.worldConfig.mapSize")}</i>
                  <input
                    id="mapSizeInput"
                    data-stored="mapSize"
                    type="number"
                    min={1}
                    max={100}
                    step="0.1"
                    value={mapSize}
                    onChange={handleControlsChange}
                  />
                  %
                  <input
                    id="mapSizeOutput"
                    data-stored="mapSize"
                    type="range"
                    min={1}
                    max={100}
                    step="0.1"
                    value={mapSize}
                    onChange={handleControlsChange}
                  />
                </label>
              </div>
              <div>
                <LockIconButton id="latitude" />
                <label data-tip={t("dialogs.worldConfig.setMapSCentral")}>
                  <i>{t("dialogs.worldConfig.latitude")}</i>
                  <input
                    id="latitudeInput"
                    data-stored="latitude"
                    type="number"
                    min={latitudeSlider.min}
                    max={latitudeSlider.max}
                    step="0.1"
                    value={rn(sliderLatitude, 1)}
                    onChange={handleControlsChange}
                  />
                  °
                  <br />
                  <i>{formatSliderDegrees(latitudeSlider.min)}</i>
                  <input
                    id="latitudeOutput"
                    data-stored="latitude"
                    type="range"
                    min={latitudeSlider.min}
                    max={latitudeSlider.max}
                    step="0.1"
                    value={sliderLatitude}
                    onChange={handleControlsChange}
                  />
                  <i>{formatSliderDegrees(latitudeSlider.max)}</i>
                </label>
              </div>
              <div>
                <LockIconButton id="longitude" />
                <label data-tip={t("dialogs.worldConfig.setMapSCentral2")}>
                  <i>{t("dialogs.worldConfig.longitudes")}</i>
                  <input
                    id="longitudeInput"
                    data-stored="longitude"
                    type="number"
                    min={-180}
                    max={180}
                    step="0.1"
                    value={rn(centerLongitude, 1)}
                    onChange={handleControlsChange}
                  />
                  °
                  <br />
                  <i>{formatSliderDegrees(longitudeSlider.min)}</i>
                  <input
                    id="longitudeOutput"
                    data-stored="longitude"
                    type="range"
                    min={longitudeSlider.min}
                    max={longitudeSlider.max}
                    step="0.1"
                    value={sliderLongitude}
                    onChange={handleControlsChange}
                  />
                  <i>{formatSliderDegrees(longitudeSlider.max)}</i>
                </label>
              </div>
              <div>
                <label data-tip={t("dialogs.worldConfig.setGlobalAtmosphericMoisture")}>
                  <LockIconButton id="prec" />
                  <i>{t("dialogs.worldConfig.precipitation")}</i>
                  <input id="precInput" data-stored="prec" type="number" value={prec} onChange={handleControlsChange} />
                  %
                  <input
                    id="precOutput"
                    data-stored="prec"
                    type="range"
                    min={0}
                    max={500}
                    value={prec}
                    onChange={handleControlsChange}
                  />
                </label>
              </div>
              <div data-tip={t("dialogs.worldConfig.canvasSizeChangedGeneral")}>
                <i>{t("dialogs.worldConfig.canvasSize")}</i>
                <br />
                <span id="mapSize">{globeStats.mapSizeText}</span> px ={" "}
                <span id="mapSizeFriendly">{globeStats.mapSizeFriendly}</span>
              </div>
              <div>
                <i data-tip={t("dialogs.worldConfig.lengthMeridianAlmostHalf")}>
                  {t("dialogs.worldConfig.meridianLength")}
                </i>
                <br />
                <span id="meridianLength" data-tip={t("dialogs.worldConfig.lengthMeridianPixels")}>
                  {globeStats.meridianLength}
                </span>{" "}
                px =
                <span id="meridianLengthFriendly" data-tip={t("dialogs.worldConfig.lengthMeridianFriendlyUnits")}>
                  {globeStats.meridianLengthFriendly}
                </span>
                <span id="meridianLengthEarth" data-tip={t("dialogs.worldConfig.fantasyWorldMeridianLength")}>
                  {globeStats.meridianLengthEarth}
                </span>
              </div>
              <div data-tip={t("dialogs.worldConfig.mapCoordinatesGlobe")}>
                <i>{t("dialogs.worldConfig.coords")}</i> <span id="mapCoordinates">{globeStats.mapCoordinates}</span>
              </div>
            </fieldset>
            <div className="world-configurator__globe-column">
              <svg
                ref={globeRef}
                id="globe"
                width="22em"
                style={{ cursor: "crosshair" }}
                data-tip={t("dialogs.worldConfig.clickGlobeSetMap")}
                onClick={handleGlobeClick}
                viewBox="-20 -25 240 252"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="temperatureGradient" x1={0} x2={0} y1={0} y2={1}>
                    <stop id="grad90" offset="0%" stopColor="blue" />
                    <stop id="grad60" offset="16.6%" stopColor="green" />
                    <stop id="grad30" offset="33.3%" stopColor="yellow" />
                    <stop id="grad0" offset="50%" stopColor="red" />
                    <stop id="grad-30" offset="66.6%" stopColor="yellow" />
                    <stop id="grad-60" offset="83.3%" stopColor="green" />
                    <stop id="grad-90" offset="100%" stopColor="blue" />
                  </linearGradient>
                </defs>
                <g id="globeNoteLines">
                  <line x1={5} x2={220} y1={0} y2={0} />
                  <line x1={5} x2={220} y1={13} y2={13} />
                  <line x1={5} x2={220} y1="49.5" y2="49.5" />
                  <line x1={-5} x2={220} y1={100} y2={100} />
                  <line x1={5} x2={220} y1="150.5" y2="150.5" />
                  <line x1={5} x2={220} y1={187} y2={187} />
                  <line x1={5} x2={220} y1={200} y2={200} />
                </g>
                <g
                  id="globeWindArrows"
                  data-tip={t("dialogs.worldConfig.clickChangeWindDirection")}
                  strokeLinejoin="round"
                  onClick={handleWindChange}
                >
                  <circle cx={210} cy={6} r={12} />
                  <path data-tier={0} d="M210,11 v-10 l-3,3 m6,0 l-3,-3" transform="rotate(225 210 6)" />
                  <circle cx={210} cy={30} r={12} />
                  <path data-tier={1} d="M210,35 v-10 l-3,3 m6,0 l-3,-3" transform="rotate(45 210 30)" />
                  <circle cx={210} cy={75} r={12} />
                  <path data-tier={2} d="M210,80 v-10 l-3,3 m6,0 l-3,-3" transform="rotate(225 210 75)" />
                  <circle cx={210} cy={130} r={12} />
                  <path data-tier={3} d="M210,135 v-10 l-3,3 m6,0 l-3,-3" transform="rotate(315 210 130)" />
                  <circle cx={210} cy={173} r={12} />
                  <path data-tier={4} d="M210,178 v-10 l-3,3 m6,0 l-3,-3" transform="rotate(135 210 173)" />
                  <circle cx={210} cy={194} r={12} />
                  <path data-tier={5} d="M210,199 v-10 l-3,3 m6,0 l-3,-3" transform="rotate(315 210 194)" />
                </g>
                <g id="globaAxisLabels">
                  <text x="82%" y="-4%">
                    {t("dialogs.worldConfig.wind")}
                  </text>
                  <text x="-8%" y="-4%">
                    {t("dialogs.worldConfig.latitude2")}
                  </text>
                </g>
                <g id="globeLatLabels">
                  <text x={-15} y={5}>
                    90°
                  </text>
                  <text x={-15} y={18}>
                    60°
                  </text>
                  <text x={-15} y={53}>
                    30°
                  </text>
                  <text x={-15} y={103}>
                    0°
                  </text>
                  <text x={-15} y={153}>
                    30°
                  </text>
                  <text x={-15} y={190}>
                    60°
                  </text>
                  <text x={-15} y={204}>
                    90°
                  </text>
                </g>
                <circle id="globeGradient" cx={100} cy={100} r={100} fill="url(#temperatureGradient)" stroke="none" />
                <line id="globePrimeMeridian" x1={100} x2={100} y1={0} y2={200} />
                <text id="globeMeridianLabel" x={100} y={216} textAnchor="middle">
                  {formatGlobeMeridian(centralMeridian)}
                </text>
                <line id="globeEquator" x1={1} x2={200} y1={100} y2={100} />
                <circle id="globeOutline" cx={100} cy={100} r={100} fill="none" />
                <path id="globeGraticule" />
                <path id="globeArea" />
              </svg>
              <label
                className="world-configurator__globe-meridian"
                data-tip={t("dialogs.worldConfig.longitudeRepresentedBlueLine")}
              >
                <i>{t("dialogs.worldConfig.meridian")}</i>
                <input
                  id="globeMeridianInput"
                  type="number"
                  min={-180}
                  max={180}
                  step={GLOBE_MERIDIAN_STEP_DEG}
                  value={centralMeridian}
                  onChange={handleMeridianInputChange}
                  onBlur={handleMeridianInputBlur}
                />
                °
                <input
                  id="globeMeridianOutput"
                  type="range"
                  min={-180}
                  max={180}
                  step={GLOBE_MERIDIAN_STEP_DEG}
                  value={centralMeridian}
                  onChange={handleMeridianSliderChange}
                />
              </label>
              <button
                type="button"
                id="restoreWinds"
                data-tip={t("dialogs.worldConfig.clickRestoreDefaultEarth")}
                onClick={restoreDefaultWinds}
              >
                {t("dialogs.worldConfig.restoreWinds")}
              </button>
            </div>
          </div>
          <div className="world-configurator__presets">
            <i>{t("dialogs.worldConfig.presets")}</i>
            <button
              type="button"
              id="wcWholeWorld"
              data-tip={t("dialogs.worldConfig.clickSetMapSize")}
              onClick={() => applyWorldPreset(100, 0)}
            >
              {t("dialogs.worldConfig.wholeWorld")}
            </button>
            <button
              type="button"
              id="wcNorthern"
              data-tip={t("dialogs.worldConfig.clickSetMapSize2")}
              onClick={() => applyWorldPreset(12.9, 38.5)}
            >
              {t("dialogs.worldConfig.northern")}
            </button>
            <button
              type="button"
              id="wcTropical"
              data-tip={t("dialogs.worldConfig.clickSetMapSize3")}
              onClick={() => applyWorldPreset(12.9, 0)}
            >
              {t("dialogs.worldConfig.tropical")}
            </button>
            <button
              type="button"
              id="wcSouthern"
              data-tip={t("dialogs.worldConfig.clickSetMapSize4")}
              onClick={() => applyWorldPreset(12.9, -38.5)}
            >
              {t("dialogs.worldConfig.southern")}
            </button>
          </div>
        </div>
        <div className="fmg-dialog-buttonpane d-flex">
          <div className="dontAsk" data-tip={t("dialogs.worldConfig.automaticallyUpdateWorldInput")}>
            <input
              id="wcAutoChange"
              className="checkbox"
              type="checkbox"
              checked={autoChange}
              onChange={e => setAutoChange(e.target.checked)}
            />
            <label htmlFor="wcAutoChange" className="checkbox-label">
              <i>{t("dialogs.worldConfig.autoApplyChanges")}</i>
            </label>
          </div>
          <button type="button" className="fmg-dialog-button" onClick={applyWorldUpdate}>
            {t("dialogs.worldConfig.updateWorld")}
          </button>
        </div>
      </div>
    </Dialog>
  );
};

function deriveGlobeMeridian(): number {
  const { lonW, lonE, lonT } = worldContext.mapCoordinates;
  if (typeof lonW === "number" && Number.isFinite(lonW) && typeof lonT === "number" && Number.isFinite(lonT)) {
    return snapGlobeMeridian(wrapLongitude(lonW + lonT / 2));
  }
  if (typeof lonW === "number" && typeof lonE === "number" && Number.isFinite(lonW) && Number.isFinite(lonE)) {
    return snapGlobeMeridian(wrapLongitude((lonW + lonE) / 2));
  }
  const extent = currentMapExtent();
  return snapGlobeMeridian(longitudeShiftToCenter(extent.longitude, Math.min((extent.mapSize / 100) * 360, 360)));
}

type Translate = TFunction;

const OCEAN_CURRENT_INACTIVE_KEYS = {
  off: "off",
  "needs-beta-gyre": "needsBetaGyre",
  moved: "moved",
  "raster-unavailable": "rasterUnavailable"
} as const;

function oceanCurrentName(id: string, t: Translate): string {
  return t(`dialogs.worldConfig.oceanCurrentClimate.currents.${id}`, { defaultValue: id });
}

function formatOceanCurrentStatus(summary: OceanCurrentClimateSummary | null, t: Translate): string {
  if (!summary) return "";
  const { status } = summary;
  if (!status.active)
    return t(`dialogs.worldConfig.oceanCurrentClimate.status.${OCEAN_CURRENT_INACTIVE_KEYS[status.reason]}`);
  if (status.source === "simulated") {
    const text =
      summary.landMeanC === null || summary.landPeakC === null
        ? t("dialogs.worldConfig.oceanCurrentClimate.status.activeSimulated")
        : t("dialogs.worldConfig.oceanCurrentClimate.status.activeSimulatedWithLand", {
            delta: formatSignedDelta(rn(summary.landMeanC, 1)),
            peak: formatSignedDelta(rn(summary.landPeakC, 1))
          });
    return summary.simulatedOnWindDrag
      ? `${text}${t("dialogs.worldConfig.oceanCurrentClimate.status.simulatedOnWindDrag")}`
      : text;
  }
  const [first, ...rest] = summary.effectIds;
  const currents = !first
    ? t("dialogs.worldConfig.oceanCurrentClimate.status.noCurrent")
    : rest.length
      ? t("dialogs.worldConfig.oceanCurrentClimate.status.currentsAndMore", {
          first: oceanCurrentName(first, t),
          count: rest.length
        })
      : oceanCurrentName(first, t);
  const delta = summary.landMeanC === null ? null : rn(summary.landMeanC, 1);
  return delta === null
    ? t("dialogs.worldConfig.oceanCurrentClimate.status.active", { currents })
    : t("dialogs.worldConfig.oceanCurrentClimate.status.activeWithLand", {
        currents,
        delta: formatSignedDelta(delta)
      });
}

function formatSignedDelta(delta: number): string {
  return `${delta > 0 ? "+" : delta < 0 ? "−" : "±"}${Math.abs(delta)}`;
}

function formatOceanCurrentEffectList(summary: OceanCurrentClimateSummary | null, t: Translate): string {
  if (!summary?.status.active || !summary.effectIds.length) return t("dialogs.worldConfig.oceanCurrentClimate.modeTip");
  return summary.effectIds.map(id => oceanCurrentName(id, t)).join(", ");
}

function formatGlobeMeridian(longitude: number): string {
  if (Math.abs(longitude) < 0.05) return "0°";
  return longitude > 0 ? `${rn(longitude, 1)}°E` : `${rn(Math.abs(longitude), 1)}°W`;
}

function formatSliderDegrees(value: number): string {
  return `${rn(value, 1)}°`;
}

function getGlobeStats() {
  const unit = mapSetting("distanceUnit");
  const { latT } = worldContext.mapCoordinates;
  const meridianInUnit = latT ? (worldContext.graphHeight * worldContext.distanceScale * 180) / latT : 0;
  const meridian = toKilometer(meridianInUnit, unit);

  return {
    mapSizeText: `${worldContext.graphWidth}x${worldContext.graphHeight}`,
    mapSizeFriendly: `${rn(worldContext.graphWidth * worldContext.distanceScale)}x${rn(worldContext.graphHeight * worldContext.distanceScale)} ${unit}`,
    meridianLength: rn(meridianInUnit / worldContext.distanceScale),
    meridianLengthFriendly: `${rn(meridianInUnit)} ${unit}`,
    meridianLengthEarth: meridian ? ` = ${rn(meridian / 200)}%🌏` : "",
    mapCoordinates: `${lat(worldContext.mapCoordinates.latN!)} ${Math.abs(rn(worldContext.mapCoordinates.lonW!))}°W; ${lat(worldContext.mapCoordinates.latS!)} ${rn(worldContext.mapCoordinates.lonE!)}°E`
  };
}

function toKilometer(v: number, unit: string): number {
  if (unit === "km") return v;
  if (unit === "mi") return v * 1.60934;
  if (unit === "lg") return v * 4.828;
  if (unit === "vr") return v * 1.0668;
  if (unit === "nmi") return v * 1.852;
  if (unit === "nlg") return v * 5.556;
  return 0;
}

function lat(latVal: number): string {
  return latVal > 0 ? `${Math.abs(rn(latVal))}°N` : `${Math.abs(rn(latVal))}°S`;
}
