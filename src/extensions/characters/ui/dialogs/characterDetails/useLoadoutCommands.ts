import { useState } from "react";
import { getApi } from "@/extensions/characters/charactersContext";
import type { Character, LoadoutSlotId } from "@/extensions/characters/characterTypes";

/** Equipping commands for the shown character, with the error of the last one. */
export function useLoadoutCommands(character: Character | undefined) {
  const [error, setError] = useState<string | null>(null);

  const dispatchLoadoutCommand = (name: string, payload: Record<string, unknown>): boolean => {
    setError(null);
    try {
      getApi().dispatchExtensionCommand({
        extensionId: "characters",
        name,
        payload
      });
      return true;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(message);
      return false;
    }
  };

  const equip = (slot: LoadoutSlotId, goodId: number, options?: { quality?: number; goodName?: string }) => {
    if (!character || character.dead) return;
    dispatchLoadoutCommand("equipFromInventory", {
      characterId: character.i,
      slot,
      goodId,
      ...(options?.quality !== undefined ? { quality: options.quality } : {}),
      ...(options?.goodName ? { goodName: options.goodName } : {})
    });
  };

  const unequip = (slot: LoadoutSlotId) => {
    if (!character || character.dead) return;
    dispatchLoadoutCommand("unequipSlot", { characterId: character.i, slot });
  };

  const setQuality = (slot: LoadoutSlotId, quality: number) => {
    if (!character || character.dead) return;
    dispatchLoadoutCommand("setSlotQuality", { characterId: character.i, slot, quality });
  };

  return { error, equip, unequip, setQuality };
}

export type LoadoutCommands = ReturnType<typeof useLoadoutCommands>;
