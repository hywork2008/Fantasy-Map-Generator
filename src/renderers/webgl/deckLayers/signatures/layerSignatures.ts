import { getOceanPathsCacheSize } from "@/renderers/ocean-layers";
import { addCellLayerKeys } from "./cellLayerKeys";
import { addLineLayerKeys } from "./lineLayerKeys";
import { featuresSignature } from "./mapRecordSignatures";
import { createSignatureContext, type SignatureInputs } from "./signatureContext";
import { paintSignature } from "./styleSignatures";
import { addSymbolLayerKeys } from "./symbolLayerKeys";
import { addWaterAndClimateKeys } from "./waterAndClimateKeys";

export interface LayerSignatures {
  background: string;
  land: string;
  landGeometrySignature: string;
  landMask: string;
  oceanDepth: string;
  byLayer: Record<string, string>;
}

/**
 * Only computes a `byLayer` signature (each an O(cells) hash) for currently active layers, and
 * reuses the paint/style objects `buildDeckLayers()` already read instead of recalling the
 * webglStyleExtractors.ts getters a second time — toggling one layer used to re-hash all ~24 keys.
 */
export function buildLayerSignatures(inputs: SignatureInputs): LayerSignatures {
  const context = createSignatureContext(inputs);
  addCellLayerKeys(context);
  addWaterAndClimateKeys(context);
  addSymbolLayerKeys(context);
  addLineLayerKeys(context);

  const { worldContext, styles, scope, geometry, landGeometry, revisionSignature } = context;
  const { pack, mapId, graphWidth, graphHeight } = worldContext;

  // The coastline layer always renders (not toggle-gated), so its signature is always needed.
  context.byLayer.coastline = revisionSignature(
    ["map.topology", "map.physical", "presentation.styles"],
    () => `${geometry()}|${featuresSignature(pack.features, "island")}|${paintSignature(styles.coastlinePaint)}`,
    "coastline"
  );

  return {
    background: revisionSignature(
      ["map.identity", "presentation.styles"],
      () => `${mapId}|${graphWidth}x${graphHeight}|${styles.oceanFill}`,
      `background:${styles.oceanFill}`
    ),
    land: revisionSignature(
      ["map.topology", "map.physical", "presentation.styles"],
      () => `${landGeometry()}|${styles.landFill}|${styles.cellLayerOpacities.landmass}`,
      `land:${styles.landFill}:${styles.cellLayerOpacities.landmass}`
    ),
    landGeometrySignature: landGeometry(),
    // geometry() is included so coastline/lake vertex edits (which move pack.vertices.p without
    // changing feature.vertices membership, so featuresSignature alone is unaffected) invalidate
    // the cached land mask polygon, matching the `land`/`byLayer.coastline` signatures above.
    landMask: revisionSignature(
      ["map.topology", "map.physical"],
      () =>
        `${geometry()}|${scope}|${featuresSignature(pack.features, "island")}|lakes:${featuresSignature(pack.features, "lake")}`,
      "land-mask"
    ),
    oceanDepth: revisionSignature(
      ["map.identity", "map.topology", "map.physical"],
      () => `ocean-depth|${mapId}|paths:${getOceanPathsCacheSize()}|${graphWidth}x${graphHeight}`,
      `ocean-depth|paths:${getOceanPathsCacheSize()}|${graphWidth}x${graphHeight}`
    ),
    byLayer: context.byLayer
  };
}
