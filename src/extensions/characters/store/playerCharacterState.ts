import { playerCharacterStore } from "@/extensions/characters/state/playerCharacterStore";
import { bindStore } from "@/store/bindStore";

export * from "@/extensions/characters/state/playerCharacterStore";

/** React binding of the simulation-core store (docs/plan/simulation-core-separation.md S4). */
export const usePlayerCharacterState = bindStore(playerCharacterStore);
