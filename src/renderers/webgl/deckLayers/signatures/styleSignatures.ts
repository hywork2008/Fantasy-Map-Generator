import type {
  DeckBurgIconStyle,
  DeckEmblemType,
  DeckHeightStyle,
  DeckLabelStyle,
  DeckMarkerStyle
} from "../../adapters/deckDataAdapters";
import type { getPathDashStyles, getPathPaintStyles, LayerPaint } from "../../webglStyleExtractors";
import { hashNumber, hashString } from "./hashing";

/** Cache key parts of the paints and styles read from the presentation data. */

export function heightStyleSignature(style: DeckHeightStyle): string {
  return `${style.scheme ?? ""}:${style.opacity}:${style.includeOcean ? 1 : 0}`;
}

export function emblemStyleSignature(style: { opacity: number; sizes: Record<DeckEmblemType, number> }): string {
  return `${style.opacity}:${style.sizes.state}:${style.sizes.province}:${style.sizes.burg}`;
}

export function markerStyleSignature(style: DeckMarkerStyle): string {
  return `${style.pinnedOnly ? 1 : 0}:${style.rescale ? 1 : 0}:${style.scale}`;
}

export function labelStyleSignature(style: {
  state: DeckLabelStyle;
  burgLabels: Record<string, DeckLabelStyle>;
  visibleBurgGroups: ReadonlySet<string>;
}): string {
  let hash = 2166136261;
  hash = hashLabelStyle(hash, "states", style.state);
  for (const group of [...style.visibleBurgGroups].sort()) hash = hashString(hash, group);
  for (const group of Object.keys(style.burgLabels).sort()) {
    hash = hashLabelStyle(hash, group, style.burgLabels[group]);
  }
  return hash.toString();
}

function hashLabelStyle(hash: number, key: string, style: DeckLabelStyle): number {
  let next = hashString(hash, key);
  next = hashString(next, style.fill);
  next = hashNumber(next, style.opacity);
  next = hashNumber(next, style.size);
  next = hashNumber(next, style.dx);
  next = hashNumber(next, style.dy);
  next = hashString(next, style.fontFamily);
  next = hashString(next, style.haloColor);
  return next;
}

export function burgIconStyleSignature(style: {
  burgIcons: Record<string, DeckBurgIconStyle>;
  anchors: Record<string, DeckBurgIconStyle>;
  visibleGroups: ReadonlySet<string>;
}): string {
  let hash = 2166136261;
  for (const group of [...style.visibleGroups].sort()) hash = hashString(hash, group);
  hash = hashBurgIconStyleMap(hash, style.burgIcons);
  hash = hashBurgIconStyleMap(hash, style.anchors);
  return hash.toString();
}

function hashBurgIconStyleMap(hash: number, styles: Record<string, DeckBurgIconStyle>): number {
  let next = hash;
  for (const key of Object.keys(styles).sort()) {
    const style = styles[key];
    next = hashString(next, key);
    next = hashString(next, style.fill);
    next = hashNumber(next, style.opacity);
    next = hashNumber(next, style.size);
    next = hashString(next, style.icon);
  }
  return next;
}

export function paintSignature(values: Record<string, LayerPaint>): string {
  let hash = 2166136261;
  for (const key of Object.keys(values).sort()) {
    const paint = values[key];
    hash = hashString(hash, key);
    for (const value of paint.fill) hash = hashNumber(hash, value);
    for (const value of paint.stroke) hash = hashNumber(hash, value);
    hash = hashNumber(hash, paint.strokeWidth);
  }
  return hash.toString();
}

export function colorSignature(color: ArrayLike<number>): string {
  return Array.from(color).join(",");
}

export function pathDashStyleSignature(
  styles: ReturnType<typeof getPathDashStyles>,
  keys: ReadonlyArray<keyof ReturnType<typeof getPathDashStyles>>
): string {
  return keys.map(key => `${key}:${styles[key][0]},${styles[key][1]}`).join("|");
}

export function pathPaintStyleSignature(
  styles: ReturnType<typeof getPathPaintStyles>,
  keys: ReadonlyArray<keyof ReturnType<typeof getPathPaintStyles>>
): string {
  return keys.map(key => `${key}:${colorSignature(styles[key])}`).join("|");
}
