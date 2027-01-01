/**
 * Lays imported areas over the land and puts imported towns on it (docs/plan/geojson-importer.md §5.2-§5.4).
 * Pure: the pack is only read; the results name areas and towns by their place in the lists.
 */
import FlatQueue from "flatqueue";
import { HeightThreshold } from "@/data/constants";
import { MIN_NAVIGABLE_FLUX } from "@/data/waterNavigation";
import { lakeCanHostPorts } from "@/services/lakePorts";
import type {
  AreaIssue,
  AreaPart,
  FillOptions,
  ImportArea,
  ImportTown,
  StateImportOptions,
  StateImportResult,
  TownIssue,
  TownPlacement
} from "@/types/geoJsonImport";
import type { PackedGraph } from "@/types/PackedGraph";
import { findAllCellsInRadius, getPackQuadtree } from "@/utils/graphUtils";
import { distanceToPart, isInsidePart, partCenter } from "./geoJsonProjection";

export const DEFAULT_FILL_OPTIONS: FillOptions = {
  mode: "nearest-within-km",
  maxCoastFillKm: 50,
  fillIsolatedIslands: true,
  maxIslandFillKm: 30,
  maxIslandCells: 20
};

export const DEFAULT_STATE_IMPORT_OPTIONS: StateImportOptions = {
  fill: DEFAULT_FILL_OPTIONS,
  maxBurgSnapKm: 50,
  ensureCapitalCell: true,
  minStateCells: 1
};

/** Whether a cell may go to an area: a province keeps to its state, a merge keeps off locked states. */
export type CanOwn = (cell: number, area: number) => boolean;
const anyCell: CanOwn = () => true;

export const isLand = (pack: PackedGraph, cell: number) => pack.cells.h[cell] >= HeightThreshold.WATER_MAX_HEIGHT;

/**
 * Gives each land cell whose centre lies in a polygon to an area; 0 for none, else the area's index + 1.
 * Where parts overlap the higher priority wins, then the smaller part, so an enclave is not lost in the
 * realm around it, then the earlier area.
 */
export function assignAreas(pack: PackedGraph, areas: readonly ImportArea[], canOwn: CanOwn = anyCell): Uint16Array {
  const { cells } = pack;
  const owner = new Uint16Array(cells.i.length);
  const parts = areas
    .flatMap(({ parts, priority = 0 }, area) => parts.map(part => ({ part, priority, area })))
    .sort((a, b) => b.priority - a.priority || a.part.netArea - b.part.netArea || a.area - b.area);
  for (const cell of cells.i) {
    if (!isLand(pack, cell)) continue;
    const [x, y] = cells.p[cell];
    const found = parts.find(({ part, area }) => isInsidePart(part, x, y) && canOwn(cell, area));
    if (found) owner[cell] = found.area + 1;
  }
  return owner;
}

/** Spreads the areas over unassigned land of their own landmass, nearest first, up to a distance. */
function spreadOverLand(pack: PackedGraph, owner: Uint16Array, maxPixels: number, canOwn: CanOwn): void {
  const { cells } = pack;
  const queue = new FlatQueue<{ cell: number; from: number }>();
  const offerNeighbours = (from: number, distance: number) => {
    const [x, y] = cells.p[from];
    for (const cell of cells.c[from]) {
      if (owner[cell] || !isLand(pack, cell) || cells.f[cell] !== cells.f[from]) continue;
      const reached = distance + Math.hypot(cells.p[cell][0] - x, cells.p[cell][1] - y);
      if (reached <= maxPixels) queue.push({ cell, from }, reached);
    }
  };
  for (const cell of cells.i) if (owner[cell]) offerNeighbours(cell, 0);
  while (queue.length) {
    const distance = queue.peekValue() as number;
    const { cell, from } = queue.pop() as { cell: number; from: number };
    if (owner[cell] || !canOwn(cell, owner[from] - 1)) continue;
    owner[cell] = owner[from];
    offerNeighbours(cell, distance);
  }
}

