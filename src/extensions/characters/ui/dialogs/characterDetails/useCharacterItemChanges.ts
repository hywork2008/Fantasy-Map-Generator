import { useEffect, useState } from "react";

/** Draws the dialog again when the shown character's goods or equipment change in place. */
export function useCharacterItemChanges(selectedCharacterId: number | null): void {
  const [, setRevision] = useState(0);

  useEffect(() => {
    const onInventoryChanged = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : undefined;
      if (!detail || typeof detail !== "object") return;
      if ((detail as { characterId?: unknown }).characterId === selectedCharacterId) {
        setRevision(revision => revision + 1);
      }
    };
    const onLoadoutChanged = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : undefined;
      if (!detail || typeof detail !== "object") return;
      if ((detail as { characterId?: unknown }).characterId === selectedCharacterId) {
        setRevision(revision => revision + 1);
      }
    };
    document.addEventListener("fmg:character-inventory-changed", onInventoryChanged);
    document.addEventListener("fmg:character-loadout-changed", onLoadoutChanged);
    return () => {
      document.removeEventListener("fmg:character-inventory-changed", onInventoryChanged);
      document.removeEventListener("fmg:character-loadout-changed", onLoadoutChanged);
    };
  }, [selectedCharacterId]);
}
