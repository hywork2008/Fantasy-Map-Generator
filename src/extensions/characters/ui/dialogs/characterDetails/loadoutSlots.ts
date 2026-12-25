import type { EquippedItem, LoadoutSlotId } from "@/extensions/characters/characterTypes";
import { LOADOUT_SLOT_GOOD_NAMES, LOADOUT_SLOT_IDS } from "@/extensions/characters/loadoutEquip";

export const QUALITY_OPTIONS = [1, 2, 3, 4, 5] as const;

export function slotLabelKey(slot: LoadoutSlotId): string {
  switch (slot) {
    case "body":
      return "loadoutSlotBody";
    case "weapon":
      return "loadoutSlotWeapon";
    case "accessory":
      return "loadoutSlotAccessory";
    case "mount":
      return "loadoutSlotMount";
  }
}

export function sourceLabelKey(source: EquippedItem["source"]): string {
  switch (source) {
    case "seeded":
      return "loadoutSourceSeeded";
    case "equipped":
      return "loadoutSourceEquipped";
    case "editor":
      return "loadoutSourceEditor";
    case "gift":
      return "loadoutSourceGift";
    case "spoils":
      return "loadoutSourceSpoils";
  }
}

export function findSlotForGoodName(goodName: string): LoadoutSlotId | null {
  for (const slot of LOADOUT_SLOT_IDS) {
    if (LOADOUT_SLOT_GOOD_NAMES[slot].includes(goodName)) return slot;
  }
  return null;
}
