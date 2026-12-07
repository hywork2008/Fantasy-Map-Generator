import { interpolateRgb, interpolateRgbBasis, scaleSequential } from "d3";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { worldContext } from "@/context/worldContext";
import { useDialogState } from "@/store/dialogState";
import { toHEX } from "@/utils";
import { drawHeights } from "@/utils/heightmapImage";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

export interface HeightmapSchemeConfig {
  [key: string]: unknown;
  initialStops: string[];
  onConfirm: (stops: string) => void;
}

const DIALOG_ID = "heightmapScheme";

export const HeightmapSchemeDialog: React.FC = () => {
  const config = useDialogState(s => s.dialogConfigs[DIALOG_ID]) as unknown as HeightmapSchemeConfig | undefined;
  const { t } = useTranslation();
  const [stops, setStops] = useState<string[]>([]);
  const previewRef = useRef<HTMLImageElement>(null);

  // Reset stops when config changes
  const configRef = useRef<HeightmapSchemeConfig | undefined>(undefined);
  if (config !== configRef.current) {
    configRef.current = config;
    if (config) setStops([...config.initialStops]);
  }

  // Update preview when stops change
  useEffect(() => {
    if (!config || stops.length === 0 || !previewRef.current) return;
    const scheme = scaleSequential(interpolateRgbBasis(stops));
    const src = drawHeights({
      heights: Array.from(worldContext.grid.cells.h),
      width: worldContext.grid.cellsX,
      height: worldContext.grid.cellsY,
      scheme,
      renderOcean: false
    });
    previewRef.current.src = src;
  }, [stops, config]);

  const handleColorChange = useCallback((idx: number, value: string) => {
    setStops(prev => {
      const next = [...prev];
      next[idx] = value;
      return next;
    });
  }, []);

  const handleRemoveStop = useCallback((idx: number) => {
    setStops(prev => prev.filter((_, i) => i !== idx));
  }, []);

  const handleAddStop = useCallback((idx: number) => {
    setStops(prev => {
      const next = [...prev];
      const mid = toHEX(interpolateRgb(prev[idx], prev[idx + 1])(0.5));
      next.splice(idx + 1, 0, mid);
      return next;
    });
  }, []);

  const handleConfirm = useCallback(() => {
    const joined = stops.join(",");
    config?.onConfirm(joined);
    closeDialog(DIALOG_ID);
  }, [config, stops]);

  const handleCancel = useCallback(() => closeDialog(DIALOG_ID), []);

  if (!config) return null;

  const gradient = `linear-gradient(to right, ${stops.join(",")})`;

  return (
    <Dialog
      isOpen={true}
      title={t("dialogs.heightmapScheme.title")}
      onClose={handleCancel}
      buttons={[
        { label: t("dialogs.heightmapScheme.create"), onClick: handleConfirm },
        { label: t("common.cancel"), onClick: handleCancel }
      ]}
    >
      <div>
        <i>{t("dialogs.heightmapScheme.help")}</i>
        <img ref={previewRef} alt={t("dialogs.heightmapScheme.preview")} className="d-block" />
        <div className="d-flex">
          {stops.map((stop, idx) => (
            <React.Fragment key={stop}>
              <input
                type="color"
                className="stop"
                value={stop}
                data-tip={t("dialogs.heightmapScheme.setColor")}
                onChange={e => handleColorChange(idx, e.target.value)}
              />
              {idx > 0 && idx < stops.length - 1 && (
                <button
                  type="button"
                  className="remove"
                  data-tip={t("dialogs.heightmapScheme.removeStop")}
                  onClick={() => handleRemoveStop(idx)}
                >
                  x
                </button>
              )}
              {idx < stops.length - 1 && (
                <button
                  type="button"
                  className="add"
                  data-tip={t("dialogs.heightmapScheme.addStop")}
                  onClick={() => handleAddStop(idx)}
                >
                  +
                </button>
              )}
            </React.Fragment>
          ))}
        </div>
        <div style={{ background: gradient }} />
      </div>
    </Dialog>
  );
};
