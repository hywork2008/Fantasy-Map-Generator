/**
 * Works out what importing a read GeoJSON document would do to a map, without changing it: the dry run shown
 * before applying, and the plan that applying follows (docs/plan/geojson-importer.md §2.1, §5).
 */
import type {
  AreaPart,
  GeoJsonCoordinateMode,
  GeoJsonDocument,
  GeoJsonImportPlan,
  GeoJsonProjection,
  GeoPosition,
  MapRect,
  StateImportOptions
} from "@/types/geoJsonImport";
import type { PackedGraph } from "@/types/PackedGraph";
import { getPackQuadtree } from "@/utils/graphUtils";
import { getShownEarthRegion } from "./earthRegionWindow";
import {
  assignAreas,
  buildStateImport,
  type CanOwn,
  DEFAULT_STATE_IMPORT_OPTIONS,
  fillUnassigned,
  isLand
} from "./geoJsonAssign";
import {
  createGeoJsonProjection,
  defaultCoordinateMode,
  geoBounds,
  type ProjectionMap,
  projectParts
} from "./geoJsonProjection";

export interface PlanMap extends ProjectionMap {
  readonly pack: PackedGraph;
}

export interface PlanOptions {
  /** Default: what the map allows (`defaultCoordinateMode`). */
  readonly mode?: GeoJsonCoordinateMode;
  /** Part of the map a `fit-bounds` file is fitted in. */
  readonly target?: MapRect;
  readonly states?: StateImportOptions;
  readonly canOwn?: CanOwn;
}

function* documentPositions(document: GeoJsonDocument): Generator<GeoPosition> {
  for (const { polygons } of [...document.states, ...document.provinces]) for (const rings of polygons) yield* rings[0];
  for (const { position } of [...document.towns, ...document.markers]) yield position;
}

/** For each province its state: the one the file names, else the one that owns most of its land; -1 for none. */
function findProvinceStates(
  document: GeoJsonDocument,
  pack: PackedGraph,
  areas: readonly { readonly parts: readonly AreaPart[] }[],
  stateOwner: Uint16Array
): number[] {
  const votes = areas.map(() => new Map<number, number>());
  const covered = assignAreas(pack, areas);
  for (const cell of pack.cells.i) {
    if (!covered[cell] || !stateOwner[cell]) continue;
    const vote = votes[covered[cell] - 1];
    vote.set(stateOwner[cell] - 1, (vote.get(stateOwner[cell] - 1) ?? 0) + 1);
  }
  return document.provinces.map(({ state }, index) => {
    if (state !== undefined) return state;
    let [best, most] = [-1, 0];
    for (const [candidate, count] of votes[index]) if (count > most) [best, most] = [candidate, count];
    return best;
  });
}

/** The plan, or null when the map gives the chosen mode no degrees to work with. */
export function planGeoJsonImport(
  document: GeoJsonDocument,
  map: PlanMap,
  options: PlanOptions = {}
): GeoJsonImportPlan | null {
  const { pack, graphWidth: width, graphHeight: height, georef, mapCoordinates } = map;
  const mode = options.mode ?? defaultCoordinateMode(map);
  const bounds = mode === "fit-bounds" ? geoBounds(documentPositions(document)) : null;
  const projection = createGeoJsonProjection(mode, map, { bounds, target: options.target });
  if (!projection) return null;
  const { kmPerPixel } = projection;
  const stateOptions = options.states ?? DEFAULT_STATE_IMPORT_OPTIONS;
  const isOnMap = ([x, y]: GeoPosition) => x >= 0 && x <= width && y >= 0 && y <= height;
  const isPartOnMap = (part: AreaPart) => part.maxX >= 0 && part.minX <= width && part.maxY >= 0 && part.minY <= height;
  const toArea = ({
    polygons,
    priority
  }: GeoJsonDocument["states"][number] | GeoJsonDocument["provinces"][number]) => ({
    parts: projectParts(polygons, projection),
    priority
  });

  const stateAreas = document.states.map(toArea);
  const states = buildStateImport(
    { pack, width, height, kmPerPixel },
    stateAreas,
    document.towns.map(({ position, state, capital, port, priority, population, fmgPopulation }) => ({
      point: projection.toMap(...position),
      area: state,
      capital,
      port,
      priority,
      population: population ?? fmgPopulation
    })),
    stateOptions,
    options.canOwn
  );

  const provinceAreas = document.provinces.map(toArea);
  const provinceStates = findProvinceStates(document, pack, provinceAreas, states.owner);
  // A province never leaves its state: cells.state and its province's state must agree.
  const staysInState: CanOwn = (cell, province) =>
    provinceStates[province] >= 0 && states.owner[cell] === provinceStates[province] + 1;
  const provinceOwner = assignAreas(pack, provinceAreas, staysInState);
  fillUnassigned(pack, provinceAreas, provinceOwner, kmPerPixel, stateOptions.fill, staysInState);

  const markers = document.markers.map(({ position }) => {
    const [x, y] = projection.toMap(...position);
    const cell = isOnMap([x, y]) ? getPackQuadtree(pack.cells.p).find(x, y)?.[2] : undefined;
    return cell === undefined ? null : { cell, x, y };
  });

  const stateOutside = stateAreas.map(({ parts }) => !parts.some(isPartOnMap));
  const provinceOutside = provinceAreas.map(({ parts }) => !parts.some(isPartOnMap));
  const ownedProvinces = new Set(provinceOwner);
  const townName = (town: number) => document.towns[town].name;
  const label = ({ fullName, name }: { fullName?: string; name: string }) => fullName ?? name;
  const placedMarkers = markers.filter(Boolean).length;
  return {
    states,
    provinces: { owner: provinceOwner, states: provinceStates },
    markers,
    report: {
      mode,
      otherRegion: document.targetRegionId !== undefined && georef?.id !== document.targetRegionId,
      climateMoved: isClimateMoved(projection, { options: { earthRegion: georef }, mapCoordinates }),
      states: {
        placed: document.states.length - states.areaIssues.length,
        outside: states.areaIssues.filter(({ area }) => stateOutside[area]).length,
        leftOut: states.areaIssues
          .filter(({ area }) => !stateOutside[area])
          .map(({ area, issue }) => ({ name: label(document.states[area]), issue }))
      },
      provinces: {
        placed: document.provinces.filter((_, index) => ownedProvinces.has(index + 1)).length,
        outside: provinceOutside.filter(Boolean).length,
        leftOut: document.provinces
          .filter((_, index) => !provinceOutside[index] && !ownedProvinces.has(index + 1))
          .map(label)
      },
      towns: {
        placed: states.towns.length,
        outside: states.townIssues.filter(({ issue }) => issue === "outside-map").length,
        moved: states.towns
          .filter(({ movedKm }) => movedKm > 0)
          .map(({ town, movedKm }) => ({ name: townName(town), km: movedKm })),
        issues: states.townIssues
          .filter(({ issue }) => issue !== "outside-map")
          .map(({ town, issue }) => ({ name: townName(town), issue }))
      },
      markers: { placed: placedMarkers, outside: markers.length - placedMarkers },
      land: countLand(pack),
      uncovered: states.uncovered,
      unclaimed: states.unclaimed
    }
  };
}

const isClimateMoved = (projection: GeoJsonProjection, world: Parameters<typeof getShownEarthRegion>[0]) =>
  projection.mode === "earth-region" && !getShownEarthRegion(world);

function countLand(pack: PackedGraph): number {
  let count = 0;
  for (const cell of pack.cells.i) if (isLand(pack, cell)) count++;
  return count;
}
