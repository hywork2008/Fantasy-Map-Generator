import type React from "react";
import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { worldContext } from "@/context/worldContext";
import { applyChronicleImport, previewChronicleImport } from "@/controllers/chronicleImport";
import { chronicleText } from "@/generators/chronicleImport";
import { chronicleImportDialogStore, useChronicleImportDialogState } from "@/store/chronicleImportDialogState";
import { normalizeConflictAutonomy } from "@/utils/conflictAutonomy";
import { Dialog } from "./Dialog";

const close = () => chronicleImportDialogStore.getState().close();

/** Matches the states of a chronicle file with the map's and shows what would be imported. */
export const ChronicleImportDialog: React.FC = () => {
  const { t, i18n } = useTranslation();
  const scenario = useChronicleImportDialogState(s => s.scenario);
  const states = useChronicleImportDialogState(s => s.states);
  const report = useMemo(() => (scenario ? previewChronicleImport(scenario, states).report : null), [scenario, states]);

  // A new map has other states, so a choice made for the old one is void.
  useEffect(() => {
    document.addEventListener("fmg:generate-post-core", close);
    document.addEventListener("fmg:map-layers-reinitialized", close);
    return () => {
      document.removeEventListener("fmg:generate-post-core", close);
      document.removeEventListener("fmg:map-layers-reinitialized", close);
    };
  }, []);

  if (!scenario || !report) return null;

  const mapStates = (worldContext.pack.states ?? []).filter(state => state.i && !state.removed);

  return (
    <Dialog
      isOpen
      title={t("dialogs.titles.chronicleImport")}
      onClose={close}
      buttons={[
        {
          label: t("dialogs.chronicleImport.apply"),
          onClick: () => applyChronicleImport(scenario, states),
          disabled: !report.imported && !report.scheduled
        },
        { label: t("common.cancel"), onClick: close }
      ]}
    >
      <p>{t("dialogs.chronicleImport.matchStates")}</p>
      <table className="fmg-table">
        <tbody>
          {Object.entries(scenario.states).map(([key, place]) => (
            <tr key={key}>
              <td>
                <label htmlFor={`chronicleState-${key}`}>{chronicleText(place.name, i18n.language)}</label>
              </td>
              <td>
                <select
                  id={`chronicleState-${key}`}
                  value={states[key] ?? 0}
                  onChange={e => chronicleImportDialogStore.getState().setState(key, Number(e.target.value))}
                >
                  <option value={0}>{t("dialogs.chronicleImport.noState")}</option>
                  {mapStates.map(state => (
                    <option key={state.i} value={state.i}>
                      {state.fullName || state.name}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul data-testid="chronicleImportReport">
        <li>{t("dialogs.chronicleImport.imported", { count: report.imported })}</li>
        {report.scheduled > 0 && <li>{t("dialogs.chronicleImport.scheduled", { count: report.scheduled })}</li>}
        {report.withoutStates > 0 && (
          <li>{t("dialogs.chronicleImport.withoutStates", { count: report.withoutStates })}</li>
        )}
        {report.withoutTown > 0 && <li>{t("dialogs.chronicleImport.withoutTown", { count: report.withoutTown })}</li>}
      </ul>
      {report.scheduled > 0 && <p>{t("dialogs.chronicleImport.scheduledHelp")}</p>}
      {report.scheduled > 0 && normalizeConflictAutonomy(worldContext.options.conflictAutonomy) === "autonomous" && (
        <p>{t("dialogs.chronicleImport.autonomousWars")}</p>
      )}
    </Dialog>
  );
};
