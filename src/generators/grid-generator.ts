import Alea from "alea";
import Delaunator from "delaunator";
import { appServices } from "@/context/appServices";
import { viewContext } from "@/context/viewContext";
import { worldContext } from "@/context/worldContext";
import { generationRequestStore } from "@/state/generationRequestStore";
import type { Grid, GridCells } from "@/types/Grid";
import { createTypedArray } from "@/utils/arrayUtils";
import { TIME } from "@/utils/debug";
import { densityCellsForPoints, type GridMapScope } from "@/utils/mapScope";
import { rn } from "@/utils/numberUtils";
import { type Cells, type Point, type Vertices, Voronoi } from "./voronoi";

/**
 * Get boundary points on a regular square grid
 * @param {number} width - The width of the area
 * @param {number} height - The height of the area
 * @param {number} spacing - The spacing between points
 * @returns {Array} - An array of boundary points
 */
const getBoundaryPoints = (width: number, height: number, spacing: number): Point[] => {
  const offset = rn(-1 * spacing);
  const bSpacing = spacing * 2;
  const w = width - offset * 2;
  const h = height - offset * 2;
  const numberX = Math.ceil(w / bSpacing) - 1;
  const numberY = Math.ceil(h / bSpacing) - 1;
  const points: Point[] = [];

  for (let i = 0.5; i < numberX; i++) {
    const x = Math.ceil((w * i) / numberX + offset);
    points.push([x, offset], [x, h + offset]);
  }

  for (let i = 0.5; i < numberY; i++) {
    const y = Math.ceil((h * i) / numberY + offset);
    points.push([offset, y], [w + offset, y]);
  }

  return points;
};

/**
 * Get points on a jittered square grid
 * @param {number} width - The width of the area
 * @param {number} height - The height of the area
 * @param {number} spacing - The spacing between points
 * @returns {Array} - An array of jittered grid points
 */
const getJitteredGrid = (width: number, height: number, spacing: number): Point[] => {
  const radius = spacing / 2; // square radius
  const jittering = radius * 0.9; // max deviation
  const doubleJittering = jittering * 2;
  const jitter = () => Math.random() * doubleJittering - jittering;

  const points: Point[] = [];
  for (let y = radius; y < height; y += spacing) {
    for (let x = radius; x < width; x += spacing) {
      const xj = Math.min(rn(x + jitter(), 2), width);
      const yj = Math.min(rn(y + jitter(), 2), height);
      points.push([xj, yj]);
    }
  }
  return points;
};

/** A Province/Islet-scope grid: fewer cells on a shrunken canvas at full-map density. */
export interface ScopedGridRequest {
  cellsDesired: number;
  scope: GridMapScope;
}

/**
 * Places points on a jittered grid and calculates spacing and cell counts
 * @param {number} graphWidth - The width of the graph
 * @param {number} graphHeight - The height of the graph
 * @returns {Object} - An object containing spacing, cellsDesired, boundary points, grid points, cellsX, and cellsY
 */
const placePoints = (
  graphWidth: number,
  graphHeight: number,
  cellsDesiredOverride?: number
): {
  spacing: number;
  cellsDesired: number;
  boundary: Point[];
  points: Point[];
  cellsX: number;
  cellsY: number;
} => {
  TIME && console.time("placePoints");
  const { points: pointsOpt } = generationRequestStore.getState();
  const cellsDesired = cellsDesiredOverride ?? densityCellsForPoints(pointsOpt);
  const spacing = rn(Math.sqrt((graphWidth * graphHeight) / cellsDesired), 2); // spacing between points before jittering

  const boundary = getBoundaryPoints(graphWidth, graphHeight, spacing);
  const points = getJitteredGrid(graphWidth, graphHeight, spacing); // points of jittered square grid
  const cellCountX = Math.floor((graphWidth + 0.5 * spacing - 1e-10) / spacing); // number of cells in x direction
  const cellCountY = Math.floor((graphHeight + 0.5 * spacing - 1e-10) / spacing); // number of cells in y direction
  TIME && console.timeEnd("placePoints");

  return {
    spacing,
    cellsDesired,
    boundary,
    points,
    cellsX: cellCountX,
    cellsY: cellCountY
  };
};

