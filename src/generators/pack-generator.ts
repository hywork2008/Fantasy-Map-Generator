import { polygonArea } from "d3";
import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { bindExtensionStateSlices } from "@/runtime/extensionStateSlices";
import { bindSimulationCellColumns } from "@/runtime/simulationCellColumns";
import { createTypedArray, getPackPolygon, rn, TYPED_ARRAY_MAX_VALUES } from "@/utils";
import { TIME } from "@/utils/debug";
import { calculateVoronoi } from "./grid-generator";

const UINT16_MAX = TYPED_ARRAY_MAX_VALUES.UINT16_MAX;

/**
 * Builds the packed graph (`pack.cells`, `pack.vertices`) from the grid: land and coastal water
 * cells are kept, coast lines get extra points, and deep ocean is thinned.
 */
export function reGraph() {
  TIME && console.time("reGraph");
  const { cells: gridCells, points, features } = worldContext.grid;
  const newCells: { p: [number, number][]; g: number[]; h: number[] } = { p: [], g: [], h: [] };
  const spacing2 = worldContext.grid.spacing * worldContext.grid.spacing;

  for (const i of gridCells.i) {
    const height = gridCells.h[i];
    const type = gridCells.t[i];

    if (height < 20 && type !== -1 && type !== -2) continue;
    if (type === -2 && (i % 4 === 0 || features[gridCells.f[i]].type === "lake")) continue;

    const [x, y] = points[i];
    addNewPoint(i, x, y, height);

    if (type === 1 || type === -1) {
      if (gridCells.b[i]) continue;
      gridCells.c[i].forEach((e: number) => {
        if (i > e) return;
        if (gridCells.t[e] === type) {
          const dy = y - points[e][1];
          const dx = x - points[e][0];
          const dist2 = dy * dy + dx * dx;
          if (dist2 < spacing2) return;
          const x1 = rn((x + points[e][0]) / 2, 1);
          const y1 = rn((y + points[e][1]) / 2, 1);
          addNewPoint(i, x1, y1, height);
        }
      });
    }
  }

  function addNewPoint(i: number, x: number, y: number, height: number) {
    newCells.p.push([x, y]);
    newCells.g.push(i);
    newCells.h.push(height);
  }

  const { cells: packCells, vertices } = calculateVoronoi(newCells.p, worldContext.grid.boundary);
  worldContext.pack.vertices = vertices as typeof worldContext.pack.vertices;
  worldContext.pack.cells = packCells as typeof worldContext.pack.cells;
  // `pack.cells` is replaced by the legacy graph builder. Reattach the
  // compatibility adapter so dynamic columns remain simulation-owned.
  bindSimulationCellColumns(worldContext, simulationContext);
  bindExtensionStateSlices(worldContext, simulationContext);
  worldContext.pack.cells.p = newCells.p;
  worldContext.pack.cells.g = createTypedArray({
    maxValue: worldContext.grid.points.length,
    from: newCells.g
  }) as typeof worldContext.pack.cells.g;
  worldContext.pack.cells.h = createTypedArray({
    maxValue: 100,
    from: newCells.h
  }) as typeof worldContext.pack.cells.h;
  worldContext.pack.cells.area = createTypedArray({ maxValue: UINT16_MAX, length: packCells.i.length }).map(
    (_: unknown, cellId: number) => {
      const area = Math.abs(polygonArea(getPackPolygon(cellId, worldContext.pack)));
      return Math.min(area, UINT16_MAX);
    }
  );

  TIME && console.timeEnd("reGraph");
}
