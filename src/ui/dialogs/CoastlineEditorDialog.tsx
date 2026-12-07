import type React from "react";
import { useTranslation } from "react-i18next";
import { coastlineEditorActions } from "@/controllers/coastline-editor";
import { useCoastlineEditorState } from "@/store/coastlineEditorState";
import { IconButton } from "@/ui/components/IconButton";

export const CoastlineEditorContent: React.FC = () => {
  const { isGroupSectionVisible, isNewGroupInputVisible, group, groupOptions, newGroupName, areaUI } =
    useCoastlineEditorState();
  const { t } = useTranslation();

  return (
    <>
      <button
        type="button"
        id="coastlineGroupsShow"
        data-tip={t("dialogs.coastlineEditor.showGroups")}
        className="icon-tags"
        onClick={coastlineEditorActions.showGroupSection}
        style={{ display: isGroupSectionVisible ? "none" : "inline-block" }}
      ></button>
      <div id="coastlineGroupsSelection" style={{ display: isGroupSectionVisible ? "inline-block" : "none" }}>
        <button
          type="button"
          id="coastlineGroupsHide"
          data-tip={t("dialogs.coastlineEditor.hideGroups")}
          className="icon-tags"
          onClick={coastlineEditorActions.hideGroupSection}
        ></button>
        <select
          id="coastlineGroup"
          data-tip={t("dialogs.coastlineEditor.selectGroup")}
          style={{ display: isNewGroupInputVisible ? "none" : "inline-block" }}
          value={group}
          onChange={e => coastlineEditorActions.changeGroup(e.target.value)}
        >
          {groupOptions.map(opt => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <input
          id="coastlineGroupName"
          placeholder={t("dialogs.coastlineEditor.newGroupPlaceholder")}
          data-tip={t("dialogs.coastlineEditor.newGroupTip")}
          style={{ display: isNewGroupInputVisible ? "inline-block" : "none" }}
          value={newGroupName}
          onChange={e => coastlineEditorActions.setNewGroupName(e.target.value)}
          onBlur={coastlineEditorActions.createNewGroup}
          onKeyDown={e => {
            if (e.key === "Enter") coastlineEditorActions.createNewGroup();
          }}
        />
        <IconButton
          id="coastlineGroupAdd"
          data-tip={t("dialogs.coastlineEditor.addGroup")}
          className="icon-plus pointer"
          onClick={coastlineEditorActions.toggleNewGroupInput}
        ></IconButton>
        <IconButton
          id="coastlineGroupRemove"
          data-tip={t("dialogs.coastlineEditor.removeGroup")}
          className="icon-trash-empty pointer"
          onClick={coastlineEditorActions.removeGroup}
        ></IconButton>
      </div>
      <button
        id="coastlineEditStyle"
        data-tip={t("dialogs.coastlineEditor.editStyle")}
        className="icon-brush"
        type="button"
        onClick={coastlineEditorActions.editStyle}
        style={{ display: isGroupSectionVisible ? "none" : "inline-block" }}
      ></button>
      <button
        type="button"
        id="coastlineArea"
        data-tip={t("dialogs.coastlineEditor.area")}
        style={{ display: isGroupSectionVisible ? "none" : "inline-block" }}
      >
        {areaUI}
      </button>
    </>
  );
};
