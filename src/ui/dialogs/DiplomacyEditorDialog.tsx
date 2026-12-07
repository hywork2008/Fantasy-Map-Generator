import type React from "react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { diplomacyEditorActions } from "@/controllers/diplomacy-editor";
import { type ConflictStatus, useDiplomacyEditorState } from "@/store/diplomacyEditorState";
import { useMapValue } from "@/store/mapOptionsState";
import { IconButton } from "@/ui/components/IconButton";
import { VirtualTableBody } from "@/ui/components/VirtualTableBody";
import { si } from "@/utils";
import { normalizeConflictAutonomy } from "@/utils/conflictAutonomy";

/** Badge colors; label and tip are dialogs.diplomacyEditor.conflictStatus.<status>. */
const conflictStatusColor: Record<ConflictStatus, string> = {
  autonomous: "#4f6f52",
  player: "#7656a6",
  suspended: "#9a6a20",
  none: "#777777"
};

const ConflictStatusBadge: React.FC<{ status: ConflictStatus }> = ({ status }) => {
  const { t } = useTranslation();
  return (
    <span
      data-tip={t(`dialogs.diplomacyEditor.conflictStatus.${status}.tip`)}
      style={{ color: conflictStatusColor[status], fontSize: "0.85em", fontWeight: 600, whiteSpace: "nowrap" }}
    >
      {t(`dialogs.diplomacyEditor.conflictStatus.${status}.label`)}
    </span>
  );
};

