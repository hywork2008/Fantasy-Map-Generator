import type { AppServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import type { DeathWindow } from "@/generators/populationLossTracker";
import type { DeckLandMaskPolygon } from "../adapters/deckDataAdapters";
import type { FlatLandTopology } from "../flatLandTopology";
import type { WebglRevisionProjection } from "../webglTopicRevisions";
import type { DeckLayerStyles } from "./layerStyles";
import type { LayerSignatures } from "./signatures/layerSignatures";

export interface BuildDeckLayersOptions {
  readonly includeLabels?: boolean;
  readonly includeBurgIcons?: boolean;
  readonly includeRoutes?: boolean;
  /** O(1) cache invalidation for data written through WorldRuntime. */
  readonly revisionProjection?: WebglRevisionProjection;
}

/** One build of the layers: what every group of layers reads. */
export interface DeckLayerContext {
  readonly worldContext: Readonly<WorldContext>;
  readonly viewContext: Readonly<ViewContext>;
  readonly appServices: AppServices;
  readonly options: BuildDeckLayersOptions;
  readonly activeLayers: Readonly<Record<string, boolean>>;
  readonly styles: DeckLayerStyles;
  readonly signatures: LayerSignatures;
  /** The time window the Population Overview has selected for the combat deaths. */
  readonly combatDeathWindow: DeathWindow;
  /** The land topology all land overlays share; see `resolveLandTopology`. */
  readonly landCells: FlatLandTopology;
  /** Belongs at the end of the signature of any layer data made from `landCells`. */
  readonly landTopologySuffix: string;
  readonly landMaskPolygons: DeckLandMaskPolygon[];
  readonly hasLandMask: boolean;
}
