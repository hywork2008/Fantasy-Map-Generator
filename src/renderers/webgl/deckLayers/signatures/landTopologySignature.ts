import type { ViewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { getWebglTopicRevisionSignature, type WebglRevisionProjection } from "../../webglTopicRevisions";
import { nestedNumberListSignature, numberListSignature, pointListSignature, setSignature } from "./hashing";

export function getFocusScopeSignature(viewContext: Readonly<ViewContext>): string {
  const scope = viewContext.focusScope;
  if (!scope) return "all";
  return `${scope.kind}:${scope.id}:${scope.stateId}:${setSignature(scope.cellIds)}:${setSignature(scope.gridCellIds)}`;
}

/** Cache key shared by synchronous and asynchronously prepared land topology projections. */
export function getLandTopologySignature(
  worldContext: Readonly<WorldContext>,
  viewContext: Readonly<ViewContext>,
  revisionProjection: WebglRevisionProjection | undefined
): string {
  const { pack, mapId } = worldContext;
  const stableKey = `${mapId}|${getFocusScopeSignature(viewContext)}|selected:${viewContext.diplomacySelectedStateId ?? "none"}`;
  return getWebglTopicRevisionSignature(
    revisionProjection,
    stableKey,
    ["map.topology", "map.physical"],
    () =>
      `${pointListSignature(pack.vertices?.p)}|${nestedNumberListSignature(pack.cells?.v)}|h:${numberListSignature(
        pack.cells?.h
      )}`
  );
}
