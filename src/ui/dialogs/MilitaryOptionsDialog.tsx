import type React from "react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getWorldState } from "@/actions";
import { appServices } from "@/context/appServices";
import { viewContext } from "@/context/viewContext";
import { worldContext } from "@/context/worldContext";
import { selectIcon } from "@/controllers/editors";
import { setStoredMapSetting } from "@/controllers/simulationSettings";
import { Military } from "@/generators/military-generator";
import { getBiomeNameLabel } from "@/i18n/generatedNames";
import { tip } from "@/services/tooltipService";
import { generationRequestStore } from "@/state/generationRequestStore";
import { writeStoredOption } from "@/state/optionLocks";
import { useDialogState } from "@/store/dialogState";
import { editMapOptions, useMapSetting } from "@/store/mapOptionsState";
import { useMilitaryOverviewState } from "@/store/militaryOverviewState";
import type { MilitaryUnit } from "@/types/models";
import { IconButton } from "@/ui/components/IconButton";
import { LockIconButton } from "@/ui/components/LockIconButton";
import { sanitizeId } from "@/utils";
import { isGunpowderEraEnabled, isGunpowderEraMilitaryUnit } from "@/utils/gunpowderEra";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";
import type { SelectionItem } from "./SelectionDialog";
import { SelectionDialog } from "./SelectionDialog";

type MilitaryUnitConfig = MilitaryUnit & {
  biomes?: number[];
  states?: number[];
  cultures?: number[];
  religions?: number[];
};

const unitTypes = ["melee", "ranged", "mounted", "machinery", "naval", "armored", "aviation", "magical"];

function getLimitText(attr: number[] | undefined): string {
  return attr?.length ? "dialogs.militaryOptions.limitSome" : "dialogs.militaryOptions.limitAll";
}

function getLimitTip(attr: number[] | undefined, data: SelectionItem[]): string {
  if (!attr?.length) return "";
  return attr.map(idx => data?.[idx]?.name || "").join(", ");
}

type SelectionDialogState = {
  title: string;
  byLabel: string;
  items: SelectionItem[];
  initial: number[] | undefined;
  onApply: (selected: number[] | undefined) => void;
} | null;

