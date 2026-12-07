import type React from "react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ThreeDRenderer } from "@/renderers/three-d-renderer";
import { useDialogState } from "@/store/dialogState";
import { use3DOptionsStore } from "@/store/options3dStore";
import { Dialog } from "./Dialog";
import { closeDialog, openDialog } from "./dialogService";

export const Options3dDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has("options3d"));
  const options = use3DOptionsStore();
  const [isGlobe, setIsGlobe] = useState(false);
  const [timeOfDay, setTimeOfDay] = useState("custom");
  const [isErosionBuilding, setIsErosionBuilding] = useState(() => ThreeDRenderer.isErosionBuildPending());

  useEffect(() => {
    const syncErosionBuildState = (event: Event): void => {
      if (event instanceof CustomEvent && typeof event.detail === "boolean") setIsErosionBuilding(event.detail);
      else setIsErosionBuilding(ThreeDRenderer.isErosionBuildPending());
    };
    document.addEventListener("fmg:3d-erosion-build-state", syncErosionBuildState);
    syncErosionBuildState(new Event("fmg:3d-erosion-build-state"));
    return () => document.removeEventListener("fmg:3d-erosion-build-state", syncErosionBuildState);
  }, []);

  useEffect(() => {
    if (isOpen) {
      const canvas = document.getElementById("canvas3d");
      setIsGlobe(canvas?.dataset.type === "viewGlobe");

      // Calculate time of day preset
      const { sun, sunColor, lightness } = ThreeDRenderer.options;
      let matchingPreset = "custom";
      for (const [name, preset] of Object.entries(ThreeDRenderer.timeOfDayPresets)) {
        if (
          preset.sun.x === sun.x &&
          preset.sun.y === sun.y &&
          preset.sun.z === sun.z &&
          preset.sunColor === sunColor &&
          Math.abs(preset.lightness - lightness) < 0.05
        ) {
          matchingPreset = name;
          break;
        }
      }
      setTimeOfDay(matchingPreset);
    }
  }, [isOpen]);

  const handleChange = (key: string, value: unknown, action: () => void) => {
    action();
    options.updateValue(key, value);
    if (key === "sunX" || key === "sunY" || key === "sunColor" || key === "lightness") {
      setTimeOfDay("custom");
    }
  };

  return (
    <Dialog isOpen={isOpen} title={t("dialogs.titles.options3d")} onClose={() => closeDialog("options3d")}>
      <div id="options3dContainer">
        <div>
          <div style={{ display: isGlobe ? "none" : "block" }}>
            <div data-tip={t("dialogs.options3d.setMapRotationSpeed")}>
              <div>{t("dialogs.options3d.rotation")}</div>
              <input
                type="range"
                min={0}
                max={10}
                step=".1"
                value={options.rotateMesh}
                onChange={e =>
                  handleChange("rotateMesh", +e.target.value, () => ThreeDRenderer.setRotation(+e.target.value))
                }
              />
              <input
                type="number"
                min={0}
                max={10}
                step=".1"
                value={options.rotateMesh}
                onChange={e =>
                  handleChange("rotateMesh", +e.target.value, () => ThreeDRenderer.setRotation(+e.target.value))
                }
              />
            </div>
            <div data-tip={t("dialogs.options3d.setHeightScale")}>
              <div>{t("dialogs.options3d.heightScale")}</div>
              <input
                type="range"
                min={0}
                max={100}
                value={options.scale}
                onChange={e => handleChange("scale", +e.target.value, () => ThreeDRenderer.setScale(+e.target.value))}
              />
              <input
                type="number"
                min={0}
                max={1000}
                value={options.scale}
                onChange={e => handleChange("scale", +e.target.value, () => ThreeDRenderer.setScale(+e.target.value))}
              />
            </div>
            <div data-tip={t("dialogs.options3d.setSceneLightness")}>
              <div>{t("dialogs.options3d.lightness")}</div>
              <input
                type="range"
                min={0}
                max={100}
                value={options.lightness}
                onChange={e =>
                  handleChange("lightness", +e.target.value, () => ThreeDRenderer.setLightness(+e.target.value / 100))
                }
              />
              <input
                type="number"
                min={0}
                max={500}
                value={options.lightness}
                onChange={e =>
                  handleChange("lightness", +e.target.value, () => ThreeDRenderer.setLightness(+e.target.value / 100))
                }
              />
            </div>
            <div data-tip={t("dialogs.options3d.setMeshTextureResolution")}>
              <div>{t("dialogs.options3d.textureResolution")}</div>
              <select
                value={options.resolutionScale}
                onChange={e =>
                  handleChange("resolutionScale", +e.target.value, () =>
                    ThreeDRenderer.setResolutionScale(+e.target.value)
                  )
                }
              >
                <option value={512}>512x512px</option>
                <option value={1024}>1024x1024px</option>
                <option value={2048}>2048x2048px</option>
                <option value={4096}>4096x4096px</option>
                <option value={8192}>8192x8192px</option>
              </select>
            </div>
            <div data-tip={t("dialogs.options3d.quickPresetLightingDifferent")}>
              <label htmlFor="timeOfDay">{t("dialogs.options3d.timeDay")}</label>
              <select
                id="timeOfDay"
                value={timeOfDay}
                onChange={e => {
                  const presetName = e.target.value;
                  setTimeOfDay(presetName);
                  if (presetName !== "custom") {
                    ThreeDRenderer.setTimeOfDay(presetName);
                    options.syncFromThreeDRenderer(ThreeDRenderer.options);
                  }
                }}
              >
                <option value="custom">{t("dialogs.options3d.custom")}</option>
                <option value="dawn">{t("dialogs.options3d.dawn")}</option>
                <option value="noon">{t("dialogs.options3d.noon")}</option>
                <option value="evening">{t("dialogs.options3d.evening")}</option>
                <option value="night">{t("dialogs.options3d.night")}</option>
              </select>
            </div>
            <div data-tip={t("dialogs.options3d.setSunPositionX")}>
              <span>{t("dialogs.options3d.sunPositionColor")}</span>
              <div className="d-flex">
                <input
                  type="number"
                  min={-2500}
                  max={2500}
                  step={100}
                  value={options.sunX}
                  onChange={e =>
                    handleChange("sunX", +e.target.value, () =>
                      ThreeDRenderer.setSun(+e.target.value, options.sunY, ThreeDRenderer.options.sun.z)
                    )
                  }
                />
                <input
                  type="number"
                  min={0}
                  max={5000}
                  step={100}
                  value={options.sunY}
                  onChange={e =>
                    handleChange("sunY", +e.target.value, () =>
                      ThreeDRenderer.setSun(options.sunX, +e.target.value, ThreeDRenderer.options.sun.z)
                    )
                  }
                />
                <input
                  type="color"
                  value={options.sunColor}
                  onChange={e =>
                    handleChange("sunColor", e.target.value, () => ThreeDRenderer.setSunColor(e.target.value))
                  }
                />
              </div>
            </div>
            <div data-tip={t("dialogs.options3d.toggle3dLabels")}>
              <input
                id="options3dMeshLabels3d"
                className="checkbox"
                type="checkbox"
                checked={Boolean(options.labels3d)}
                onChange={() => handleChange("labels3d", options.labels3d ? 0 : 1, () => ThreeDRenderer.toggleLabels())}
              />
              <label htmlFor="options3dMeshLabels3d" className="checkbox-label">
                <i>{t("dialogs.options3d.show3dLabels")}</i>
              </label>
            </div>
            <div data-tip={t("dialogs.options3d.hideTerrainPopulationLights")}>
              <input
                id="options3dNightscape"
                className="checkbox"
                type="checkbox"
                checked={options.sceneOnly}
                onChange={() => handleChange("sceneOnly", !options.sceneOnly, () => ThreeDRenderer.toggleNightscape())}
              />
              <label htmlFor="options3dNightscape" className="checkbox-label">
                <i>{t("dialogs.options3d.nightscapeCityLightsBeam")}</i>
              </label>
            </div>
            {options.sceneOnly && (
              <>
                <div data-tip={t("dialogs.options3d.turnSharedCameraAligned")}>
                  <input
                    id="options3dNightscapeBeam"
                    className="checkbox"
                    type="checkbox"
                    checked={options.nightscapeBeamEnabled}
                    onChange={() =>
                      handleChange("nightscapeBeamEnabled", !options.nightscapeBeamEnabled, () =>
                        ThreeDRenderer.setNightscapeBeamEnabled(!options.nightscapeBeamEnabled)
                      )
                    }
                  />
                  <label htmlFor="options3dNightscapeBeam" className="checkbox-label">
                    <i>{t("dialogs.options3d.enableNightscapeBeam")}</i>
                  </label>
                </div>
                <div
                  data-tip={t("dialogs.options3d.reverseSharedBeamBetween")}
                  style={{ opacity: options.nightscapeBeamEnabled ? 1 : 0.5 }}
                >
                  <input
                    id="options3dNightscapeBeamFlip"
                    className="checkbox"
                    type="checkbox"
                    disabled={!options.nightscapeBeamEnabled}
                    checked={options.nightscapeBeamReversed}
                    onChange={() =>
                      handleChange("nightscapeBeamReversed", !options.nightscapeBeamReversed, () =>
                        ThreeDRenderer.setNightscapeBeamReversed(!options.nightscapeBeamReversed)
                      )
                    }
                  />
                  <label htmlFor="options3dNightscapeBeamFlip" className="checkbox-label">
                    <i>{t("dialogs.options3d.flipBeamNearFar")}</i>
                  </label>
                </div>
                <div data-tip={t("dialogs.options3d.renderFloatingRoutesThin")}>
                  <input
                    id="options3dNightscapeRoutes"
                    className="checkbox"
                    type="checkbox"
                    checked={options.nightscapeRouteGlowEnabled}
                    onChange={() =>
                      handleChange("nightscapeRouteGlowEnabled", !options.nightscapeRouteGlowEnabled, () =>
                        ThreeDRenderer.setNightscapeRouteGlowEnabled(!options.nightscapeRouteGlowEnabled)
                      )
                    }
                  />
                  <label htmlFor="options3dNightscapeRoutes" className="checkbox-label">
                    <i>{t("dialogs.options3d.showGlowingRoutes")}</i>
                  </label>
                </div>
              </>
            )}
            <div data-tip={t("dialogs.options3d.toggleSkyMode")}>
              <input
                id="options3dMeshSkyMode"
                className="checkbox"
                type="checkbox"
                checked={options.extendedWater}
                onChange={() => handleChange("extendedWater", !options.extendedWater, () => ThreeDRenderer.toggleSky())}
              />
              <label htmlFor="options3dMeshSkyMode" className="checkbox-label">
                <i>{t("dialogs.options3d.showSkyExtendWater")}</i>
              </label>
            </div>
            <div
              data-tip={t("dialogs.options3d.increasesPolygonCountSmooth")}
              style={{ opacity: options.erosion ? 0.5 : 1 }}
            >
              <input
                id="options3dSubdivide"
                className="checkbox"
                type="checkbox"
                disabled={options.erosion}
                checked={Boolean(options.subdivide)}
                onChange={() =>
                  handleChange("subdivide", options.subdivide ? 0 : 1, () => ThreeDRenderer.toggle3dSubdivision())
                }
              />
              <label htmlFor="options3dSubdivide" className="checkbox-label">
                <i>
                  {t("dialogs.options3d.smoothGeometry")} <small>{t("dialogs.options3d.slow")}</small>
                </i>
              </label>
            </div>
            <div data-tip={t("dialogs.options3d.textureTerrainSatelliteImage")}>
              <input
                id="options3dSatellite"
                className="checkbox"
                type="checkbox"
                checked={options.satellite}
                onChange={() => handleChange("satellite", !options.satellite, () => ThreeDRenderer.toggleSatellite())}
              />
              <label htmlFor="options3dSatellite" className="checkbox-label">
                <i>{t("dialogs.options3d.satelliteTexture")}</i>
              </label>
            </div>
            <div data-tip={t("dialogs.options3d.bakeProceduralErosionDetail")}>
              <input
                id="options3dErosion"
                className="checkbox"
                type="checkbox"
                disabled={isErosionBuilding}
                checked={options.erosion}
                onChange={() => handleChange("erosion", !options.erosion, () => ThreeDRenderer.toggleErosion())}
              />
              <label htmlFor="options3dErosion" className="checkbox-label">
                <i>{t("dialogs.options3d.erodeTerrain")}</i>
              </label>
              {isErosionBuilding && (
                <span id="options3dErosionStatus" role="status" aria-live="polite">
                  {t("dialogs.options3d.applyingErosion")}
                </span>
              )}
            </div>

            <div style={{ display: options.erosion ? "block" : "none" }}>
              <div data-tip={t("dialogs.options3d.setErodedMeshDetail")}>
                <div>{t("dialogs.options3d.meshDetail")}</div>
                <select
                  disabled={isErosionBuilding}
                  value={options.erosionDetail}
                  onChange={e =>
                    handleChange("erosionDetail", +e.target.value, () =>
                      ThreeDRenderer.setErosionDetail(+e.target.value)
                    )
                  }
                >
                  <option value="256">256</option>
                  <option value="512">512</option>
                  <option value="1024">1024</option>
                  <option value="2048">{t("dialogs.options3d.n2048Slow")}</option>
                </select>
              </div>

              <div data-tip={t("dialogs.options3d.setStrengthErosionGullies")}>
                <div>{t("dialogs.options3d.gullyStrength")}</div>
                <input
                  type="range"
                  disabled={isErosionBuilding}
                  min={0}
                  max={100}
                  value={options.erosionStrength}
                  onChange={e =>
                    handleChange("erosionStrength", +e.target.value, () =>
                      ThreeDRenderer.setErosionStrength(+e.target.value)
                    )
                  }
                />
                <input
                  type="number"
                  disabled={isErosionBuilding}
                  min={0}
                  max={100}
                  value={options.erosionStrength}
                  onChange={e =>
                    handleChange("erosionStrength", +e.target.value, () =>
                      ThreeDRenderer.setErosionStrength(+e.target.value)
                    )
                  }
                />
              </div>

              <div data-tip={t("dialogs.options3d.setHowDeepValleys")}>
                <div>{t("dialogs.options3d.riverValleys")}</div>
                <input
                  type="range"
                  disabled={isErosionBuilding}
                  min={0}
                  max={100}
                  value={options.erosionRiverDepth}
                  onChange={e =>
                    handleChange("erosionRiverDepth", +e.target.value, () =>
                      ThreeDRenderer.setErosionRiverDepth(+e.target.value)
                    )
                  }
                />
                <input
                  type="number"
                  disabled={isErosionBuilding}
                  min={0}
                  max={100}
                  value={options.erosionRiverDepth}
                  onChange={e =>
                    handleChange("erosionRiverDepth", +e.target.value, () =>
                      ThreeDRenderer.setErosionRiverDepth(+e.target.value)
                    )
                  }
                />
              </div>

              <div data-tip={t("dialogs.options3d.setNumberErosionDetail")}>
                <div>{t("dialogs.options3d.detailOctaves")}</div>
                <select
                  disabled={isErosionBuilding}
                  value={options.erosionOctaves}
                  onChange={e =>
                    handleChange("erosionOctaves", +e.target.value, () =>
                      ThreeDRenderer.setErosionOctaves(+e.target.value)
                    )
                  }
                >
                  <option value="1">1</option>
                  <option value="2">2</option>
                  <option value="3">3</option>
                  <option value="4">4</option>
                </select>
              </div>
            </div>
            <div data-tip={t("dialogs.options3d.toggleWireframeMode")}>
              <input
                id="options3dMeshWireframeMode"
                className="checkbox"
                type="checkbox"
                onChange={() => ThreeDRenderer.toggleWireframe()}
              />
              <label htmlFor="options3dMeshWireframeMode" className="checkbox-label">
                <i>{t("dialogs.options3d.showWireframe")}</i>
              </label>
            </div>
            <div
              data-tip={t("dialogs.options3d.setSkyWaterColor")}
              style={{ display: options.extendedWater ? "block" : "none" }}
            >
              <span>{t("dialogs.options3d.sky")}</span>
              <input
                type="color"
                value={options.skyColor}
                onChange={e =>
                  handleChange("skyColor", e.target.value, () =>
                    ThreeDRenderer.setColors(e.target.value, options.waterColor)
                  )
                }
              />
              <span>{t("dialogs.options3d.water")}</span>
              <input
                type="color"
                value={options.waterColor}
                onChange={e =>
                  handleChange("waterColor", e.target.value, () =>
                    ThreeDRenderer.setColors(options.skyColor, e.target.value)
                  )
                }
              />
            </div>
          </div>
          <div style={{ display: isGlobe ? "block" : "none" }}>
            <div data-tip={t("dialogs.options3d.setGlobeRotationSpeed")}>
              <div>{t("dialogs.options3d.rotation")}</div>
              <input
                type="range"
                min={0}
                max={10}
                step=".1"
                value={options.rotateGlobe}
                onChange={e =>
                  handleChange("rotateGlobe", +e.target.value, () => ThreeDRenderer.setRotation(+e.target.value))
                }
              />
              <input
                type="number"
                min={0}
                max={10}
                step=".1"
                value={options.rotateGlobe}
                onChange={e =>
                  handleChange("rotateGlobe", +e.target.value, () => ThreeDRenderer.setRotation(+e.target.value))
                }
              />
            </div>
            <div data-tip={t("dialogs.options3d.setGlobeTextureResolution")}>
              <div>{t("dialogs.options3d.textureResolution")}</div>
              <select
                value={options.resolution}
                onChange={e =>
                  handleChange("resolution", +e.target.value, () => ThreeDRenderer.setResolution(+e.target.value))
                }
              >
                <option value="0.5">0.5x</option>
                <option value={1}>1x</option>
                <option value={2}>2x</option>
                <option value={4}>4x</option>
                <option value={8}>8x</option>
              </select>
            </div>
            <div data-tip={t("dialogs.options3d.equirectangularProjectionUsedDistortion")}>
              {t("dialogs.options3d.equirectangularProjectionUsed")}
            </div>
          </div>
          <div id="options3dFooter">
            <button
              type="button"
              data-tip={t("dialogs.options3d.updateScene")}
              className="icon-cw"
              onClick={() => ThreeDRenderer.update()}
            />
            <button
              type="button"
              data-tip={t("dialogs.options3d.configureWorldMapSize")}
              className="icon-globe"
              onClick={() => {
                closeDialog("options3d");
                openDialog("worldConfigurator");
              }}
            />
            <button
              type="button"
              data-tip={t("dialogs.options3d.saveScreenshot3dScene")}
              className="icon-button-screenshot"
              onClick={() => ThreeDRenderer.saveScreenshot()}
            />
            <button
              type="button"
              data-tip={t("dialogs.options3d.saveObjFile3d")}
              className="icon-download"
              onClick={() => ThreeDRenderer.saveOBJ()}
            />
          </div>
        </div>
      </div>
    </Dialog>
  );
};
