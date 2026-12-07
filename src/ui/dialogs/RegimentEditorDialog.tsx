import type React from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { simulationContext } from "@/context/simulationContext";
import { regimentEditorActions } from "@/controllers/regiment-editor";
import { tip } from "@/services/tooltipService";
import { useRegimentEditorState } from "@/store/regimentEditorState";
import { Dialog } from "./Dialog";
import { closeDialog, minimizeEnclosingDialog } from "./dialogService";

export const RegimentEditorDialog: React.FC = () => {
  const { t } = useTranslation();
  const { isOpen, mode, name, isNaval, icon, units, stateId, regimentId } = useRegimentEditorState();
  const [activeTab, setActiveTab] = useState<"general" | "strategic">("general");

  const handleCopyIds = () => {
    const codeSnippet = `\`window.fmg.world.pack.states[${stateId}].military.find(r => r.i === ${regimentId})\``;
    navigator.clipboard.writeText(codeSnippet);
    tip(t("messages.regimentEditorDialog.copiedClipboard"), true, "success", 2000);
  };

  if (!isOpen) return null;

  const isExternal = icon.startsWith("http") || icon.startsWith("data:image");
  const emblemContent = isExternal ? (
    <img src={icon} alt={t("dialogs.regimentEditor.emblem")} />
  ) : (
    // biome-ignore lint/security/noDangerouslySetInnerHtml: Trusted SVG content for regiment emblem
    <span dangerouslySetInnerHTML={{ __html: icon }} />
  );

  const strategicGoals = stateId != null ? (simulationContext.strategicGoals?.[stateId] ?? []) : [];

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.regimentEditor")}
      onClose={() => closeDialog("regimentEditor")}
      className="overflow-hidden"
    >
      <div id="regimentEditorContainer">
        <div className="header" style={{ display: "flex", gap: "8px", padding: "4px", backgroundColor: "#eee" }}>
          <button
            type="button"
            onClick={() => setActiveTab("general")}
            className={activeTab === "general" ? "pressed" : ""}
          >
            {t("dialogs.regimentEditor.general")}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("strategic")}
            className={activeTab === "strategic" ? "pressed" : ""}
          >
            {t("dialogs.regimentEditor.strategicGoals")}
          </button>
        </div>

        {activeTab === "general" && (
          <div id="regimentBody" className="table" style={{ padding: "8px" }}>
            <div
              data-tip={t("dialogs.regimentEditor.internalIdsFindWindow")}
              className="d-flex"
              style={{ fontSize: "0.8em", color: "gray", marginTop: "4px", marginBottom: "4px" }}
            >
              <div className="label">{t("dialogs.regimentEditor.ids")}</div>
              <div>{t("dialogs.regimentEditor.idsValue", { stateId, regimentId })}</div>
              <i
                data-tip={t("dialogs.regimentEditor.copyPathRegimentClipboard")}
                className="icon-docs pointer"
                style={{ marginLeft: "6px" }}
                onClick={handleCopyIds}
              />
            </div>

            <div>
              <button
                type="button"
                className={isNaval ? "icon-anchor" : "icon-users"}
                data-tip={t("dialogs.regimentEditor.regimentTypeLandNaval")}
                onClick={regimentEditorActions.changeType}
              />
              <input
                id="regimentName"
                value={name}
                data-tip={t("dialogs.regimentEditor.typeRenameRegiment")}
                autoCorrect="off"
                spellCheck={false}
                onChange={e => regimentEditorActions.changeName(e.currentTarget.value)}
              />
              <span data-tip={t("dialogs.regimentEditor.speakNameChangeVoice")} className="speaker">
                🔊
              </span>
              <i
                data-tip={t("dialogs.regimentEditor.clickRestoreRegimentS")}
                className="icon-ccw pointer"
                onClick={regimentEditorActions.restoreName}
              />
            </div>

            <div data-tip={t("dialogs.regimentEditor.regimentEmblem")} className="d-flex">
              <div className="label">{t("dialogs.regimentEditor.emblem2")}</div>
              <div id="regimentEmblem">{emblemContent}</div>
              <button type="button" onClick={regimentEditorActions.changeEmblem}>
                {t("dialogs.regimentEditor.change")}
              </button>
            </div>

            <div id="regimentComposition" style={{ marginTop: "8px" }}>
              {units.map(({ name: unitName, type, count }) => (
                <div
                  key={unitName}
                  data-tip={t("dialogs.regimentEditor.numberInputChange", { unitName: capitalize(unitName) })}
                  className="d-flex"
                >
                  <div className="label">{capitalize(unitName)}:</div>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={count}
                    onChange={e => regimentEditorActions.changeUnit(unitName, +e.currentTarget.value || 0)}
                  />
                  <i style={{ marginLeft: "4px" }}>{type}</i>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === "strategic" && (
          <div className="table" style={{ flex: 1, overflowY: "auto" }}>
            <table className="fmg-table">
              <thead>
                <tr>
                  <th>{t("dialogs.regimentEditor.targetState")}</th>
                  <th>{t("dialogs.regimentEditor.targetBurg")}</th>
                  <th>{t("dialogs.regimentEditor.type")}</th>
                  <th>{t("dialogs.regimentEditor.tension")}</th>
                  <th>{t("dialogs.regimentEditor.casualties")}</th>
                </tr>
              </thead>
              <tbody>
                {strategicGoals.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: "center", padding: "8px" }}>
                      {t("dialogs.regimentEditor.noStrategicGoals")}
                    </td>
                  </tr>
                ) : (
                  strategicGoals.map(g => (
                    <tr key={`${g.targetState}-${g.targetBurg}-${g.type}`}>
                      <td>{g.targetState}</td>
                      <td>{g.targetBurg}</td>
                      <td>{g.type}</td>
                      <td>{g.tension}</td>
                      <td>{g.expectedCasualties}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        <div id="regimentFooter" className="footer">
          <button
            type="button"
            id="openRegimentCampaignView"
            data-tip={t("campaignView.viewBattleTip")}
            onClick={event => {
              if (regimentEditorActions.viewIn3d()) minimizeEnclosingDialog(event.currentTarget);
            }}
          >
            {t("campaignView.viewBattle")}
          </button>
          <button
            type="button"
            data-tip={t("dialogs.regimentEditor.attackForeignRegiment")}
            className={`icon-target ${mode === "attacking" ? "pressed" : ""}`}
            onClick={regimentEditorActions.toggleAttack}
          />
          <button
            type="button"
            data-tip={t("dialogs.regimentEditor.createNewRegimentFleet")}
            className={`icon-user-plus ${mode === "adding" ? "pressed" : ""}`}
            onClick={regimentEditorActions.toggleAdd}
          />
          <button
            type="button"
            data-tip={t("dialogs.regimentEditor.splitRegimentInto2")}
            className="icon-half"
            onClick={regimentEditorActions.splitRegiment}
          />
          <button
            data-tip={t("dialogs.regimentEditor.attachRegimentAnotherOne")}
            className={`icon-attach ${mode === "attaching" ? "pressed" : ""}`}
            type="button"
            onClick={regimentEditorActions.toggleAttach}
          />
          <button
            data-tip={t("dialogs.regimentEditor.regenerateLegendRegiment")}
            className="icon-retweet"
            type="button"
            onClick={regimentEditorActions.regenerateLegend}
          />
          <button
            data-tip={t("dialogs.regimentEditor.editFreeTextNotes")}
            className="icon-edit"
            type="button"
            onClick={regimentEditorActions.editLegend}
          />
          <button
            data-tip={t("dialogs.regimentEditor.removeRegiment")}
            data-shortcut="Delete"
            className="icon-trash fastDelete"
            type="button"
            onClick={regimentEditorActions.removeRegiment}
          />
        </div>
      </div>
    </Dialog>
  );
};

function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}
