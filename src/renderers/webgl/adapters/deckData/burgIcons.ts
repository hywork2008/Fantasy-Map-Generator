import type { Color } from "@deck.gl/core";
import type { FocusScope } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { isCellInScope } from "@/renderers/core/focusScope";
import { getCachedBurgIconRaster } from "@/renderers/webgl/burgIconRasterCache";
import type { Burg, BurgGroup } from "@/types/models";
import { getPortAnchorPosition } from "@/utils";
import { colorToRgba } from "./color";

export type DeckBurgIconType = "burg" | "anchor";

export interface DeckBurgIconStyle {
  fill: string;
  opacity: number;
  size: number;
  /** SVG `data-icon` href, e.g. "#icon-circle" or "#icon-watabou-capital". */
  icon: string;
}

export interface DeckBurgIconSymbol {
  id: string;
  kind: "burgIcon";
  type: DeckBurgIconType;
  burgId: number;
  cellId: number;
  group: string;
  position: [number, number];
  size: number;
  color: Color;
  /** Rasterized data-icon symbol as a data URI, or null while it's still being generated. */
  iconUrl: string | null;
  /** True to tint iconUrl via `color` (monochrome glyph); false to show its own baked-in colors. */
  mask: boolean;
}

/** Geometry-neutral burg icon data for real 3D renderers. */
export type LowPolyBurgShape = "sphere" | "cube" | "anchor";

export interface LowPolyBurgSymbol {
  id: string;
  burgId: number;
  cellId: number;
  /** Source burg population, retained for population-driven 3D presentation effects. */
  population: number | undefined;
  group: string;
  type: DeckBurgIconType;
  shape: LowPolyBurgShape;
  position: [number, number];
  /** Map-space radius/half-size used when composing an instance transform. */
  size: number;
  color: string;
  opacity: number;
}

const DEFAULT_BURG_ICON_STYLE: DeckBurgIconStyle = { fill: "#3e3e4b", opacity: 1, size: 4, icon: "#icon-circle" };

const DEFAULT_ANCHOR_ICON_STYLE: DeckBurgIconStyle = { fill: "#ffffff", opacity: 1, size: 1, icon: "#icon-anchor" };

export function buildBurgIconSymbols(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  styles: {
    burgIcons: Record<string, DeckBurgIconStyle>;
    anchors: Record<string, DeckBurgIconStyle>;
    visibleGroups: ReadonlySet<string>;
  }
): DeckBurgIconSymbol[] {
  const icons: DeckBurgIconSymbol[] = [];
  for (const burg of worldContext.pack.burgs) {
    if (!burg.i || burg.removed || !isCellInScope(focusScope, burg.cell)) continue;
    const group = burg.group || getBurgGroupName(worldContext, burg);
    if (!styles.visibleGroups.has(group)) continue;

    const iconStyle = styles.burgIcons[group] ?? styles.burgIcons.town ?? DEFAULT_BURG_ICON_STYLE;
    const iconRaster = getCachedBurgIconRaster(iconStyle.icon);
    icons.push({
      id: `burg-${burg.i}`,
      kind: "burgIcon",
      type: "burg",
      burgId: burg.i,
      cellId: burg.cell,
      group,
      position: [burg.x, burg.y],
      size: iconStyle.size,
      color:
        iconRaster && !iconRaster.mask
          ? colorToRgba("#ffffff", "#ffffff", iconStyle.opacity)
          : colorToRgba(iconStyle.fill, "#3e3e4b", iconStyle.opacity),
      iconUrl: iconRaster?.url ?? null,
      mask: iconRaster?.mask ?? true
    });

    if (!burg.port) continue;
    const anchorStyle = styles.anchors[group] ?? styles.anchors.town ?? DEFAULT_ANCHOR_ICON_STYLE;
    const anchorRaster = getCachedBurgIconRaster(anchorStyle.icon);
    const anchorPosition = getPortAnchorPosition(worldContext.pack, burg);
    icons.push({
      id: `anchor-${burg.i}`,
      kind: "burgIcon",
      type: "anchor",
      burgId: burg.i,
      cellId: burg.cell,
      group,
      position: anchorPosition,
      size: anchorStyle.size,
      color:
        anchorRaster && !anchorRaster.mask
          ? colorToRgba("#ffffff", "#ffffff", anchorStyle.opacity)
          : colorToRgba(anchorStyle.fill, "#ffffff", anchorStyle.opacity),
      iconUrl: anchorRaster?.url ?? null,
      mask: anchorRaster?.mask ?? true
    });
  }

  return icons;
}

/**
 * Builds the same visible burg/port set as the 2D icon adapter, but deliberately does not
 * rasterize SVG symbols. Mesh mode uses these descriptors to choose small shared geometries.
 */
export function buildLowPolyBurgSymbols(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  styles: {
    burgIcons: Record<string, DeckBurgIconStyle>;
    anchors: Record<string, DeckBurgIconStyle>;
    visibleGroups: ReadonlySet<string>;
  }
): LowPolyBurgSymbol[] {
  const icons: LowPolyBurgSymbol[] = [];
  for (const burg of worldContext.pack.burgs) {
    if (!burg.i || burg.removed || !isCellInScope(focusScope, burg.cell)) continue;
    const group = burg.group || getBurgGroupName(worldContext, burg);
    if (!styles.visibleGroups.has(group)) continue;

    const iconStyle = styles.burgIcons[group] ?? styles.burgIcons.town ?? DEFAULT_BURG_ICON_STYLE;
    icons.push({
      id: `burg-${burg.i}`,
      burgId: burg.i,
      cellId: burg.cell,
      population: burg.population,
      group,
      type: "burg",
      shape: getLowPolyBurgShape(iconStyle.icon, "burg"),
      position: [burg.x, burg.y],
      size: Math.max(0.6, iconStyle.size * 0.2),
      color: iconStyle.fill,
      opacity: iconStyle.opacity
    });

    if (!burg.port) continue;
    const anchorStyle = styles.anchors[group] ?? styles.anchors.town ?? DEFAULT_ANCHOR_ICON_STYLE;
    const anchorPosition = getPortAnchorPosition(worldContext.pack, burg);
    icons.push({
      id: `anchor-${burg.i}`,
      burgId: burg.i,
      cellId: burg.cell,
      population: burg.population,
      group,
      type: "anchor",
      shape: "anchor",
      position: anchorPosition,
      size: Math.max(0.45, anchorStyle.size * 0.32),
      color: anchorStyle.fill,
      opacity: anchorStyle.opacity
    });
  }
  return icons;
}

function getLowPolyBurgShape(icon: string, type: DeckBurgIconType): LowPolyBurgShape {
  if (type === "anchor" || icon.includes("anchor")) return "anchor";
  return /square|castle|capital|fort/.test(icon) ? "cube" : "sphere";
}

function getBurgGroupName(worldContext: Readonly<WorldContext>, burg: Burg): string {
  const groups = worldContext.options.burgs?.groups as BurgGroup[] | undefined;
  if (burg.capital) return "capital";
  return groups?.find(group => group.name === burg.group)?.name ?? "town";
}
