import { color as parseColor } from "d3";
import type { FocusScope } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { isCellInScope } from "@/renderers/core/focusScope";
import type { FrontierFort } from "@/types/models";

export interface DeckFrontierFortSymbol {
  id: string;
  kind: "frontierFort";
  fortId: number;
  stateId: number;
  cellId: number;
  position: [number, number];
  textPosition: [number, number];
  size: number;
  icon: string;
  iconSize: number;
  fillColor: string;
  strokeColor: string;
  pin: string;
}

export function buildFrontierFortSymbols(
  worldContext: Readonly<WorldContext>,
  focusScope: FocusScope | null
): DeckFrontierFortSymbol[] {
  const { pack } = worldContext;
  return pack.frontierForts
    .filter((fort: FrontierFort) => !fort.hidden && isCellInScope(focusScope, fort.cell))
    .map(fort => {
      const stateColor = pack.states[fort.state]?.color;
      const fillColor = stateColor && stateColor[0] === "#" ? stateColor : "#999999";
      const strokeColor = parseColor(fillColor)?.darker().formatHex() ?? "#666666";
      const size = 22 + Math.min(fort.threatWeight, 2) * 6;

      return {
        id: `frontierFort-${fort.i}`,
        kind: "frontierFort" as const,
        fortId: fort.i,
        stateId: fort.state,
        cellId: fort.cell,
        position: [fort.x, fort.y],
        textPosition: [fort.x, fort.y - size / 2],
        size,
        icon: fort.icon,
        iconSize: 12,
        fillColor,
        strokeColor,
        pin: fort.pin
      };
    });
}
