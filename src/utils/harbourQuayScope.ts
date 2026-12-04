import type { HarbourQuayScope, WorldOptions } from "../types/WorldState";

/** docs/plan/fmg-harbour-model.md H2: the quay may lie on the drawn shore of an adjacent water cell. */
export const DEFAULT_HARBOUR_QUAY_SCOPE: HarbourQuayScope = "cellAndAdjacentWater";

/** The map's quay scope; maps saved before the option existed use the default. */
export function harbourQuayScope(
  options: Readonly<Pick<WorldOptions, "harbourQuayScope">> | undefined
): HarbourQuayScope {
  return options?.harbourQuayScope === "homeCell" ? "homeCell" : DEFAULT_HARBOUR_QUAY_SCOPE;
}
