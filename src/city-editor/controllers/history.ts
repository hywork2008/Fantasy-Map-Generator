import type { createEditorControls, FloatingWindow } from "@/city-editor/components/editorControls";
import { div, text } from "@/city-editor/components/editorControls";
import type { DocumentsState } from "@/city-editor/state/editorSession";
import type { CityDocument } from "@/city-editor/types/document";
import { formatClock } from "@/city-editor/utils/editorUnits";
import { editorText } from "@/i18n/editorMessages";

export interface HistoryContext {
  controls: ReturnType<typeof createEditorControls>;
  scope: import("@/city-editor/services/editorLifetime").EditorLifetime;
  historyPanel: FloatingWindow;
  rememberGenerationState: (seed?: string, stage?: number) => void;
  showNotice: (value: string, redraw?: boolean) => void;
  refreshUiOnly: () => void;
  restore: (next: CityDocument | null) => void;
  documents: Pick<DocumentsState, "history" | "documentState">;
}

/** Live getters prevent snapshots of the current document or UI state. */
export function createHistoryController(ctx: HistoryContext) {
  // renderHistory() reuses these row nodes across calls instead of rebuilding
  // the whole list every edit (see renderHistory for why).
  let historyListEl: HTMLDivElement | null = null;
  let historySummaryEl: HTMLElement | null = null;
  let historyClearButton: HTMLButtonElement | null = null;
  let historyRows: HTMLButtonElement[] = [];
  const { makeButton } = ctx.controls;
  function renderHistory(): void {
    const entries = ctx.documents.history.entries;
    const current = ctx.documents.history.index;
    // A brush stroke commits one entry per edit, so painting a Large mesh one
    // cell at a time can push this into the hundreds within a session.
    // Rebuilding every row's DOM on every single commit made this panel cost
    // O(entries) per edit — O(entries²) over a session — even though only the
    // newest row (or the current one, via amendTop) actually changed. Reuse
    // existing row nodes and only patch what changed; fall back to a full
    // rebuild only when the list actually shrinks (undo-then-branch, or a
    // fresh document/history).
    if (!historyListEl || historyRows.length > entries.length) {
      ctx.scope.replaceChildren(ctx.historyPanel.content);
      historyListEl = div("ce-history-list");
      const actions = div("ce-history-actions");
      historyClearButton = makeButton(editorText("cityEditor.messages.clearAllHistory"), () => {
        if (!ctx.documents.history.canUndo && !ctx.documents.history.canRedo) return;
        ctx.documents.history.reset(ctx.documents.documentState, editorText("cityEditor.messages.historyCleared"));
        ctx.rememberGenerationState();
        ctx.showNotice(editorText("cityEditor.messages.historyCleared"));
        ctx.refreshUiOnly();
      });
      historyClearButton.className = "ce-history-clear";
      actions.appendChild(historyClearButton);
      historySummaryEl = text("");
      ctx.historyPanel.content.append(historyListEl, actions, historySummaryEl);
      historyRows = [];
    }
    const list = historyListEl;
    entries.forEach((entry, index) => {
      let row = historyRows[index];
      if (!row) {
        row = makeButton("", () => jumpToHistory(index));
        row.className = "ce-history-row";
        const step = text(String(index));
        step.className = "ce-history-index";
        row.append(step, text(""), text(""));
        (row.children[1] as HTMLElement).className = "ce-history-label";
        (row.children[2] as HTMLElement).className = "ce-history-time";
        list.appendChild(row);
        historyRows[index] = row;
      }
      const label = row.children[1] as HTMLElement;
      const time = row.children[2] as HTMLElement;
      if (label.textContent !== entry.label) label.textContent = entry.label;
      const clock = formatClock(entry.time);
      if (time.textContent !== clock) time.textContent = clock;
      row.title = editorText("cityEditor.messages.restoreState", { value0: index, value1: entry.label });
      row.classList.toggle("is-current", index === current);
      row.classList.toggle("is-future", index > current);
    });
    historyClearButton!.disabled = entries.length <= 1;
    historySummaryEl!.textContent = editorText("cityEditor.messages.stepOfClickAStepToRestoreIt", {
      value0: current,
      value1: entries.length - 1
    });
    // Keep the active step visible as the timeline grows past the panel height.
    historyRows[current]?.scrollIntoView({ block: "nearest" });
  }

  function jumpToHistory(index: number): void {
    ctx.restore(ctx.documents.history.jumpTo(index));
  }

  return { renderHistory, jumpToHistory };
}
