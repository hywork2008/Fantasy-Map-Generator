import type { FocusScope } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { isCellInScope } from "@/renderers/core/focusScope";
import { hasExternalIconFailed } from "@/renderers/webgl/externalIconFailureCache";
import type { Marker } from "@/types/models";

export interface DeckMarkerStyle {
  pinnedOnly: boolean;
  rescale: boolean;
  scale: number;
}

export interface DeckMarkerSymbol {
  id: string;
  kind: "marker";
  markerId: number;
  cellId: number;
  position: [number, number];
  textPosition: [number, number];
  imagePosition: [number, number];
  size: number;
  icon: string;
  iconSize: number;
  fillColor: string;
  strokeColor: string;
  pin: string;
  isExternalIcon: boolean;
}

export function buildMarkerSymbols(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  style: DeckMarkerStyle
): DeckMarkerSymbol[] {
  const markers = style.pinnedOnly
    ? worldContext.pack.markers.filter((marker: Marker) => marker.pinned)
    : worldContext.pack.markers;

  return markers
    .filter(marker => !marker.hidden && isCellInScope(focusScope, marker.cell))
    .map(marker => {
      const x = marker.x ?? worldContext.pack.cells.p[marker.cell]?.[0] ?? 0;
      const y = marker.y ?? worldContext.pack.cells.p[marker.cell]?.[1] ?? 0;
      const size = getMarkerSize(marker.size ?? 30, style);
      const rawIcon = marker.icon || "";
      const isExternal = isExternalMarkerIcon(rawIcon);
      // A previously failed (404/CORS-blocked) external image is treated like "no icon" rather
      // than left as a permanently broken image request — same fallback the marker already has
      // when it has no icon at all.
      const icon = isExternal && hasExternalIconFailed(rawIcon) ? "" : rawIcon;
      const dx = marker.dx ?? 50;
      const dy = marker.dy ?? 50;
      return {
        id: `marker-${marker.i}`,
        kind: "marker" as const,
        markerId: marker.i,
        cellId: marker.cell,
        position: [x, y],
        textPosition: [x - size / 2 + size * (dx / 100), y - size + size * (dy / 100)],
        imagePosition: [x - size / 2 + size * (dx / 200), y - size + size * (dy / 200)],
        size,
        icon,
        iconSize: marker.px ?? 12,
        fillColor: marker.fill ?? "#ffffff",
        strokeColor: marker.stroke ?? "#000000",
        pin: marker.pin ?? "bubble",
        isExternalIcon: isExternalMarkerIcon(icon)
      };
    });
}

function getMarkerSize(size: number, style: DeckMarkerStyle): number {
  return style.rescale ? Math.max(Math.round((size / 5 + 24 / Math.max(style.scale, 0.0001)) * 100) / 100, 1) : size;
}

export function isExternalMarkerIcon(icon: string): boolean {
  return icon.startsWith("http") || icon.startsWith("data:image");
}
