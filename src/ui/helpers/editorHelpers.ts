/**
 * Editor utility functions that have no dependency on viewContext or other controllers.
 * These are extracted here so that `editors/` modules can import them
 * without creating a circular dependency through `controllers/editors.ts`.
 */

import { openConfirm } from "@/ui/dialogs/dialogService";

// ─── Confirmation dialog ───────────────────────────────────────────────────

export function confirmationDialog(opts: {
  title?: string;
  message?: string;
  cancel?: string;
  confirm?: string;
  onCancel?: () => void;
  onConfirm?: () => void;
}): void {
  const {
    title = "Confirm action",
    message = "Are you sure you want to continue? <br>The action cannot be reverted",
    cancel = "Cancel",
    confirm = "Continue",
    onCancel,
    onConfirm
  } = opts;

  openConfirm(message, {
    title,
    confirm,
    cancel,
    onConfirm,
    onCancel
  });
}

// ─── Event listener helper ─────────────────────────────────────────────────

export function listen(element: EventTarget, event: string, handler: EventListener): () => void {
  element.addEventListener(event, handler);
  return () => element.removeEventListener(event, handler);
}

// ─── Grid size calculator ─────────────────────────────────────────────────────
