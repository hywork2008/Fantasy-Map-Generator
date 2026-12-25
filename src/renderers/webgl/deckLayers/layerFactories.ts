import {
  MaskExtension,
  type MaskExtensionProps,
  PathStyleExtension,
  type PathStyleExtensionProps
} from "@deck.gl/extensions";
import { PathLayer, type PathLayerProps, SolidPolygonLayer, type SolidPolygonLayerProps } from "@deck.gl/layers";
import type { DeckCellPolygon, DeckPath, DeckRiverPolygon } from "../adapters/deckDataAdapters";

export const PATH_STYLE_EXTENSION = new PathStyleExtension({ dash: true, highPrecisionDash: true });

export const SOLID_DASH_ARRAY = [0, 0] as const;

export const LAND_MASK_ID = "fmg-webgl-land-mask";

const LAND_MASK_EXTENSION = new MaskExtension();

/**
 * PathLayer's constructor type does not infer extension props, so accept the combined props here
 * and retain the extension's typed getDashArray accessor at the call site.
 */
export function createDashedPathLayer(
  props: PathLayerProps<DeckPath> & PathStyleExtensionProps<DeckPath>
): PathLayer<DeckPath, PathStyleExtensionProps<DeckPath>> {
  return new PathLayer<DeckPath, PathStyleExtensionProps<DeckPath>>(props);
}

/** A land-derived polygon layer, clipped to the curved island outline when `masked`. */
export function createLandPolygonLayer<T extends DeckCellPolygon | DeckRiverPolygon>(
  masked: boolean,
  props: SolidPolygonLayerProps<T>
): SolidPolygonLayer<T> {
  return masked ? createLandMaskedPolygonLayer(props) : new SolidPolygonLayer<T>(props);
}

/** Applies the curved island mask to a land-derived polygon layer. */
function createLandMaskedPolygonLayer<T extends DeckCellPolygon | DeckRiverPolygon>(
  props: SolidPolygonLayerProps<T>
): SolidPolygonLayer<T, MaskExtensionProps> {
  const maskedProps: SolidPolygonLayerProps<T> & MaskExtensionProps = {
    ...props,
    extensions: [LAND_MASK_EXTENSION],
    maskId: LAND_MASK_ID,
    // A land cell may cross the coastline. Clip its fragments rather than only testing its anchor.
    maskByInstance: false
  };
  return new SolidPolygonLayer<T, MaskExtensionProps>(maskedProps);
}
