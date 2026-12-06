import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/**
 * When a town's open land is split (ce-meshless-deferred-land-use.md §2): at once in the background after the town,
 * or only when asked for.
 */
export type LandUseMode = "background" | "on-demand";
export interface LandUseViewPreferences {
  landUseMode: LandUseMode;
  /** Whether the open land is drawn and exported as an image; a saved document keeps it either way. */
  visible: boolean;
}
const KEY = "fmg-city-editor:land-use-view";
const DEFAULTS: LandUseViewPreferences = { landUseMode: "background", visible: true };
let sessionOnly = false;
let session: LandUseViewPreferences = { ...DEFAULTS };

/** Local display choices never alter the city document. */
export function readLandUseViewPreferences(): LandUseViewPreferences {
  if (sessionOnly) return { ...session };
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(KEY);
    if (typeof localStorage !== "undefined" && raw === null) session = { ...DEFAULTS };
    if (raw) {
      const value = JSON.parse(raw);
      session = {
        landUseMode: value?.landUseMode === "on-demand" ? "on-demand" : "background",
        visible: value?.visible !== false
      };
    }
  } catch (error) {
    if (error instanceof SyntaxError) session = { ...DEFAULTS };
    // Keep the page's choices when storage is unavailable.
  }
  return { ...session };
}

export function writeLandUseViewPreferences(value: LandUseViewPreferences): void {
  session = { ...value };
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    sessionOnly = true;
    // The choice remains available to this page without persistent storage.
  }
}

const bare = new WeakMap<object, VectorCityDocument>();
/**
 * The document as drawn: without its open land while that is hidden (§4.3). The same object for the same document,
 * so views comparing documents by identity redraw only when it changes.
 */
export function landUseShown<T extends Readonly<VectorCityDocument>>(doc: T): T {
  if (!doc.environment?.landUse || readLandUseViewPreferences().visible) return doc;
  let shown = bare.get(doc);
  if (!shown) {
    const { landUse: _hidden, ...environment } = doc.environment;
    shown = { ...(doc as VectorCityDocument), environment };
    bare.set(doc, shown);
  }
  return shown as T;
}
