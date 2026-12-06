import { worldContext } from "@/context/worldContext";
import { mapSetting } from "@/simulation/mapOptions";
import { findGridCell } from "@/utils/graphUtils";
import { depthToMeters, heightToMeters } from "@/utils/height";
import { rn } from "@/utils/numberUtils";
import { findCell } from "./worldCellLookup";

/** Height of the cell under a map point in the chosen display unit (generators write it into marker legends). */
export function getFriendlyHeight([x, y]: [number, number]): string {
  const packH = worldContext.pack.cells.h[findCell(x, y)];
  const gridH = worldContext.grid.cells.h[findGridCell(x, y, worldContext.grid)];
  const h = packH < 20 ? gridH : packH;
  return getHeight(h);
}
export function getHeight(h: number, abs?: string): string {
  const unit = mapSetting("heightUnit");
  let unitRatio = 3.281;
  if (unit === "m") unitRatio = 1;
  else if (unit === "f") unitRatio = 0.5468;

  let height = -990;
  if (h >= 20) height = heightToMeters(h, mapSetting("heightExponent"));
  else if (h < 20 && h > 0) height = depthToMeters(h);

  if (abs) height = Math.abs(height);
  return `${rn(height * unitRatio)} ${unit}`;
}