/**
 * Checks if the grid needs to be regenerated based on desired parameters
 * @param {Object} grid - The current grid object
 * @param {string} expectedSeed - The expected seed value
 * @param {number} graphWidth - The width of the graph
 * @param {number} graphHeight - The height of the graph
 * @returns {boolean} - True if the grid should be regenerated, false otherwise
 */
export const shouldRegenerateGrid = (
  grid: Grid | null | undefined,
  expectedSeed: string | undefined,
  graphWidth: number,
  graphHeight: number,
  scoped?: ScopedGridRequest | null
) => {
  if (!grid) return true;
  if (expectedSeed && expectedSeed !== grid.seed) return true;

  const { points: pointsOpt } = generationRequestStore.getState();
  const cellsDesired = scoped?.cellsDesired ?? densityCellsForPoints(pointsOpt);
  if (cellsDesired !== grid.cellsDesired) return true;
  if (JSON.stringify(scoped?.scope ?? null) !== JSON.stringify(grid.scope ?? null)) return true;

  const newSpacing = rn(Math.sqrt((graphWidth * graphHeight) / cellsDesired), 2);
  const newCellsX = Math.floor((graphWidth + 0.5 * newSpacing - 1e-10) / newSpacing);
  const newCellsY = Math.floor((graphHeight + 0.5 * newSpacing - 1e-10) / newSpacing);

  return grid.spacing !== newSpacing || grid.cellsX !== newCellsX || grid.cellsY !== newCellsY;
};

/**
 * Generates a Voronoi grid based on jittered grid points
 * @returns {Object} - The generated grid object containing spacing, cellsDesired, boundary, points, cellsX, cellsY, cells, vertices, and seed
 */
export const generateGrid = (
  seed: string,
  graphWidth: number,
  graphHeight: number,
  scoped?: ScopedGridRequest | null
): Grid => {
  Math.random = Alea(seed); // reset PRNG
  const { spacing, cellsDesired, boundary, points, cellsX, cellsY } = placePoints(
    graphWidth,
    graphHeight,
    scoped?.cellsDesired
  );
  const { cells, vertices } = calculateVoronoi(points, boundary);
  return {
    ...(scoped ? { scope: scoped.scope } : {}),
    spacing,
    cellsDesired,
    boundary,
    points,
    cellsX,
    cellsY,
    cells: cells as GridCells, // generation pipeline adds h, t, f, temp, prec, currentAngle, currentSpeed, waterTemp later
    vertices,
    seed,
    features: [] // populated by features generator
  };
};

/**
 * Calculates the Voronoi diagram from given points and boundary
 * @param {Array} points - The array of points for Voronoi calculation
 * @param {Array} boundary - The boundary points to clip the Voronoi cells
 * @returns {Object} - An object containing Voronoi cells and vertices
 */
export const calculateVoronoi = (points: Point[], boundary: Point[]): { cells: Cells; vertices: Vertices } => {
  TIME && console.time("calculateDelaunay");
  const allPoints = points.concat(boundary);
  const delaunay = Delaunator.from(allPoints);
  TIME && console.timeEnd("calculateDelaunay");

  TIME && console.time("calculateVoronoi");
  const voronoi = new Voronoi(worldContext, viewContext, appServices, delaunay, allPoints, points.length);

  const cells = voronoi.cells;
  cells.i = createTypedArray({
    maxValue: points.length,
    length: points.length
  }).map((_, i) => i) as Uint32Array; // array of indexes
  const vertices = voronoi.vertices;
  TIME && console.timeEnd("calculateVoronoi");

  return { cells, vertices };
};
