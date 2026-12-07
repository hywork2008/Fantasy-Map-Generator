import type React from "react";
import { useTranslation } from "react-i18next";
import { setStoredMapSetting } from "@/controllers/simulationSettings";
import { unitsEditorActions } from "@/controllers/units-editor";
import { useMapSetting, useMapValue } from "@/store/mapOptionsState";
import { useUnitsEditorState } from "@/store/unitsEditorState";
import { LockIconButton } from "@/ui/components/LockIconButton";
import { SliderInput } from "@/ui/components/SliderInput";
import { detectUnitSystem, type UnitSystemId, unitSystemPresets } from "@/utils/unitUtils";
import { Dialog } from "./Dialog";
import { closeDialog, openPrompt } from "./dialogService";

export const UnitsEditorDialog: React.FC = () => {
  const { t } = useTranslation();
  const { isOpen, rulerMode } = useUnitsEditorState();
  // The world scale is the map's (docs/plan/options-sections.md O3); the request follows only a locked
  // value (options-three-sections.md §6 2.).
  const distanceScale = useMapValue(world => world.distanceScale);
  const populationRate = useMapValue(world => world.populationRate);
  const urbanization = useMapValue(world => world.urbanization);
  const urbanDensity = useMapValue(world => world.urbanDensity);
  // Map values since docs/plan/options-three-sections.md K3 and K4: the next map takes the lock's value
  // or the default.
  const distanceUnit = useMapSetting("distanceUnit");
  const heightExponent = useMapSetting("heightExponent");
  const heightUnit = useMapSetting("heightUnit");
  const areaUnit = useMapSetting("areaUnit");
  const weightUnit = useMapSetting("weightUnit");
  const temperatureScale = useMapSetting("temperatureScale");

  const unitSystem = detectUnitSystem({ temperatureScale, distanceUnit, heightUnit, weightUnit });

  const handleUnitSystemChange = (value: string) => {
    if (value === "custom") return;
    unitsEditorActions.applyUnitSystemPreset(value as UnitSystemId);
  };

  const handleWeightUnitChange = (value: string) => {
    if (value === "custom_name") {
      openPrompt({
        message: t("messages.unitsEditorDialog.provideCustomNameWeight"),
        default: "",
        onConfirm: customValue => {
          const custom = String(customValue);
          setStoredMapSetting("weightUnit", custom);
          unitsEditorActions.changeWeightUnit(custom);
        }
      });
      return;
    }
    setStoredMapSetting("weightUnit", value);
    unitsEditorActions.changeWeightUnit(value);
  };

  const handleDistanceUnitChange = (value: string) => {
    if (value === "custom_name") {
      openPrompt({
        message: t("messages.unitsEditorDialog.provideCustomNameDistance"),
        default: "",
        onConfirm: customValue => {
          const custom = String(customValue);
          setStoredMapSetting("distanceUnit", custom);
          unitsEditorActions.changeDistanceUnit(custom);
        }
      });
      return;
    }
    setStoredMapSetting("distanceUnit", value);
    unitsEditorActions.changeDistanceUnit(value);
  };

  const handleHeightUnitChange = (value: string) => {
    if (value === "custom_name") {
      openPrompt({
        message: t("messages.unitsEditorDialog.provideCustomNameHeight"),
        default: "",
        onConfirm: customValue => {
          const custom = String(customValue);
          setStoredMapSetting("heightUnit", custom);
          unitsEditorActions.changeHeightUnit(custom);
        }
      });
      return;
    }
    setStoredMapSetting("heightUnit", value);
    unitsEditorActions.changeHeightUnit(value);
  };

  const isCustomDistance = !["mi", "km", "lg", "vr", "nmi", "nlg"].includes(distanceUnit);
  const isCustomHeight = !["ft", "m", "f"].includes(heightUnit);
  const isCustomWeight = !["kg", "lb"].includes(weightUnit);

  return (
    <Dialog isOpen={isOpen} title={t("dialogs.titles.unitsEditor")} onClose={() => closeDialog("unitsEditor")}>
      <div id="unitsEditorContainer">
        <div>
          <table id="unitsBody">
            <tbody>
              <tr data-tip={t("dialogs.unitsEditor.switchTemperatureDistanceAltitude")}>
                <th scope="row">
                  <label htmlFor="unitSystem">{t("dialogs.unitsEditor.unitSystem")}</label>
                </th>
                <td>
                  <select
                    id="unitSystem"
                    value={unitSystem}
                    onChange={e => handleUnitSystemChange(e.currentTarget.value)}
                  >
                    {unitSystemPresets.map(preset => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                    {unitSystem === "custom" && <option value="custom">{t("dialogs.unitsEditor.custom")}</option>}
                  </select>
                </td>
              </tr>
              <tr className="unitsHeader">
                <td colSpan={2}>
                  <span className="icon-map-signs" />
                  <span>{t("dialogs.unitsEditor.distance")}</span>
                </td>
              </tr>
              <tr data-tip={t("dialogs.unitsEditor.selectDistanceUnitProvide")}>
                <th scope="row">
                  <LockIconButton id="distanceUnit" value={distanceUnit} />
                  <label htmlFor="distanceUnitInput">{t("dialogs.unitsEditor.distanceUnit")}</label>
                </th>
                <td>
                  <select
                    id="distanceUnitInput"
                    value={distanceUnit}
                    onChange={e => handleDistanceUnitChange(e.currentTarget.value)}
                  >
                    <option value="mi">{t("dialogs.unitsEditor.mileMi")}</option>
                    <option value="km">{t("dialogs.unitsEditor.kilometerKm")}</option>
                    <option value="lg">{t("dialogs.unitsEditor.leagueLg")}</option>
                    <option value="vr">{t("dialogs.unitsEditor.verstaVr")}</option>
                    <option value="nmi">{t("dialogs.unitsEditor.nauticalMileNmi")}</option>
                    <option value="nlg">{t("dialogs.unitsEditor.nauticalLeagueNlg")}</option>
                    {isCustomDistance && <option value={distanceUnit}>{distanceUnit}</option>}
                    <option value="custom_name">{t("dialogs.unitsEditor.customName")}</option>
                  </select>
                </td>
              </tr>
              <tr data-tip={t("dialogs.unitsEditor.selectHowManyDistance")}>
                <th scope="row">
                  <LockIconButton id="distanceScale" />
                  <label htmlFor="distanceScaleInput">{t("dialogs.unitsEditor.n1MapPixel")}</label>
                </th>
                <td>
                  <SliderInput
                    id="distanceScaleInput"
                    min=".01"
                    max={20}
                    step=".1"
                    value={distanceScale}
                    onChange={value => {
                      const val = Number(value);
                      unitsEditorActions.changeDistanceScale(val);
                    }}
                  />
                </td>
              </tr>
              <tr data-tip={t("dialogs.unitsEditor.areaUnitNameType")}>
                <th scope="row">
                  <LockIconButton id="areaUnit" value={areaUnit} />
                  <label htmlFor="areaUnit">{t("dialogs.unitsEditor.areaUnit")}</label>
                </th>
                <td>
                  <input
                    id="areaUnit"
                    type="text"
                    value={areaUnit}
                    onChange={e => {
                      setStoredMapSetting("areaUnit", e.target.value);
                    }}
                  />
                </td>
              </tr>
              <tr className="unitsHeader">
                <td colSpan={2}>
                  <span className="icon-signal" />
                  <span>{t("dialogs.unitsEditor.altitude")}</span>
                </td>
              </tr>
              <tr data-tip={t("dialogs.unitsEditor.selectAltitudeUnitProvide")}>
                <th scope="row">
                  <LockIconButton id="heightUnit" value={heightUnit} />
                  <label htmlFor="heightUnit">{t("dialogs.unitsEditor.heightUnit")}</label>
                </th>
                <td>
                  <select
                    id="heightUnit"
                    value={heightUnit}
                    onChange={e => handleHeightUnitChange(e.currentTarget.value)}
                  >
                    <option value="ft">{t("dialogs.unitsEditor.feetFt")}</option>
                    <option value="m">{t("dialogs.unitsEditor.metersM")}</option>
                    <option value="f">{t("dialogs.unitsEditor.fathomsF")}</option>
                    {isCustomHeight && <option value={heightUnit}>{heightUnit}</option>}
                    <option value="custom_name">{t("dialogs.unitsEditor.customName")}</option>
                  </select>
                </td>
              </tr>
              <tr data-tip={t("dialogs.unitsEditor.setHeightExponentI")}>
                <th scope="row">
                  <LockIconButton id="heightExponent" value={String(heightExponent)} />
                  <label htmlFor="heightExponentInput">{t("dialogs.unitsEditor.exponent")}</label>
                </th>
                <td>
                  <SliderInput
                    id="heightExponentInput"
                    min="1.5"
                    max="2.2"
                    step=".01"
                    value={heightExponent}
                    onChange={value => {
                      setStoredMapSetting("heightExponent", Number(value));
                      unitsEditorActions.changeHeightExponent();
                    }}
                  />
                </td>
              </tr>
              <tr className="unitsHeader" data-tip={t("dialogs.unitsEditor.selectTemperatureScale")}>
                <td colSpan={2}>
                  <span className="icon-temperature-high" />
                  <span>{t("dialogs.unitsEditor.temperature")}</span>
                </td>
              </tr>
              <tr>
                <th scope="row">
                  <LockIconButton id="temperatureScale" value={temperatureScale} />
                  <label htmlFor="temperatureScale">{t("dialogs.unitsEditor.temperatureScale")}</label>
                </th>
                <td>
                  <select
                    id="temperatureScale"
                    value={temperatureScale}
                    onChange={e => {
                      setStoredMapSetting("temperatureScale", e.currentTarget.value);
                      unitsEditorActions.changeTemperatureScale();
                    }}
                  >
                    <option value="°C">{t("dialogs.unitsEditor.degreeCelsiusC")}</option>
                    <option value="°F">{t("dialogs.unitsEditor.degreeFahrenheitF")}</option>
                    <option value="K">{t("dialogs.unitsEditor.kelvinK")}</option>
                    <option value="°R">{t("dialogs.unitsEditor.degreeRankineR")}</option>
                    <option value="°De">{t("dialogs.unitsEditor.degreeDelisleDe")}</option>
                    <option value="°N">{t("dialogs.unitsEditor.degreeNewtonN")}</option>
                    <option value="°Ré">{t("dialogs.unitsEditor.degreeRAumurR")}</option>
                    <option value="°Rø">{t("dialogs.unitsEditor.degreeRMerR")}</option>
                  </select>
                </td>
              </tr>
              <tr className="unitsHeader" data-tip={t("dialogs.unitsEditor.selectWeightUnit")}>
                <td colSpan={2}>
                  <span className="icon-balance-scale" />
                  <span>{t("dialogs.unitsEditor.weight")}</span>
                </td>
              </tr>
              <tr data-tip={t("dialogs.unitsEditor.selectWeightUnitProvide")}>
                <th scope="row">
                  <LockIconButton id="weightUnit" value={weightUnit} />
                  <label htmlFor="weightUnit">{t("dialogs.unitsEditor.weightUnit")}</label>
                </th>
                <td>
                  <select
                    id="weightUnit"
                    value={weightUnit}
                    onChange={e => handleWeightUnitChange(e.currentTarget.value)}
                  >
                    <option value="kg">{t("dialogs.unitsEditor.kilogramKg")}</option>
                    <option value="lb">{t("dialogs.unitsEditor.poundLb")}</option>
                    {isCustomWeight && <option value={weightUnit}>{weightUnit}</option>}
                    <option value="custom_name">{t("dialogs.unitsEditor.customName")}</option>
                  </select>
                </td>
              </tr>
              <tr className="unitsHeader">
                <td colSpan={2}>
                  <span className="icon-male" />
                  <span>{t("dialogs.unitsEditor.population")}</span>
                </td>
              </tr>
              <tr data-tip={t("dialogs.unitsEditor.setHowManyPeople")}>
                <th scope="row">
                  <label htmlFor="populationRateInput">{t("dialogs.unitsEditor.n1PopulationPoint")}</label>
                </th>
                <td>
                  <SliderInput
                    id="populationRateInput"
                    min={10}
                    max={10000}
                    step={10}
                    value={populationRate}
                    onChange={value => {
                      const val = Number(value);
                      unitsEditorActions.changePopulationRate(val);
                    }}
                  />
                </td>
              </tr>
              <tr data-tip={t("dialogs.unitsEditor.setUrbanPopulationModifier")}>
                <th scope="row">
                  <label htmlFor="urbanizationInput">{t("dialogs.unitsEditor.urbanizationRate")}</label>
                </th>
                <td>
                  <SliderInput
                    id="urbanizationInput"
                    min=".01"
                    max={5}
                    step=".01"
                    value={urbanization}
                    onChange={value => {
                      const val = Number(value);
                      unitsEditorActions.changeUrbanizationRate(val);
                    }}
                  />
                </td>
              </tr>
              <tr data-tip={t("dialogs.unitsEditor.setUrbanDensityAverage")}>
                <th scope="row">
                  <label htmlFor="urbanDensityInput">{t("dialogs.unitsEditor.urbanDensity")}</label>
                </th>
                <td>
                  <SliderInput
                    id="urbanDensityInput"
                    min={1}
                    max={200}
                    step={1}
                    value={urbanDensity}
                    onChange={value => {
                      const val = Number(value);
                      unitsEditorActions.changeUrbanDensity(val);
                    }}
                  />
                </td>
              </tr>
            </tbody>
          </table>
          <div id="unitsFooter">
            <button
              type="button"
              data-tip={t("dialogs.unitsEditor.clickPlaceLinearMeasurer")}
              className="icon-ruler"
              onClick={unitsEditorActions.addRuler}
            />
            <button
              type="button"
              data-tip={t("dialogs.unitsEditor.dragMeasureCurveLength")}
              className={`icon-drafting-compass ${rulerMode === "opisometer" ? "pressed" : ""}`}
              onClick={unitsEditorActions.toggleOpisometerMode}
            />
            <button
              type="button"
              data-tip={t("dialogs.unitsEditor.dragMeasureCurveLength2")}
              className={rulerMode === "routeOpisometer" ? "pressed" : undefined}
              onClick={unitsEditorActions.toggleRouteOpisometerMode}
            >
              <svg width="0.88em" height="0.88em" aria-hidden="true">
                <use xlinkHref="#icon-route" />
              </svg>
            </button>
            <button
              type="button"
              data-tip={t("dialogs.unitsEditor.dragMeasurePolygonArea")}
              className={`icon-draw-polygon ${rulerMode === "planimeter" ? "pressed" : ""}`}
              onClick={unitsEditorActions.togglePlanimeterMode}
            />
            <button
              type="button"
              data-tip={t("dialogs.unitsEditor.removeAllRulersMap")}
              className="icon-trash"
              onClick={unitsEditorActions.removeAllRulers}
            />
            <button
              type="button"
              data-tip={t("dialogs.unitsEditor.restoreDefaultUnitsSettings")}
              className="icon-ccw"
              onClick={unitsEditorActions.restoreDefaultUnits}
            />
          </div>
        </div>
      </div>
    </Dialog>
  );
};