/** Gives each small landmass no area has reached to the area with the nearest polygon, up to a distance. */
function fillIslands(
  pack: PackedGraph,
  areas: readonly ImportArea[],
  owner: Uint16Array,
  maxPixels: number,
  maxCells: number,
  canOwn: CanOwn
): void {
  const { cells } = pack;
  const islands = new Map<number, number[]>();
  const reached = new Set<number>();
  for (const cell of cells.i) {
    if (!isLand(pack, cell)) continue;
    const feature = cells.f[cell];
    if (owner[cell]) reached.add(feature);
    else if (islands.has(feature)) islands.get(feature)?.push(cell);
    else islands.set(feature, [cell]);
  }
  for (const [feature, island] of islands) {
    if (reached.has(feature) || island.length > maxCells) continue;
    let nearest = -1;
    let best = maxPixels;
    areas.forEach((area, index) => {
      if (!island.every(cell => canOwn(cell, index))) return;
      for (const part of area.parts) {
        for (const cell of island) {
          const [x, y] = cells.p[cell];
          if (x < part.minX - best || x > part.maxX + best || y < part.minY - best || y > part.maxY + best) continue;
          const distance = distanceToPart(part, x, y);
          if (distance > best || (distance === best && nearest >= 0)) continue;
          best = distance;
          nearest = index;
        }
      }
    });
    if (nearest >= 0) for (const cell of island) owner[cell] = nearest + 1;
  }
}

/** Closes the gaps between the file's coast and the map's, in place (§5.3). Straits are never crossed by land. */
export function fillUnassigned(
  pack: PackedGraph,
  areas: readonly ImportArea[],
  owner: Uint16Array,
  kmPerPixel: number,
  options: FillOptions,
  canOwn: CanOwn = anyCell
): void {
  if (options.mode === "neutral") return;
  spreadOverLand(pack, owner, options.maxCoastFillKm / kmPerPixel, canOwn);
  if (options.fillIsolatedIslands)
    fillIslands(pack, areas, owner, options.maxIslandFillKm / kmPerPixel, options.maxIslandCells, canOwn);
}

/** Water feature a town on the cell could have a port on: the sea, or a lake large enough to sail; else 0. */
export function portFeature(pack: PackedGraph, cell: number): number {
  const { cells, features } = pack;
  const haven = cells.haven[cell];
  if (!haven) return 0;
  const id = cells.f[haven];
  const feature = features[id];
  if (feature?.type === "ocean") return id;
  return feature?.type === "lake" && lakeCanHostPorts(feature, cells.i.length) ? id : 0;
}

const isOnNavigableRiver = ({ cells }: PackedGraph, cell: number) =>
  Boolean(cells.r?.[cell]) && cells.fl?.[cell] >= MIN_NAVIGABLE_FLUX;

/** For each area the town that is its capital, or -1; the other claimants are ordinary towns. */
function chooseCapitals(towns: readonly ImportTown[], areaCount: number): { capitals: number[]; others: number[] } {
  const capitals = new Array<number>(areaCount).fill(-1);
  const others: number[] = [];
  towns.forEach(({ capital, area, priority = 0, population = 0 }, index) => {
    if (!capital || area === undefined) return;
    const rival = towns[capitals[area]];
    const wins =
      !rival ||
      priority > (rival.priority ?? 0) ||
      (priority === (rival.priority ?? 0) && population > (rival.population ?? 0));
    if (wins && rival) others.push(capitals[area]);
    if (wins) capitals[area] = index;
    else others.push(index);
  });
  return { capitals, others };
}

interface TownWork {
  readonly pack: PackedGraph;
  readonly owner: Uint16Array;
  readonly width: number;
  readonly height: number;
  readonly kmPerPixel: number;
  readonly maxSnapKm: number;
  readonly occupied: Set<number>;
  readonly canOwn: CanOwn;
}

/**
 * The cell for one town. Its own cell if that is free land, of its state, and on a shore for a port; else the
 * best within the snap distance: first of its state, then on a shore if it wants one, then the nearest. A port on
 * a navigable river stays there: Bordeaux is not moved to the sea.
 */
