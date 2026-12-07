import { getOutfitterSnapshot } from "@/extensions/economy/generators/outfitterShop";
import { setOutfitterCharacterId, useOutfitterState } from "@/extensions/economy/store/outfitterState";
import { tip } from "@/extensions/hostServices";
import { openDialog } from "@/extensions/hostUi";
import i18n from "@/i18n";

/** Opens the piece counter. UI only; the purchase itself stays in the generator. */
export function openOutfitter(characterId: number): boolean {
  if (!getOutfitterSnapshot(characterId)) {
    tip(i18n.t("messages.outfitterActions.outfitterSellsOnlyLiving"), false, "error");
    return false;
  }
  setOutfitterCharacterId(characterId);
  useOutfitterState.getState().refresh();
  openDialog("outfitter");
  return true;
}
