import type { DeckBurgIconType } from "../adapters/deckDataAdapters";

export const EMBLEM_ICON_URL = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128"><path fill="white" d="M64 6l46 16v35c0 31-19 53-46 65-27-12-46-34-46-65V22z"/></svg>'
)}`;

export const BURG_ICON_URLS: Record<DeckBurgIconType, string> = {
  burg: `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128"><circle fill="white" cx="64" cy="64" r="54"/></svg>'
  )}`,
  anchor: `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128"><path fill="white" d="M58 14h12v16h24v12H70v49c12-3 22-11 29-23l10 6c-10 21-26 33-45 39-19-6-35-18-45-39l10-6c7 12 17 20 29 23V42H34V30h24z"/></svg>'
  )}`
};

// A 1×1 transparent PNG used as a placeholder while real icon images are being loaded/rasterized.
// Must NOT be an SVG data URL: createImageBitmap() rejects SVGs without explicit natural dimensions
// (width/height attributes), which crashes the WebGL renderer and triggers SVG mode fallback.
export const EMPTY_ICON_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVQI12NgAAIABQAABjE+ibYAAAAASUVORK5CYII=";
