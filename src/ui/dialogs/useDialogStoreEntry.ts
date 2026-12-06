import { useEffect, useRef } from "react";
import { dialogStore } from "@/store/dialogState";

/**
 * Lists a dialog that keeps its open state in its own store in the dialog store while it is open, so that
 * closing every dialog (the close-all button, generating a map, loading a map) runs `close` too
 * (docs/plan/world-teardown.md §9). Without it such a dialog stays open on the next world with the
 * previous world's ids. `close` must tolerate being called once more after the dialog has closed.
 */
export function useDialogStoreEntry(id: string, isOpen: boolean, close: () => void): void {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!isOpen) return;
    dialogStore.getState().openDialog(id, { onClose: () => closeRef.current() });
    return () => dialogStore.getState().closeDialog(id);
  }, [id, isOpen]);
}
