/** Re-reads the panel when the simulation or the character's belongings change. */

import { useEffect } from "react";
import { usePlayerCharacterState } from "@/extensions/characters/store/playerCharacterState";

export function usePanelRefresh(playerCharacterId: number | null): void {
  // Mission lag/countdown advances in economy.tick — re-read work status without a click.
  useEffect(() => {
    const onSimUpdated = () => {
      usePlayerCharacterState.getState().bumpRefreshToken();
    };
    const onLoadoutOrInventory = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : undefined;
      if (!detail || typeof detail !== "object") return;
      if ((detail as { characterId?: unknown }).characterId === playerCharacterId) {
        usePlayerCharacterState.getState().bumpRefreshToken();
      }
    };
    document.addEventListener("fmg:simulation-updated", onSimUpdated);
    document.addEventListener("fmg:character-loadout-changed", onLoadoutOrInventory);
    document.addEventListener("fmg:character-inventory-changed", onLoadoutOrInventory);
    return () => {
      document.removeEventListener("fmg:simulation-updated", onSimUpdated);
      document.removeEventListener("fmg:character-loadout-changed", onLoadoutOrInventory);
      document.removeEventListener("fmg:character-inventory-changed", onLoadoutOrInventory);
    };
  }, [playerCharacterId]);
}
