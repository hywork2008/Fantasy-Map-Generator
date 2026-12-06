import { formatGenerationFailureLog } from "@/city-editor/generators/generationDiagnostics";
import type { GenerationSample } from "@/city-editor/types/contracts/generationDiagnostics";
import { editorText } from "@/i18n/editorMessages";

/** The latest generation's diagnostics, with transient hover highlighting of referenced mesh IDs. */
export function generationLogPanel(content: HTMLElement, hover: (ids: string[], seed: string) => void) {
  const list = document.createElement("div");
  list.className = "ce-generation-log-list";
  list.setAttribute("aria-label", editorText("cityEditor.messages.cityGenerationFailureLog"));
  const empty = document.createElement("span");
  empty.textContent = editorText("cityEditor.messages.noGenerationFailureLogs");
  const clear = document.createElement("button");
  clear.type = "button";
  clear.textContent = editorText("cityEditor.messages.clearLog");
  clear.className = "ce-generation-log-clear";
  const reset = () => {
    hover([], "");
    list.replaceChildren(empty);
    clear.disabled = true;
  };
  clear.addEventListener("click", reset);
  content.append(list, clear);
  reset();
  const append = (sample: GenerationSample, seed: string) => {
    if (!sample.failure && !sample.wallDefenseIssues?.length) return;
    empty.remove();
    clear.disabled = false;
    const section = document.createElement("section");
    section.className = "ce-generation-log-entry";
    const lines = (
      sample.wallDefenseIssues?.length
        ? [editorText("cityEditor.messages.oldTownWallOpenDefense"), ...sample.wallDefenseIssues].join("\n")
        : formatGenerationFailureLog([sample], { seed })
    )
      .split("\n")
      .filter(line => line.trim());
    for (const line of lines) {
      const ids = [...new Set(line.match(/\b[vef]\d+\b/g) ?? [])];
      const row = document.createElement("div");
      row.className = "ce-generation-log-row";
      row.textContent = line.trim();
      if (ids.length) {
        row.tabIndex = 0;
        row.dataset.objectIds = ids.join(" ");
        row.title = editorText("cityEditor.messages.highlight", { value0: ids.join(", ") });
        const enter = () => {
          row.classList.add("is-current");
          hover(ids, seed);
        };
        const leave = () => {
          row.classList.remove("is-current");
          hover([], seed);
        };
        row.addEventListener("mouseenter", enter);
        row.addEventListener("mouseleave", leave);
        row.addEventListener("focus", enter);
        row.addEventListener("blur", leave);
      }
      section.append(row);
    }
    list.append(section);
    section.scrollIntoView?.({ block: "nearest" });
  };
  return { reset, append };
}
