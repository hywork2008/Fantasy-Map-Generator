import type React from "react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { notesEditorActions } from "@/controllers/notes-editor";
import { useNotesEditorState } from "@/store/notesEditorState";

// ignore-legacy-dom
// biome-ignore lint/suspicious/noExplicitAny: globally loaded legacy script
declare const tinymce: any;

export const NotesEditorContent: React.FC = () => {
  const { selectedId, noteName, legend, availableNotes, isPinned } = useNotesEditorState();
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const legendRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // If TinyMCE is active, it handles its own content. We should update it if the state changes.
    // However, TinyMCE also triggers state changes via the onBlur handler, so we only update
    // if the state differs from the current editor content.
    if (tinymce?.activeEditor) {
      if (tinymce.activeEditor.getContent() !== legend) {
        tinymce.activeEditor.setContent(legend);
      }
    } else if (legendRef.current) {
      // TinyMCE is not initialized or active, safely set the HTML manually.
      // ignore-legacy-dom
      legendRef.current.innerHTML = legend;
    }
  }, [legend]);

  return (
    <div id="notesEditorContainer">
      <div className="notes-editor__content">
        <div className="notes-editor__fields">
          <strong>{t("dialogs.notesEditor.element")} </strong>
          <select
            id="notesSelect"
            data-tip={t("dialogs.notesEditor.selectTip")}
            value={selectedId}
            onChange={e => notesEditorActions.changeElement(e.target.value)}
          >
            {availableNotes.map(n => (
              <option key={n.id} value={n.id}>
                {n.id}
              </option>
            ))}
          </select>
          <strong>{t("dialogs.notesEditor.elementName")} </strong>
          <input
            id="notesName"
            data-tip={t("dialogs.notesEditor.nameTip")}
            autoCorrect="off"
            spellCheck="false"
            value={noteName}
            onChange={e => notesEditorActions.changeName(e.target.value)}
          />
          <span data-tip={t("dialogs.notesEditor.speak")} className="speaker">
            🔊
          </span>
        </div>

        {/* Note: This div is mutated by TinyMCE. React must not update its children! */}
        <div id="notesLegend" ref={legendRef} contentEditable="true" onBlur={notesEditorActions.updateLegend} />

        <div className="footer notes-editor__footer">
          <button
            type="button"
            id="notesFocus"
            data-tip={t("dialogs.notesEditor.focus")}
            className="icon-target"
            onClick={notesEditorActions.validateHighlightElement}
          />
          <button
            type="button"
            id="notesGenerateWithAi"
            data-tip={t("dialogs.notesEditor.ai")}
            className="icon-robot"
            onClick={notesEditorActions.openAiGenerator}
          />
          <button
            type="button"
            id="notesPin"
            data-tip={t("dialogs.notesEditor.pin")}
            className={`icon-pin ${isPinned ? "pressed" : ""}`}
            onClick={notesEditorActions.toggleNotesPin}
          />
          <button
            type="button"
            id="notesDownload"
            data-tip={t("dialogs.notesEditor.download")}
            className="icon-download"
            onClick={notesEditorActions.downloadLegends}
          />
          <button
            type="button"
            id="notesUpload"
            data-tip={t("dialogs.notesEditor.upload")}
            className="icon-upload"
            onClick={() => fileInputRef.current?.click()}
          />
          <input
            type="file"
            id="legendsToLoad"
            className="d-none"
            ref={fileInputRef}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => notesEditorActions.handleUploadFile(e.nativeEvent)}
          />
          <button
            type="button"
            id="notesRemove"
            data-tip={t("dialogs.notesEditor.remove")}
            className="icon-trash fastDelete"
            onClick={notesEditorActions.triggerNotesRemove}
          />
        </div>
      </div>
    </div>
  );
};