function findTownCell(work: TownWork, town: ImportTown): { cell: number; origin: number } | TownIssue {
  const { pack, owner, occupied } = work;
  const { cells } = pack;
  const [x, y] = town.point;
  if (!(x >= 0 && x <= work.width && y >= 0 && y <= work.height)) return "outside-map";
  const origin = getPackQuadtree(cells.p).find(x, y)?.[2];
  if (origin === undefined) return "outside-map";

  const atSea = !isLand(pack, origin);
  const wantsShore = town.port || atSea;
  // A town moved off its cell stays with that cell's state unless the file names one.
  const state = town.area === undefined ? owner[origin] : town.area + 1;
  const mayClaim = (cell: number) => town.area === undefined || canClaim(work, cell, town.area);
  const penalty = (cell: number) =>
    (state && owner[cell] !== state ? 2 : 0) +
    (wantsShore && !portFeature(pack, cell) && (atSea || !isOnNavigableRiver(pack, cell)) ? 1 : 0);

  let best: { cell: number; penalty: number; distance: number } | null = null;
  const nearby = findAllCellsInRadius(x, y, work.maxSnapKm / work.kmPerPixel, pack);
  for (const cell of nearby.includes(origin) ? nearby : [origin, ...nearby]) {
    if (!isLand(pack, cell) || occupied.has(cell) || !mayClaim(cell)) continue;
    const distance = cell === origin ? 0 : Math.hypot(cells.p[cell][0] - x, cells.p[cell][1] - y);
    const candidate = { cell, penalty: penalty(cell), distance };
    const order = best
      ? candidate.penalty - best.penalty || candidate.distance - best.distance || candidate.cell - best.cell
      : -1;
    if (order < 0) best = candidate;
  }
  if (best) return { cell: best.cell, origin };
  return !atSea || nearby.some(cell => isLand(pack, cell)) ? "cell-occupied" : "off-land";
}

const canClaim = (work: TownWork, cell: number, area: number) =>
  work.owner[cell] === area + 1 || work.canOwn(cell, area);

/** Places the towns, capitals first. A town of a named state brings its cell to that state. Writes `owner`. */
function placeTowns(
  work: TownWork,
  towns: readonly ImportTown[],
  capitals: readonly number[]
): { placed: TownPlacement[]; issues: { town: number; issue: TownIssue }[] } {
  const { pack, owner, occupied } = work;
  const placed: TownPlacement[] = [];
  const issues: { town: number; issue: TownIssue }[] = [];
  const isCapital = new Set(capitals.filter(town => town >= 0));
  const rank = (town: number) => Number(isCapital.has(town));
  const order = towns
    .map((_, index) => index)
    .sort(
      (a, b) =>
        rank(b) - rank(a) ||
        (towns[b].priority ?? 0) - (towns[a].priority ?? 0) ||
        (towns[b].population ?? 0) - (towns[a].population ?? 0) ||
        a - b
    );
  for (const index of order) {
    const town = towns[index];
    const found = findTownCell(work, town);
    if (typeof found === "string") {
      issues.push({ town: index, issue: found });
      continue;
    }
    const { cell, origin } = found;
    occupied.add(cell);
    if (town.area !== undefined) owner[cell] = town.area + 1;
    const [x, y] = cell === origin ? town.point : pack.cells.p[cell];
    const shore = portFeature(pack, cell);
    const riverPort = Boolean(town.port && !shore && isOnNavigableRiver(pack, cell));
    if (town.port && !shore && !riverPort) issues.push({ town: index, issue: "no-shore" });
    placed.push({
      town: index,
      cell,
      x,
      y,
      capital: isCapital.has(index),
      port: town.port ? shore : 0,
      riverPort,
      movedKm: cell === origin ? 0 : Math.hypot(x - town.point[0], y - town.point[1]) * work.kmPerPixel
    });
  }
  placed.sort((a, b) => a.town - b.town);
  return { placed, issues };
}

function countCells(owner: Uint16Array, areaCount: number): number[] {
  const counts = new Array<number>(areaCount).fill(0);
  for (const area of owner) if (area) counts[area - 1]++;
  return counts;
}

function countUnowned(pack: PackedGraph, owner: Uint16Array): number {
  let count = 0;
  for (const cell of pack.cells.i) if (isLand(pack, cell) && !owner[cell]) count++;
  return count;
}

/** The owned cell nearest the middle of each area's cells; -1 for an area without one. */
function middleCells(pack: PackedGraph, owner: Uint16Array, areaCount: number): number[] {
  const sums = Array.from({ length: areaCount }, () => ({ x: 0, y: 0, count: 0 }));
  for (const cell of pack.cells.i) {
    if (!owner[cell]) continue;
    const sum = sums[owner[cell] - 1];
    sum.x += pack.cells.p[cell][0];
    sum.y += pack.cells.p[cell][1];
    sum.count++;
  }
  const best = new Array<number>(areaCount).fill(Infinity);
  const middle = new Array<number>(areaCount).fill(-1);
  for (const cell of pack.cells.i) {
    if (!owner[cell]) continue;
    const area = owner[cell] - 1;
    const { x, y, count } = sums[area];
    const distance = Math.hypot(pack.cells.p[cell][0] - x / count, pack.cells.p[cell][1] - y / count);
    if (distance >= best[area]) continue;
    best[area] = distance;
    middle[area] = cell;
  }
  return middle;
}

