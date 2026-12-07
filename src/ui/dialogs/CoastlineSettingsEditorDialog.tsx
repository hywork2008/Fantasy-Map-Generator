import type React from "react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { COAST_PRESETS, coastlineSettingsActions, SLIDER_DEFS } from "@/controllers/coastline-editor";
import { useCoastlineEditorState } from "@/store/coastlineEditorState";

export const CoastlineSettingsEditorContent: React.FC = () => {
  const { enabled, settings } = useCoastlineEditorState();
  const { t } = useTranslation();

  const roughnessCanvasRef = useRef<HTMLCanvasElement>(null);
  const shapePreviewCanvasRef = useRef<HTMLCanvasElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: trigger preview updates when settings change
  useEffect(() => {
    if (roughnessCanvasRef.current && shapePreviewCanvasRef.current) {
      coastlineSettingsActions.updatePreviews(roughnessCanvasRef.current, shapePreviewCanvasRef.current);
    }
  }, [enabled, settings]);

  return (
    <>
      <div className="d-flex">
        <label className="d-flex" data-tip={t("dialogs.coastlineSettings.enabledTip")}>
          <input
            type="checkbox"
            checked={enabled}
            onChange={e => coastlineSettingsActions.toggleEnabled(e.target.checked)}
          />
          <span
            style={{
              position: "relative",
              display: "inline-block",
              background: enabled ? "#33bb88" : "#bbb",
              cursor: "pointer"
            }}
          >
            <span style={{ position: "absolute", top: "2px", left: enabled ? "18px" : "2px" }}></span>
          </span>
        </label>
        <div className="d-flex">
          <span>{t("dialogs.coastlineSettings.preset")}</span>
          {Object.keys(COAST_PRESETS).map(name => (
            <button
              type="button"
              key={name}
              disabled={!enabled}
              onClick={() => coastlineSettingsActions.applyPreset(name)}
            >
              {t(`dialogs.coastlineSettings.presets.${name}`, { defaultValue: name })}
            </button>
          ))}
        </div>
      </div>
      <div style={{ opacity: enabled ? 1 : 0.4, pointerEvents: enabled ? "auto" : "none" }}>
        <table className="fmg-table fmg-property-table">
          <tbody>
            {SLIDER_DEFS.map(({ id, min, max, step, key }) => {
              const value = settings[key];
              return (
                <tr key={id} data-tip={t(`dialogs.coastlineSettings.sliders.${id}.tip`)}>
                  <td>{t(`dialogs.coastlineSettings.sliders.${id}.label`)}</td>
                  <td>
                    <input
                      type="range"
                      min={min}
                      max={max}
                      step={step}
                      value={value}
                      onChange={e => coastlineSettingsActions.changeSetting(key, Number(e.target.value))}
                    />
                  </td>
                  <td>
                    <span>{value}</span>
                  </td>
                  <td>
                    <button
                      type="button"
                      title={t("dialogs.coastlineSettings.reset")}
                      onClick={() => coastlineSettingsActions.resetSetting(key)}
                    >
                      ↺
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="d-flex">
        <div>
          <div>{t("dialogs.coastlineSettings.roughnessProfile")}</div>
          <canvas ref={roughnessCanvasRef} width="auto" height="100" className="d-block"></canvas>
        </div>
        <div>
          <div>{t("dialogs.coastlineSettings.shapePreview")}</div>
          <canvas ref={shapePreviewCanvasRef} width="100" height="100" className="d-block"></canvas>
        </div>
      </div>
    </>
  );
};
