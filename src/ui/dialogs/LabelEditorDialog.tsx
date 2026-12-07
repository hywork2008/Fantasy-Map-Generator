import type React from "react";
import { useTranslation } from "react-i18next";
import { closeLabelEditor, labelsEditorActions } from "@/controllers/labels-editor";
import { useLabelsEditorState } from "@/store/labelsEditorState";
import { IconButton } from "@/ui/components/IconButton";
import { Dialog } from "./Dialog";

export const LabelEditorDialog: React.FC = () => {
  const { t } = useTranslation();
  const {
    isOpen,
    activeSection,
    group,
    groupOptions,
    isBasicGroup,
    isNewGroup,
    newGroupName,
    text,
    size,
    startOffset,
    letterSpacing
  } = useLabelsEditorState();

  if (!isOpen) return null;

  return (
    <Dialog isOpen={isOpen} title={t("dialogs.titles.labelEditor")} onClose={closeLabelEditor}>
      {!isBasicGroup && (
        <>
          <button
            type="button"
            id="labelGroupShow"
            data-tip={t("dialogs.labelEditor.showGroupSelection")}
            className={`icon-tags ${activeSection === "group" ? "pressed" : ""}`}
            style={{ display: activeSection === "group" ? "none" : "inline-block" }}
            onClick={() => labelsEditorActions.toggleSection("group")}
          ></button>
          {activeSection === "group" && (
            <div id="labelGroupSection" className="d-inline-block">
              <button
                type="button"
                id="labelGroupHide"
                data-tip={t("dialogs.labelEditor.hideGroupSelection")}
                className="icon-tags"
                onClick={() => labelsEditorActions.toggleSection(null)}
              ></button>

              {!isNewGroup ? (
                <select
                  id="labelGroupSelect"
                  data-tip={t("dialogs.labelEditor.selectGroupLabel")}
                  value={group}
                  onChange={e => labelsEditorActions.changeGroup(e.target.value)}
                >
                  {groupOptions.map(g => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="labelGroupInput"
                  placeholder={t("dialogs.labelEditor.newGroupName")}
                  data-tip={t("dialogs.labelEditor.provideNameNewGroup")}
                  value={newGroupName}
                  onChange={e => labelsEditorActions.changeNewGroupName(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && labelsEditorActions.createNewGroup()}
                />
              )}

              <IconButton
                id="labelGroupNew"
                data-tip={t("dialogs.labelEditor.createNewGroupLabel")}
                className={`icon-plus pointer ${isNewGroup ? "pressed" : ""}`}
                onClick={labelsEditorActions.toggleNewGroupInput}
              ></IconButton>
              <IconButton
                id="labelGroupRemove"
                data-tip={t("dialogs.labelEditor.removeGroupAllLabels")}
                className="icon-trash-empty pointer"
                onClick={labelsEditorActions.removeLabelsGroup}
              ></IconButton>
            </div>
          )}
        </>
      )}
      <button
        type="button"
        id="labelTextShow"
        data-tip={t("dialogs.labelEditor.showEditLabelText")}
        className={`icon-pencil ${activeSection === "text" ? "pressed" : ""}`}
        style={{
          display:
            activeSection === "text" ||
            activeSection === "group" ||
            activeSection === "size" ||
            activeSection === "offset" ||
            activeSection === "letterSpacing"
              ? "none"
              : "inline-block"
        }}
        onClick={() => labelsEditorActions.toggleSection("text")}
      ></button>
      {activeSection === "text" && (
        <div id="labelTextSection" className="d-inline-block">
          <button
            type="button"
            id="labelTextHide"
            data-tip={t("dialogs.labelEditor.hideEditLabelText")}
            className="icon-pencil"
            onClick={() => labelsEditorActions.toggleSection(null)}
          ></button>
          <input
            id="labelText"
            data-tip={t("dialogs.labelEditor.typeChangeLabelEnter")}
            value={text}
            onChange={e => labelsEditorActions.changeText(e.target.value)}
          />
          <span data-tip={t("dialogs.labelEditor.speakNameChangeVoice")} className="speaker">
            🔊
          </span>
          <IconButton
            id="labelTextRandom"
            data-tip={t("dialogs.labelEditor.generateRandomName")}
            className="icon-shuffle pointer"
            onClick={labelsEditorActions.generateRandomName}
          ></IconButton>
        </div>
      )}
      <button
        type="button"
        id="labelEditStyle"
        data-tip={t("dialogs.labelEditor.editLabelGroupStyle")}
        className="icon-brush"
        style={{ display: activeSection ? "none" : "inline-block" }}
        onClick={labelsEditorActions.editGroupStyle}
      ></button>
      <button
        type="button"
        id="labelSizeShow"
        data-tip={t("dialogs.labelEditor.showFontSizeSection")}
        className={`icon-text-height ${activeSection === "size" ? "pressed" : ""}`}
        style={{ display: activeSection ? "none" : "inline-block" }}
        onClick={() => labelsEditorActions.toggleSection("size")}
      ></button>
      {activeSection === "size" && (
        <div id="labelSizeSection" className="d-inline-block">
          <button
            type="button"
            id="labelSizeHide"
            data-tip={t("dialogs.labelEditor.hideFontSizeSection")}
            className="icon-text-height"
            onClick={() => labelsEditorActions.toggleSection(null)}
          ></button>
          <span data-tip={t("dialogs.labelEditor.setRelativeSizeParticular")}>{t("dialogs.labelEditor.size")}</span>
          <input
            id="labelRelativeSize"
            data-tip={t("dialogs.labelEditor.setRelativeSizeParticular2")}
            type="number"
            min="30"
            max="300"
            step="1"
            value={size}
            onChange={e => labelsEditorActions.changeRelativeSize(Number(e.target.value))}
          />
        </div>
      )}
      <button
        type="button"
        id="labelOffsetShow"
        data-tip={t("dialogs.labelEditor.showLabelOffsetSection")}
        className={`icon-sliders ${activeSection === "offset" ? "pressed" : ""}`}
        style={{ display: activeSection ? "none" : "inline-block" }}
        onClick={() => labelsEditorActions.toggleSection("offset")}
      ></button>
      {activeSection === "offset" && (
        <div id="labelOffsetSection" className="d-inline-block">
          <button
            type="button"
            id="labelOffsetHide"
            data-tip={t("dialogs.labelEditor.hideLabelOffsetSection")}
            className="icon-sliders"
            onClick={() => labelsEditorActions.toggleSection(null)}
          ></button>
          <span data-tip={t("dialogs.labelEditor.setStartingOffsetParticular")}>{t("dialogs.labelEditor.offset")}</span>
          <input
            id="labelStartOffset"
            data-tip={t("dialogs.labelEditor.setStartingOffsetParticular2")}
            type="range"
            min="20"
            max="80"
            value={startOffset}
            onChange={e => labelsEditorActions.changeStartOffset(Number(e.target.value))}
          />
          <input
            id="labelStartOffsetValue"
            type="number"
            min="20"
            max="80"
            step="1"
            data-tip={t("dialogs.labelEditor.setStartingOffsetNumerically")}
            value={startOffset}
            onChange={e => labelsEditorActions.changeStartOffset(Number(e.target.value))}
          />
        </div>
      )}
      <button
        type="button"
        id="labelLetterSpacingShow"
        data-tip={t("dialogs.labelEditor.showLetterSpacingSection")}
        className={`icon-text-width ${activeSection === "letterSpacing" ? "pressed" : ""}`}
        style={{ display: activeSection ? "none" : "inline-block" }}
        onClick={() => labelsEditorActions.toggleSection("letterSpacing")}
      ></button>
      {activeSection === "letterSpacing" && (
        <div id="labelLetterSpacingSection" className="d-inline-block">
          <button
            type="button"
            id="labelLetterSpacingHide"
            data-tip={t("dialogs.labelEditor.hideLetterSpacingSection")}
            className="icon-text-width"
            onClick={() => labelsEditorActions.toggleSection(null)}
          ></button>
          <input
            id="labelLetterSpacingSize"
            type="range"
            min="0"
            max="20"
            step=".01"
            value={letterSpacing}
            onChange={e => labelsEditorActions.changeLetterSpacingSize(Number(e.target.value))}
            data-tip={t("dialogs.labelEditor.setLetterSpacingSize")}
            className="d-inline-block"
          />
        </div>
      )}
      <button
        type="button"
        id="labelAlign"
        data-tip={t("dialogs.labelEditor.turnTextPathInto")}
        className="icon-resize-horizontal"
        style={{ display: activeSection ? "none" : "inline-block" }}
        onClick={labelsEditorActions.editLabelAlign}
      ></button>
      <button
        type="button"
        id="labelLegend"
        data-tip={t("dialogs.labelEditor.editFreeTextNotes")}
        className="icon-edit"
        style={{ display: activeSection ? "none" : "inline-block" }}
        onClick={labelsEditorActions.editLabelLegend}
      ></button>
      <button
        id="labelRemoveSingle"
        data-tip={t("dialogs.labelEditor.removeLabel")}
        data-shortcut="Delete"
        className="icon-trash fastDelete"
        type="button"
        style={{ display: activeSection ? "none" : "inline-block" }}
        onClick={labelsEditorActions.removeLabel}
      ></button>
    </Dialog>
  );
};
