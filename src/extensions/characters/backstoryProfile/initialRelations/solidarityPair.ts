/** What the parts of the first political regard look at. */

import type { Character, CharacterRoleClass } from "@/extensions/characters/characterTypes";

export interface SolidarityPair {
  readonly from: Character;
  readonly to: Character;
  /** Personality of `from`, with compassion as felt toward `to`. */
  readonly fp: Character["personality"];
  /** Personality of `to`, with compassion as felt toward `from`. */
  readonly tp: Character["personality"];
  readonly fromClass: CharacterRoleClass;
  readonly toClass: CharacterRoleClass;
}