export const DiplomacyEditorContent: React.FC = () => {
  const { states, selectedStateId } = useDiplomacyEditorState();
  const { t } = useTranslation();
  const conflictAutonomy = useMapValue(world => normalizeConflictAutonomy(world.options?.conflictAutonomy));

  useEffect(() => {
    const refreshConflictStatuses = () => diplomacyEditorActions.refreshDiplomacyEditor();
    document.addEventListener("fmg:conflict-autonomy-changed", refreshConflictStatuses);
    return () => document.removeEventListener("fmg:conflict-autonomy-changed", refreshConflictStatuses);
  }, []);

  const handleStateClick = (stateId: number) => {
    diplomacyEditorActions.selectState(stateId);
  };

  const handleRelationClick = (subjectId: number, objectId: number, currentRelation: string) => {
    diplomacyEditorActions.selectRelation(subjectId, objectId, currentRelation);
  };

  const handleMouseEnter = (stateId: number) => {
    diplomacyEditorActions.stateHighlightOn(stateId);
  };

  const handleMouseLeave = () => {
    diplomacyEditorActions.stateHighlightOff();
  };

  const parentRef = useRef<HTMLDivElement>(null);

  return (
    <div id="diplomacyEditorContainer">
      <div ref={parentRef} id="diplomacyBodySection" className="table">
        <table className="fmg-table">
          <thead>
            <tr id="diplomacyHeader">
              <th
                data-tip={t("dialogs.diplomacyEditor.sortState")}
                className="sortable alphabetically"
                data-sortby="name"
              >
                {t("dialogs.diplomacyEditor.state")}
              </th>
              <th
                data-tip={t("dialogs.diplomacyEditor.sortRelations")}
                className="sortable alphabetically"
                data-sortby="relations"
              >
                {t("dialogs.diplomacyEditor.relations")}
              </th>
              <th data-tip={t("dialogs.diplomacyEditor.sortForces")} className="sortable" data-sortby="totalForces">
                {t("dialogs.diplomacyEditor.totalForces")}
              </th>
              <th data-tip={t("dialogs.diplomacyEditor.conflictTip")}>{t("dialogs.diplomacyEditor.conflict")}</th>
            </tr>
          </thead>
          <VirtualTableBody
            items={states}
            scrollElementRef={parentRef}
            renderRow={s => {
              const isSelf = s.i === selectedStateId;
              if (isSelf) {
                return (
                  <tr
                    key={s.i}
                    className="states Self"
                    data-id={s.i}
                    data-tip={t("dialogs.diplomacyEditor.selfTip", { name: s.name })}
                  >
                    <td className="d-flex">
                      <div>{s.fullName}</div>
                      <svg className="coaIcon" viewBox="0 0 200 200">
                        <title>{t("dialogs.diplomacyEditor.coa", { name: s.fullName || s.name })}</title>
                        <use href={`#stateCOA${s.i}`} />
                      </svg>
                    </td>
                    <td></td>
                    <td className="numeric">{si(s.totalForces)}</td>
                    <td>
                      <ConflictStatusBadge status="none" />
                    </td>
                  </tr>
                );
              }

              const tipText = t(`dialogs.diplomacy.sentences.${s.relation}`, {
                subject: s.name,
                object: states.find(st => st.i === selectedStateId)?.name
              });
              const tipSelect = t("dialogs.diplomacyEditor.selectTip", { relation: tipText, name: s.name });
              const tipChange = t("dialogs.diplomacyEditor.changeTip", { relation: tipText });

              return (
                <tr
                  key={s.i}
                  className="states"
                  data-id={s.i}
                  data-name={s.name}
                  data-relations={s.relation}
                  data-totalforces={s.totalForces}
                  onClick={() => handleStateClick(s.i)}
                  onMouseEnter={() => handleMouseEnter(s.i)}
                  onMouseLeave={handleMouseLeave}
                >
                  <td className="d-flex">
                    <svg data-tip={tipSelect} className="coaIcon" viewBox="0 0 200 200">
                      <title>{t("dialogs.diplomacyEditor.coa", { name: s.fullName || s.name })}</title>
                      <use href={`#stateCOA${s.i}`} />
                    </svg>
                    <div data-tip={tipSelect}>{s.name}</div>
                  </td>
                  <td>
                    <IconButton
                      data-tip={tipChange}
                      className="changeRelations d-flex"
                      onClick={e => {
                        e.stopPropagation();
                        handleRelationClick(s.i, selectedStateId, s.relation);
                      }}
                    >
                      <svg width=".9em" height=".9em" aria-hidden="true" style={{ flexShrink: 0 }}>
                        <rect x={0} y={0} width="100%" height="100%" fill={s.color} stroke="#666666" strokeWidth={2} />
                      </svg>
                      {t(`dialogs.diplomacy.relations.${s.relation}`)}
                    </IconButton>
                  </td>
                  <td className="numeric" data-tip={t("dialogs.diplomacyEditor.forcesTip", { name: s.name })}>
                    {si(s.totalForces)}
                  </td>
                  <td>
                    <ConflictStatusBadge status={s.conflictStatus} />
                  </td>
                </tr>
              );
            }}
          />
        </table>
      </div>
      <div className="info-line">
        {t(
          `dialogs.diplomacyEditor.policy.${conflictAutonomy === "autonomous" || conflictAutonomy === "peace" ? conflictAutonomy : "player"}`
        )}
        <br />
        {t("dialogs.diplomacyEditor.helpState")}
        <br />
        {t("dialogs.diplomacyEditor.helpRelation")}
      </div>
      <div id="diplomacyFooter" className="footer">
        <button
          type="button"
          id="diplomacyEditorRefresh"
          data-tip={t("dialogs.diplomacyEditor.refresh")}
          className="icon-cw"
          onClick={diplomacyEditorActions.refreshDiplomacyEditor}
        />
        <button
          type="button"
          id="diplomacyEditStyle"
          data-tip={t("dialogs.diplomacyEditor.editStyle")}
          className="icon-adjust"
          onClick={() => diplomacyEditorActions.editStyle("regions")}
        />
        <button
          type="button"
          id="diplomacyRegenerate"
          data-tip={t("dialogs.diplomacyEditor.regenerate")}
          className="icon-retweet"
          onClick={diplomacyEditorActions.regenerateRelations}
        />
        <button
          type="button"
          id="diplomacyReset"
          data-tip={t("dialogs.diplomacyEditor.reset")}
          className="icon-eraser"
          onClick={diplomacyEditorActions.resetRelations}
        />
        <button
          type="button"
          id="diplomacyHistory"
          data-tip={t("dialogs.diplomacyEditor.history")}
          className="icon-hourglass-1"
          onClick={diplomacyEditorActions.showRelationsHistory}
        />
        <button
          type="button"
          id="diplomacyShowMatrix"
          data-tip={t("dialogs.diplomacyEditor.matrix")}
          className="icon-list-bullet"
          onClick={diplomacyEditorActions.openMatrix}
        />
        <button
          type="button"
          id="diplomacyExport"
          data-tip={t("dialogs.diplomacyEditor.export")}
          className="icon-download"
          onClick={diplomacyEditorActions.downloadDiplomacyData}
        />
      </div>
    </div>
  );
};
