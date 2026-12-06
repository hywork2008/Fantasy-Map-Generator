import { presentationData } from "./presentationData";

/**
 * Whether a map layer is shown, read from the canonical `PresentationData.activeLayers`
 * (the Layers panel store mirrors it). For code below the UI layer; React components keep
 * `store/layerUtils`. View state: the simulation core must not read it.
 */
export function layerIsOn(toggleId: string): boolean {
  return presentationData.activeLayers[toggleId] === true;
}
