import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import { editorText } from "@/i18n/editorMessages";
import { type createEditorControls, div } from "./editorControls";
import { createModeSwitch } from "./modeSwitch";

/** The map canvas with its brush marks, the floating windows and the status bar, put into the editor's root. */
export function buildEditorLayout(ctx: {
  root: HTMLElement;
  scope: EditorLifetime;
  controls: ReturnType<typeof createEditorControls>;
  openVectorDocument: () => void;
}) {
  const { root, scope, openVectorDocument } = ctx;
  const { floatingWindow } = ctx.controls;
  const canvas = div("ce-canvas");
  canvas.append(
    createModeSwitch(scope, "mesh", () => {
      openVectorDocument();
    })
  );
  const map = div("ce-map");
  const wardBrushPreview = div("ce-ward-brush-preview");
  wardBrushPreview.hidden = true;
  const circularWallPreview = div("ce-wall-circle-preview");
  circularWallPreview.hidden = true;
  const circularWallCenter = div("ce-wall-center-marker");
  circularWallCenter.textContent = "+";
  circularWallCenter.hidden = true;
  canvas.appendChild(map);
  canvas.appendChild(wardBrushPreview);
  canvas.append(circularWallPreview, circularWallCenter);
  const toolbar = floatingWindow("ce-toolbar", editorText("cityEditor.messages.tools"));
  const documentPanel = floatingWindow("ce-document", editorText("cityEditor.messages.document"));
  const inspector = floatingWindow("ce-inspector", editorText("cityEditor.messages.inspector"));
  const groups = floatingWindow("ce-groups", editorText("cityEditor.messages.objects"));
  const historyPanel = floatingWindow("ce-history", editorText("cityEditor.messages.history"));
  const logPanel = floatingWindow("ce-generation-log", editorText("cityEditor.messages.generationLog"));
  const generatePanel = floatingWindow("ce-generate", editorText("cityEditor.messages.generate"));
  const status = document.createElement("output");
  status.className = "ce-status";
  const scaleBar = div("ce-scale-bar");
  const scaleLine = div("ce-scale-bar-line");
  const scaleLabel = document.createElement("output");
  scaleLabel.className = "ce-scale-bar-label";
  scaleBar.append(scaleLine, scaleLabel);
  const contextMenu = div("ce-context-menu");
  contextMenu.hidden = true;
  contextMenu.setAttribute("role", "menu");
  scope.replaceChildren(
    root,
    canvas,
    toolbar.root,
    documentPanel.root,
    inspector.root,
    groups.root,
    historyPanel.root,
    logPanel.root,
    generatePanel.root,
    status,
    scaleBar,
    contextMenu
  );
  return {
    canvas,
    map,
    wardBrushPreview,
    circularWallPreview,
    circularWallCenter,
    toolbar,
    documentPanel,
    inspector,
    groups,
    historyPanel,
    logPanel,
    generatePanel,
    status,
    scaleLine,
    scaleLabel,
    contextMenu
  };
}
