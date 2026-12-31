import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import { envChoice, pageEnv } from "@/city-editor/utils/envDefaults";
import { editorText } from "@/i18n/editorMessages";

const EDITOR_MODES = ["mesh", "meshless"] as const;
export type EditorMode = (typeof EDITOR_MODES)[number];

/** The editor a fresh open of the City Editor page shows; `VITE_CE_EDITOR_MODE` overrides it. */
export const DEFAULT_EDITOR_MODE: EditorMode = envChoice(pageEnv(), "VITE_CE_EDITOR_MODE", EDITOR_MODES, "meshless");

/** Top-of-canvas switch between the mesh editor and the meshless (vector) editor. */
export function createModeSwitch(
  scope: EditorLifetime,
  active: EditorMode,
  onSelect: (mode: EditorMode) => void
): HTMLElement {
  const box = document.createElement("div");
  box.className = "ce-mode-switch";
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", editorText("cityEditor.vector.modeSwitch"));
  for (const mode of EDITOR_MODES) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.mode = mode;
    button.textContent = editorText(mode === "mesh" ? "cityEditor.vector.modeMesh" : "cityEditor.vector.modeMeshless");
    button.setAttribute("aria-pressed", String(mode === active));
    if (mode === active) button.classList.add("ce-mode-switch--active");
    scope.listen(button, "click", () => {
      if (mode !== active) onSelect(mode);
    });
    box.append(button);
  }
  return box;
}
