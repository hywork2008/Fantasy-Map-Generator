import type { Character } from "@/extensions/characters/characterTypes";
import { getWorldContext } from "@/extensions/nobility/nobilityContext";

let indexedArray: readonly (Character | undefined)[] | undefined;
let indexedLength = -1;
let index = new Map<number, Character>();

/**
 * Living character by id. Governance, rebellion and feud passes look up a holder for every holding
 * several times a tick; a linear `pack.characters.find` per lookup made the annual AI pass quadratic.
 * The index is rebuilt whenever the array is replaced or grows, and each hit is re-checked.
 */
export function findLivingCharacter(characterId: number | undefined): Character | undefined {
  if (characterId === undefined) return undefined;
  const characters = getWorldContext().pack.characters ?? [];
  if (characters !== indexedArray || characters.length !== indexedLength) {
    index = new Map();
    for (const character of characters) if (character) index.set(character.i, character);
    indexedArray = characters;
    indexedLength = characters.length;
  }
  const hit = index.get(characterId);
  if (hit && hit.i === characterId) return hit.dead ? undefined : hit;
  const found = characters.find(c => c?.i === characterId);
  if (found) index.set(characterId, found);
  return found && !found.dead ? found : undefined;
}
