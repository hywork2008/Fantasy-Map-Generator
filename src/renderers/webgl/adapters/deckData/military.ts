import type { Color } from "@deck.gl/core";
import { color as parseColor } from "d3";
import type { FocusScope } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { isCellInScope } from "@/renderers/core/focusScope";
import type { MilitaryRegiment } from "@/types/models";
import type { DeckPosition } from "../deckGeometryTypes";
import { colorToRgba } from "./color";
import { isExternalMarkerIcon } from "./markers";

export type DeckMilitaryBoxPart = "main" | "unit" | "action";

export interface DeckMilitaryRegimentSymbol {
  id: string;
  kind: "military";
  regimentId: number;
  stateId: number;
  cellId: number;
  position: [number, number];
  totalPosition: [number, number];
  unitIconPosition: [number, number];
  unitImagePosition: [number, number];
  actionIconPosition: [number, number];
  width: number;
  height: number;
  size: number;
  angle: number;
  total: string;
  unitIcon: string;
  actionIcon: string;
  isExternalIcon: boolean;
}

export interface DeckMilitaryBoxPolygon {
  id: string;
  kind: "military";
  regimentId: number;
  stateId: number;
  cellId: number;
  part: DeckMilitaryBoxPart;
  polygon: DeckPosition[];
  fillColor: Color;
}

export function buildMilitaryRegimentSymbols(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  boxSize: number
): DeckMilitaryRegimentSymbol[] {
  const regiments: DeckMilitaryRegimentSymbol[] = [];
  for (const state of worldContext.pack.states) {
    if (!state.i || state.removed || (focusScope && state.i !== focusScope.stateId)) continue;
    for (const regiment of state.military ?? []) {
      if (!(regiment.a > 0)) continue;
      if (!isCellInScope(focusScope, regiment.cell)) continue;
      const size = Math.max(boxSize || 6, 1);
      const width = regiment.n ? size * 4 : size * 6;
      const height = size * 2;
      const left = regiment.x - width / 2;
      const top = regiment.y - size;
      const unitIcon = regiment.icon || getMilitaryEmblem(worldContext, regiment);
      regiments.push({
        id: `regiment-${state.i}-${regiment.i}`,
        kind: "military",
        regimentId: regiment.i,
        stateId: state.i,
        cellId: regiment.cell,
        position: [regiment.x, regiment.y],
        totalPosition: [regiment.x, regiment.y],
        unitIconPosition: [left - size, regiment.y],
        unitImagePosition: [left - height + height / 2, top + height / 2],
        actionIconPosition: [left + width + size, regiment.y],
        width,
        height,
        size,
        angle: regiment.angle ?? 0,
        total: formatMilitaryTotal(regiment.a, Boolean(regiment.n)),
        unitIcon,
        actionIcon: regiment.actionStatus === "battled" ? "🎯" : "🎪",
        isExternalIcon: isExternalMarkerIcon(unitIcon)
      });
    }
  }

  return regiments;
}

export function buildMilitaryBoxPolygons(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null,
  boxSize: number
): DeckMilitaryBoxPolygon[] {
  const boxes: DeckMilitaryBoxPolygon[] = [];
  for (const state of worldContext.pack.states) {
    if (!state.i || state.removed || (focusScope && state.i !== focusScope.stateId)) continue;
    const baseColor = state.color && state.color[0] === "#" ? state.color : "#999999";
    const darkerColor = parseColor(baseColor)?.darker().formatHex() ?? "#666666";
    const mainColor = colorToRgba(baseColor, "#999999", 0.9);
    const sideColor = colorToRgba(darkerColor, "#666666", 0.9);

    for (const regiment of state.military ?? []) {
      if (!(regiment.a > 0)) continue;
      if (!isCellInScope(focusScope, regiment.cell)) continue;
      const size = Math.max(boxSize || 6, 1);
      const width = regiment.n ? size * 4 : size * 6;
      const height = size * 2;
      const left = regiment.x - width / 2;
      const top = regiment.y - size;
      const angle = regiment.angle ?? 0;
      boxes.push(
        buildMilitaryBox(regiment, state.i, "main", left, top, width, height, angle, mainColor),
        buildMilitaryBox(regiment, state.i, "unit", left - height, top, height, height, angle, sideColor),
        buildMilitaryBox(regiment, state.i, "action", left + width, top, height, height, angle, sideColor)
      );
    }
  }

  return boxes;
}

function buildMilitaryBox(
  regiment: MilitaryRegiment,
  stateId: number,
  part: DeckMilitaryBoxPart,
  left: number,
  top: number,
  width: number,
  height: number,
  angle: number,
  fillColor: Color
): DeckMilitaryBoxPolygon {
  const polygon = rotatePolygon(
    [
      [left, top],
      [left + width, top],
      [left + width, top + height],
      [left, top + height]
    ],
    [regiment.x, regiment.y],
    angle
  );
  return {
    id: `regiment-${stateId}-${regiment.i}-${part}`,
    kind: "military",
    regimentId: regiment.i,
    stateId,
    cellId: regiment.cell,
    part,
    polygon,
    fillColor
  };
}

function rotatePolygon(points: DeckPosition[], origin: DeckPosition, angle: number): DeckPosition[] {
  if (!angle) return points;
  const radians = (angle * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const [originX, originY] = origin;
  return points.map(([x, y]) => {
    const dx = x - originX;
    const dy = y - originY;
    return [originX + dx * cos - dy * sin, originY + dx * sin + dy * cos];
  });
}

function formatMilitaryTotal(amount: number, naval: boolean): string {
  const threshold = naval ? 999 : 99999;
  if (amount <= threshold) return String(Math.round(amount));
  if (amount >= 1_000_000) return `${Math.round(amount / 100_000) / 10}M`;
  return `${Math.round(amount / 100) / 10}k`;
}

function getMilitaryEmblem(worldContext: Readonly<WorldContext>, regiment: MilitaryRegiment): string {
  if (regiment.isCapitalGuard) return "👑";
  if (regiment.n) {
    const navalUnit = worldContext.options.military?.find(unit => unit.type === "naval");
    return navalUnit?.icon ?? "🌊";
  }
  const units = Object.entries(regiment.u);
  if (!units.length) return "🔰";
  const [mainUnit] = units.sort((left, right) => right[1] - left[1])[0];
  const unit = worldContext.options.military?.find(item => item.name === mainUnit);
  return unit?.icon ?? "⚔️";
}
