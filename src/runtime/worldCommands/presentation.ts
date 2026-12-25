import {
  applyPresentationPatch,
  OVERLAY_SELECTOR_BY_ID,
  OVERLAY_STYLE_SELECTORS,
  type PresentationData,
  type PresentationPatch
} from "../presentationData";
import type { LegacyMutationOutcome } from "./commit";

export interface PresentationPatchCommand {
  readonly type: "presentation.patch";
  readonly payload: PresentationPatch;
}

export function patchPresentation(
  presentation: PresentationData,
  request: PresentationPatch
): LegacyMutationOutcome<void> {
  const stylesChanged =
    Object.entries(request.styles ?? {}).some(([selector, attributes]) =>
      Object.entries(attributes).some(([attribute, value]) => presentation.styles[selector]?.[attribute] !== value)
    ) ||
    Object.entries(request.overlays ?? {}).some(([id, attributes]) => {
      const selector = OVERLAY_SELECTOR_BY_ID[id];
      if (!selector) return false;
      return Object.entries(attributes).some(
        ([attribute, value]) => presentation.styles[selector]?.[attribute] !== value
      );
    });
  const layersChanged =
    Object.entries(request.activeLayers ?? {}).some(([id, visible]) => presentation.activeLayers[id] !== visible) ||
    (request.layerOrder !== undefined &&
      (presentation.layerOrder.length !== request.layerOrder.length ||
        presentation.layerOrder.some((id, index) => id !== request.layerOrder?.[index])));
  const presetChanged = request.stylePreset !== undefined && presentation.stylePreset !== request.stylePreset;
  const labelsChanged = Object.entries(request.labels ?? {}).some(([id, attributes]) =>
    Object.entries(attributes).some(([attribute, value]) => presentation.labels[id]?.[attribute] !== value)
  );
  const overlaysChanged =
    Object.entries(request.overlays ?? {}).some(([id, attributes]) =>
      Object.entries(attributes).some(([attribute, value]) => presentation.overlays[id]?.[attribute] !== value)
    ) ||
    Object.entries(request.styles ?? {}).some(([selector, attributes]) => {
      const overlayId = OVERLAY_STYLE_SELECTORS[selector];
      if (!overlayId) return false;
      return Object.entries(attributes).some(
        ([attribute, value]) => presentation.overlays[overlayId]?.[attribute] !== value
      );
    });
  const changed = applyPresentationPatch(presentation, request);
  return {
    result: undefined,
    topics: changed
      ? [
          ...(stylesChanged || presetChanged ? (["presentation.styles"] as const) : []),
          ...(layersChanged ? (["presentation.layers"] as const) : []),
          ...(labelsChanged ? (["presentation.labels"] as const) : []),
          ...(overlaysChanged ? (["presentation.overlays"] as const) : [])
        ]
      : []
  };
}
