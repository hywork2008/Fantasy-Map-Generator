import { renderVectorDocument } from "@/city-editor/renderers/vector/documentSvg";
import { VECTOR_MAP_STYLES, type VectorMapStyle } from "@/city-editor/renderers/vector/mapStyles";
import { landUseShown } from "@/city-editor/services/landUseViewPreferences";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorStage } from "@/city-editor/types/vector/urban";
import { type EnvValues, envChoice, pageEnv } from "@/city-editor/utils/envDefaults";

const KEY = "fmg-city-editor:vector-map-style";
let session: VectorMapStyle | undefined;
let sessionOnly = false;

/** The style a browser that has chosen none draws the 2D map in; `VITE_CE_MAP_STYLE` overrides it. */
export const defaultVectorMapStyle = (env: EnvValues = pageEnv()): VectorMapStyle =>
  envChoice(env, "VITE_CE_MAP_STYLE", VECTOR_MAP_STYLES, "standard");

/** The chosen look of the 2D map: a display choice of this browser, never part of the city document. */
export function readVectorMapStyle(): VectorMapStyle {
  if (!sessionOnly)
    try {
      const raw = typeof localStorage === "undefined" ? session : localStorage.getItem(KEY);
      session = VECTOR_MAP_STYLES.find(style => style === raw);
    } catch {
      // Keep the page's choice when storage is unavailable.
    }
  return session ?? defaultVectorMapStyle();
}

export function writeVectorMapStyle(style: VectorMapStyle): void {
  session = style;
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(KEY, style);
  } catch {
    sessionOnly = true;
  }
}

/** The 2D map as the view choices show it: in the chosen style, with or without the open land. */
export function drawVectorMap(
  doc: VectorCityDocument,
  stage?: VectorStage,
  selection: { pathId?: string; segmentId?: string; houseId?: string; objectId?: string } = {}
): SVGSVGElement {
  return renderVectorDocument(
    landUseShown(doc),
    selection.pathId,
    selection.segmentId,
    stage,
    selection.houseId,
    selection.objectId,
    readVectorMapStyle()
  );
}

/**
 * Draws a shown map again when it is in another style than the chosen one, keeping its view, its selection and what
 * the tools have drawn on it. Null when it is up to date.
 */
export function restyledVectorMap(
  shown: SVGSVGElement,
  doc: VectorCityDocument,
  stage: VectorStage
): SVGSVGElement | null {
  if (shown.dataset.mapStyle === readVectorMapStyle()) return null;
  const next = drawVectorMap(doc, stage);
  for (const { name, value } of Array.from(shown.attributes))
    if (name !== "data-map-style") next.setAttribute(name, value);
  const selection = shown.querySelector("[data-vector-selection]");
  if (selection) next.querySelector("[data-vector-selection]")?.replaceWith(selection);
  // The drawing itself is the definitions and the framed content; the tools append theirs after them.
  for (const child of Array.from(shown.children))
    if (child.tagName.toLowerCase() !== "defs" && !child.hasAttribute("data-vector-frame")) next.append(child);
  return next;
}