export const MilitaryOptionsDialog: React.FC = () => {
  const isOpen = useDialogState(state => state.openDialogs.has("militaryOptions"));
  const { t } = useTranslation();
  const militaryHierarchy = useMapSetting("militaryHierarchy");
  const [units, setUnits] = useState<MilitaryUnitConfig[]>([]);
  const [gunpowderEraEnabled, setGunpowderEraEnabled] = useState(true);
  const [selectionDialog, setSelectionDialog] = useState<SelectionDialogState>(null);

  useEffect(() => {
    if (isOpen) {
      setUnits([...(worldContext.options?.military || [])]);
      setGunpowderEraEnabled(isGunpowderEraEnabled(worldContext.options));
    }
  }, [isOpen]);

  const updateUnit = (index: number, key: keyof MilitaryUnitConfig, value: unknown) => {
    setUnits(prev => {
      const next = [...prev];
      next[index] = { ...next[index], [key]: value };
      return next;
    });
  };

  const removeUnit = (index: number) => {
    setUnits(prev => prev.filter((_, i) => i !== index));
  };

  const addUnit = () => {
    setUnits(prev => [
      ...prev,
      {
        icon: "🛡️",
        name: `custom${prev.length}`,
        rural: 0,
        urban: 0,
        crew: 1,
        power: 1,
        type: "melee",
        separate: 0
      }
    ]);
  };

  const restoreDefaults = () => {
    setUnits(Military.getDefaultOptions());
  };

  const applyMilitaryOptions = () => {
    const names = units.map(u => sanitizeId(u.name));
    if (new Set(names).size !== names.length) {
      tip(t("dialogs.militaryOptions.uniqueNames"), false, "error");
      return;
    }

    const updatedUnits = units.map(unit =>
      !gunpowderEraEnabled && isGunpowderEraMilitaryUnit(unit) ? { ...unit, enabled: false } : unit
    );
    editMapOptions({ options: { military: updatedUnits, gunpowderEraEnabled } });
    generationRequestStore.getState().setRequest("gunpowderEraEnabled", gunpowderEraEnabled);
    writeStoredOption("military", JSON.stringify(updatedUnits));
    writeStoredOption("gunpowderEraEnabled", String(gunpowderEraEnabled));
    Military.generate(worldContext, viewContext, appServices, getWorldState());
    document.dispatchEvent(new CustomEvent("fmg:refresh-military"));
    document.dispatchEvent(new CustomEvent("fmg:gunpowder-era-changed"));
    useMilitaryOverviewState.getState().refresh();
    closeDialog("militaryOptions");
  };

  return (
    <>
      <Dialog isOpen={isOpen} title={t("dialogs.militaryOptions.title")} onClose={() => closeDialog("militaryOptions")}>
        <div id="militaryOptionsContainer">
          <div>
            <div style={{ marginBottom: "10px" }}>
              <LockIconButton id="militaryHierarchy" value={militaryHierarchy} />
              <label htmlFor="militaryHierarchyMode" data-tip={t("dialogs.militaryOptions.hierarchyTip")}>
                {t("dialogs.militaryOptions.hierarchy")}{" "}
              </label>
              <select
                id="militaryHierarchyMode"
                value={militaryHierarchy}
                onChange={e => setStoredMapSetting("militaryHierarchy", e.target.value as "simple" | "dynamic")}
              >
                <option value="simple">{t("dialogs.militaryOptions.hierarchySimple")}</option>
                <option value="dynamic">{t("dialogs.militaryOptions.hierarchyDynamic")}</option>
              </select>
            </div>
            <div style={{ marginBottom: "10px" }}>
              <label htmlFor="gunpowderEraEnabled" data-tip={t("dialogs.militaryOptions.gunpowderTip")}>
                <input
                  id="gunpowderEraEnabled"
                  type="checkbox"
                  checked={gunpowderEraEnabled}
                  onChange={event => setGunpowderEraEnabled(event.target.checked)}
                />{" "}
                {t("dialogs.militaryOptions.gunpowder")}
              </label>
            </div>
            <div className="table">
              <table id="militaryOptionsTable">
                <thead>
                  <tr>
                    <th data-tip={t("dialogs.militaryOptions.columns.enabledTip")}>
                      {t("dialogs.militaryOptions.columns.enabled")}
                    </th>
                    <th data-tip={t("dialogs.militaryOptions.columns.iconTip")}>
                      {t("dialogs.militaryOptions.columns.icon")}
                    </th>
                    <th data-tip={t("dialogs.militaryOptions.columns.nameTip")}>
                      {t("dialogs.militaryOptions.columns.name")}
                    </th>
                    <th data-tip={t("dialogs.militaryOptions.columns.biomesTip")}>
                      {t("dialogs.militaryOptions.columns.biomes")}
                    </th>
                    <th data-tip={t("dialogs.militaryOptions.columns.statesTip")}>
                      {t("dialogs.militaryOptions.columns.states")}
                    </th>
                    <th data-tip={t("dialogs.militaryOptions.columns.culturesTip")}>
                      {t("dialogs.militaryOptions.columns.cultures")}
                    </th>
                    <th data-tip={t("dialogs.militaryOptions.columns.religionsTip")}>
                      {t("dialogs.militaryOptions.columns.religions")}
                    </th>
                    <th data-tip={t("dialogs.militaryOptions.columns.ruralTip")}>
                      {t("dialogs.militaryOptions.columns.rural")}
                    </th>
                    <th data-tip={t("dialogs.militaryOptions.columns.urbanTip")}>
                      {t("dialogs.militaryOptions.columns.urban")}
                    </th>
                    <th data-tip={t("dialogs.militaryOptions.columns.crewTip")}>
                      {t("dialogs.militaryOptions.columns.crew")}
                    </th>
                    <th data-tip={t("dialogs.militaryOptions.columns.powerTip")}>
                      {t("dialogs.militaryOptions.columns.power")}
                    </th>
                    <th data-tip={t("dialogs.militaryOptions.columns.typeTip")}>
                      {t("dialogs.militaryOptions.columns.type")}
                    </th>
                    <th data-tip={t("dialogs.militaryOptions.columns.separateTip")}>
                      {t("dialogs.militaryOptions.columns.separate")}
                    </th>
                    <th data-tip={t("dialogs.militaryOptions.columns.removeTip")}></th>
                  </tr>
                </thead>
                <tbody>
                  {units.map((unit, index) => {
                    if (!gunpowderEraEnabled && isGunpowderEraMilitaryUnit(unit)) return null;
                    const {
                      name,
                      icon,
                      rural,
                      urban,
                      crew,
                      power,
                      type,
                      separate,
                      biomes,
                      states,
                      cultures,
                      religions
                    } = unit;
                    const enabled = unit.enabled !== false;

                    return (
                      // biome-ignore lint/suspicious/noArrayIndexKey: military units order is static during rendering unless deleted
                      <tr key={index} style={{ opacity: enabled ? 1 : 0.5 }}>
                        <td>
                          <label
                            style={{ position: "relative", display: "inline-block", width: "32px", height: "18px" }}
                            title={
                              enabled
                                ? t("dialogs.militaryOptions.disableUnit")
                                : t("dialogs.militaryOptions.enableUnit")
                            }
                          >
                            <input
                              type="checkbox"
                              checked={enabled}
                              onChange={e => updateUnit(index, "enabled", e.target.checked)}
                              style={{
                                position: "absolute",
                                inset: 0,
                                opacity: 0,
                                margin: 0,
                                cursor: "pointer"
                              }}
                            />
                            <span
                              style={{
                                position: "absolute",
                                inset: 0,
                                background: enabled ? "#4a9e4a" : "#aaa",
                                borderRadius: "9px",
                                transition: "background 0.15s",
                                pointerEvents: "none"
                              }}
                            />
                            <span
                              style={{
                                position: "absolute",
                                top: "2px",
                                left: enabled ? "16px" : "2px",
                                width: "14px",
                                height: "14px",
                                borderRadius: "50%",
                                background: "#fff",
                                transition: "left 0.15s",
                                pointerEvents: "none"
                              }}
                            />
                          </label>
                        </td>
                        <td>
                          <button
                            type="button"
                            data-tip={t("dialogs.militaryOptions.iconTip")}
                            onClick={() => {
                              selectIcon(icon || "🛡️", (val: string) => updateUnit(index, "icon", val));
                            }}
                          >
                            {icon?.startsWith("http") || icon?.startsWith("data:image") ? (
                              <img src={icon} alt="" />
                            ) : (
                              icon || ""
                            )}
                          </button>
                        </td>
                        <td>
                          <input
                            data-tip={t("dialogs.militaryOptions.nameTip")}
                            value={name}
                            onChange={e => updateUnit(index, "name", e.target.value)}
                          />
                          {unit.requiresTechnology && (
                            // docs/plan/military-era-progression.md §3.2 / §5 Phase 2 — a per-State
                            // technology gate has no other visible sign in this table (biomes/
                            // states/cultures/religions are all explicit columns; the technology
                            // gate isn't, since only a handful of units use it so far). Without
                            // this, a unit that never shows up in a generated map looks silently
                            // broken rather than "not unlocked yet for any State".
                            <span
                              style={{ marginLeft: "4px", cursor: "help", opacity: 0.8 }}
                              title={t("dialogs.militaryOptions.requiresTechnology", {
                                technology: unit.requiresTechnology.id,
                                minimum: unit.requiresTechnology.minimum
                              })}
                            >
                              🔬
                            </span>
                          )}
                          {unit.obsoletes && (
                            <span
                              style={{ marginLeft: "4px", cursor: "help", opacity: 0.8 }}
                              title={t("dialogs.militaryOptions.obsoletes", {
                                units: (Array.isArray(unit.obsoletes) ? unit.obsoletes : [unit.obsoletes])
                                  .map(target => `"${target}"`)
                                  .join(", ")
                              })}
                            >
                              ↩️
                            </span>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            data-tip={t("dialogs.militaryOptions.columns.biomesTip")}
                            title={getLimitTip(
                              biomes,
                              Array.from({ length: worldContext.biomesData.i.length }, (_, idx) => ({
                                i: idx,
                                name: getBiomeNameLabel(worldContext.biomesData.name[idx])
                              }))
                            )}
                            onClick={() => {
                              const bData = worldContext.biomesData;
                              const biomesData = Array.from({ length: bData.i.length }, (_, idx) => ({
                                i: idx,
                                name: bData.name[idx],
                                color: bData.color[idx]
                              }));
                              setSelectionDialog({
                                title: t("dialogs.militaryOptions.limitUnit"),
                                byLabel: t("dialogs.selection.targets.biomes"),
                                items: biomesData,
                                initial: biomes,
                                onApply: val => updateUnit(index, "biomes", val)
                              });
                            }}
                          >
                            {t(getLimitText(biomes))}
                          </button>
                        </td>
                        <td>
                          <button
                            type="button"
                            data-tip={t("dialogs.militaryOptions.columns.statesTip")}
                            title={getLimitTip(states, worldContext.pack?.states || [])}
                            onClick={() =>
                              setSelectionDialog({
                                title: t("dialogs.militaryOptions.limitUnit"),
                                byLabel: t("dialogs.selection.targets.states"),
                                items: worldContext.pack?.states || [],
                                initial: states,
                                onApply: val => updateUnit(index, "states", val)
                              })
                            }
                          >
                            {t(getLimitText(states))}
                          </button>
                        </td>
                        <td>
                          <button
                            type="button"
                            data-tip={t("dialogs.militaryOptions.columns.culturesTip")}
                            title={getLimitTip(cultures, worldContext.pack?.cultures || [])}
                            onClick={() =>
                              setSelectionDialog({
                                title: t("dialogs.militaryOptions.limitUnit"),
                                byLabel: t("dialogs.selection.targets.cultures"),
                                items: worldContext.pack?.cultures || [],
                                initial: cultures,
                                onApply: val => updateUnit(index, "cultures", val)
                              })
                            }
                          >
                            {t(getLimitText(cultures))}
                          </button>
                        </td>
                        <td>
                          <button
                            type="button"
                            data-tip={t("dialogs.militaryOptions.columns.religionsTip")}
                            title={getLimitTip(religions, worldContext.pack?.religions || [])}
                            onClick={() =>
                              setSelectionDialog({
                                title: t("dialogs.militaryOptions.limitUnit"),
                                byLabel: t("dialogs.selection.targets.religions"),
                                items: worldContext.pack?.religions || [],
                                initial: religions,
                                onApply: val => updateUnit(index, "religions", val)
                              })
                            }
                          >
                            {t(getLimitText(religions))}
                          </button>
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step=".01"
                            value={rural}
                            onChange={e => updateUnit(index, "rural", Number(e.target.value))}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step=".01"
                            value={urban}
                            onChange={e => updateUnit(index, "urban", Number(e.target.value))}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={crew}
                            onChange={e => updateUnit(index, "crew", Number(e.target.value))}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0"
                            step=".1"
                            value={power}
                            onChange={e => updateUnit(index, "power", Number(e.target.value))}
                          />
                        </td>
                        <td>
                          <select value={type} onChange={e => updateUnit(index, "type", e.target.value)}>
                            {unitTypes.map(unitType => (
                              <option key={unitType} value={unitType}>
                                {t(`dialogs.militaryOptions.unitTypes.${unitType}`)}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            className="checkbox"
                            id={`${name}Separate`}
                            checked={!!separate}
                            onChange={e => updateUnit(index, "separate", e.target.checked ? 1 : 0)}
                          />
                          {/* biome-ignore lint/a11y/noLabelWithoutControl: legacy styling */}
                          <label htmlFor={`${name}Separate`} className="checkbox-label" />
                        </td>
                        <td>
                          <IconButton
                            className="icon-trash-empty pointer"
                            data-tip={t("dialogs.militaryOptions.removeTip")}
                            onClick={() => removeUnit(index)}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div>
              <button type="button" onClick={applyMilitaryOptions}>
                {t("common.apply")}
              </button>
              <button type="button" onClick={addUnit}>
                {t("common.add")}
              </button>
              <button type="button" onClick={restoreDefaults}>
                {t("dialogs.militaryOptions.restoreDefaults")}
              </button>
              <button type="button" onClick={() => closeDialog("militaryOptions")}>
                {t("common.cancel")}
              </button>
            </div>
          </div>
        </div>
      </Dialog>
      {selectionDialog && (
        <SelectionDialog
          isOpen={true}
          title={selectionDialog.title}
          byLabel={selectionDialog.byLabel}
          items={selectionDialog.items}
          initial={selectionDialog.initial}
          onApply={selectionDialog.onApply}
          onClose={() => setSelectionDialog(null)}
        />
      )}
    </>
  );
};