const largestPart = (parts: readonly AreaPart[]) =>
  parts.reduce<AreaPart | undefined>((best, part) => (best && best.netArea >= part.netArea ? best : part), undefined);

/**
 * States and towns for the map: polygons, coastal gaps, then towns, then a cell for each state still without
 * one. Afterwards every town stands on land of its own, and every capital on its state's.
 */
export function buildStateImport(
  map: { readonly pack: PackedGraph; readonly width: number; readonly height: number; readonly kmPerPixel: number },
  states: readonly ImportArea[],
  towns: readonly ImportTown[],
  options: StateImportOptions = DEFAULT_STATE_IMPORT_OPTIONS,
  canOwn: CanOwn = anyCell
): StateImportResult {
  const { pack, width, height, kmPerPixel } = map;
  const areaIssues: { area: number; issue: AreaIssue }[] = [];
  const dropped = new Set<number>();
  const mayOwn: CanOwn = (cell, area) => !dropped.has(area) && canOwn(cell, area);

  let owner = assignAreas(pack, states, mayOwn);
  const uncovered = countUnowned(pack, owner);
  fillUnassigned(pack, states, owner, kmPerPixel, options.fill, mayOwn);
  // One cell or none is settled after the towns: a capital may still bring its state a cell.
  if (options.minStateCells > 1) {
    countCells(owner, states.length).forEach((count, area) => {
      if (count >= options.minStateCells) return;
      dropped.add(area);
      areaIssues.push({ area, issue: count ? "below-min-cells" : "no-cells" });
    });
    if (dropped.size) {
      owner = assignAreas(pack, states, mayOwn);
      fillUnassigned(pack, states, owner, kmPerPixel, options.fill, mayOwn);
    }
  }

  // A state without land keeps its towns only if they may bring it a cell.
  const landless = countCells(owner, states.length).map(count => !count);
  const own = towns.map(town => {
    const { area } = town;
    const lost = area === undefined || dropped.has(area) || (landless[area] && !options.ensureCapitalCell);
    return lost ? { ...town, area: undefined, capital: false } : town;
  });
  const { capitals, others } = chooseCapitals(own, states.length);
  const occupied = new Set<number>();
  const work = { pack, owner, width, height, kmPerPixel, maxSnapKm: options.maxBurgSnapKm, occupied, canOwn: mayOwn };
  const { placed, issues } = placeTowns(work, own, capitals);
  const townIssues = [...others.map(town => ({ town, issue: "duplicate-capital" as const })), ...issues];
  const cellOfTown = new Map(placed.map(({ town, cell }) => [town, cell]));

  countCells(owner, states.length).forEach((count, area) => {
    if (count || dropped.has(area)) return;
    const part = largestPart(states[area].parts);
    const cell = options.ensureCapitalCell && part ? landUnder(work, part, area) : -1;
    if (cell >= 0) owner[cell] = area + 1;
    else areaIssues.push({ area, issue: "no-cells" });
  });

  const middle = middleCells(pack, owner, states.length);
  return {
    owner,
    capitals: capitals.map(town => (cellOfTown.has(town) ? town : -1)),
    centers: capitals.map((town, area) => cellOfTown.get(town) ?? middle[area]),
    towns: placed,
    townIssues,
    areaIssues,
    uncovered,
    unclaimed: countUnowned(pack, owner)
  };
}

/** The cell under the middle of a polygon too small to hold a cell's centre; -1 over water, a town or off the map. */
function landUnder(work: TownWork, part: AreaPart, area: number): number {
  const [x, y] = partCenter(part);
  if (!(x >= 0 && x <= work.width && y >= 0 && y <= work.height)) return -1;
  const cell = getPackQuadtree(work.pack.cells.p).find(x, y)?.[2] ?? -1;
  if (cell < 0 || !isLand(work.pack, cell) || work.occupied.has(cell)) return -1;
  return work.canOwn(cell, area) ? cell : -1;
}
