import { nearestOnPolyline, polygonArea } from "@/city-editor/generators/geom";
import { COARSE_STREET_CELL_METERS, COARSE_STREET_WIDTH_METERS } from "@/city-editor/generators/organicBlocks";
import { fabricCellHash, fabricDistrictHash } from "@/city-editor/generators/vector/fabric/hash";
import { packLines, packPoints } from "@/city-editor/generators/vector/fabric/pack";
import { drawsPlannedLine } from "@/city-editor/generators/vector/generation/townDeadEnds";
import { vectorUrbanAlgorithm } from "@/city-editor/generators/vector/generation/urbanState";
import type { Point } from "@/city-editor/types/document";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorFabric, VectorFabricCell, VectorFabricDistrict } from "@/city-editor/types/vector/fabric";
import { detachedPoints, rejoinDetachedLines, renumberedDetachedLines } from "./detachedLines";
import type { AdoptedHouse } from "./houseBuilder";
import type { HouseRules, TownCells } from "./houseRules";
import { packedPlots, roundedOrigin } from "./records";
import { pruneUnusedDistrictStreets } from "./streetPruning";
import type { CellPlan, DistrictPlan, VectorPerimeterPlan } from "./types";
import { streetsOfLanes, usedLanes } from "./usedLanes";

/** Minimum area of an empty intramural street block whose perimeter streets are kept (e.g. parks, plazas).
 * Smaller empty slivers come from corridor-offset splits and hold no buildings, facilities, or parks. */
const MIN_OPEN_CELL_AREA_M2 = 100;

/** The lines facilities' doors open onto, by line id, and the records that own them. Districts and street blocks with
 * such a line stay in the record with it, houses or none: a tanners' row or edge works beyond the wall is joined to its
 * line before the houses. */
function facilityDoors(doc: VectorCityDocument) {
  const lines = new Set(
    Object.values(doc.placements).flatMap(p =>
      p.building?.kind === "facility"
        ? p.building.entrances.flatMap(e => (e.fabricLine === undefined ? [] : [e.fabricLine]))
        : []
    )
  );
  return { lines, owners: new Set([...lines].map(l => l.replace(/~[sl]\d+$/, ""))) };
}

/** The new numbers of a record's streets or lanes, by its id. */
interface LineRemaps {
  streets: Map<string, Map<number, number>>;
  lanes: Map<string, Map<number, number>>;
}

interface RecordInput {
  doc: VectorCityDocument;
  plan: VectorPerimeterPlan;
  cells: TownCells;
  adopted: ReadonlyMap<string, AdoptedHouse[]>;
  rules: HouseRules;
  doors: ReturnType<typeof facilityDoors>;
}

const detachedOf = ({ doc, rules }: RecordInput, owner: string): Point[][] =>
  (rules.detachedLines[owner] ?? []).map(l => detachedPoints(doc, l.pathId)).filter(points => points.length);

/** The street blocks of a district the record keeps; undefined when it keeps nothing of the district. */
function keptCells(input: RecordInput, district: DistrictPlan) {
  const { cells, adopted, rules, doors } = input,
    { detachedLines, outskirts } = rules,
    // Such a district at the edge of an unwalled town in uneven blocks goes back to the fields.
    open = !!outskirts?.open(district.id),
    inUse = ({ id }: CellPlan) =>
      rules.facilityCells.has(id) ||
      doors.owners.has(id) ||
      !!adopted.get(id)?.length ||
      !!rules.cleared?.[id]?.length ||
      !!detachedLines[id]?.length;
  // Beyond the wall a street block stands only where it holds a house (gate-ribbon plan W2): the roadside land
  // laid out for a shortfall that the interior met after all is not drawn as empty blocks and lanes.
  const kept = district.cells.filter(c => {
    const cell = cells.get(c.id);
    return cell && ((cell.inside && !open) || !!outskirts?.keepsCell(c.id) || inUse(c));
  });
  if (
    !kept.length &&
    (open || !district.cells.some(c => cells.get(c.id)?.inside)) &&
    !detachedLines[district.id]?.length &&
    !doors.owners.has(district.id)
  )
    return undefined;
  return {
    kept,
    // The lanes and streets of such a block are kept where a door opens onto them, not round its outline.
    lanes: new Map(
      open
        ? kept.map(c => [
            c.id,
            usedLanes(c, adopted.get(c.id) ?? [], cells.get(c.id)!.origin, doors.lines, detachedOf(input, c.id))
          ])
        : []
    ),
    /** The street blocks whose surrounding streets stay. */
    meaningful: open
      ? []
      : kept.filter(
          c => inUse(c) || (cells.get(c.id)!.inside && Math.abs(polygonArea(c.ring)) >= MIN_OPEN_CELL_AREA_M2)
        )
  };
}
type KeptCells = NonNullable<ReturnType<typeof keptCells>>;

/** The streets of a district a door, a kept lane or a road of the user's needs, by index. */
function requiredStreets(input: RecordInput, district: DistrictPlan, { kept, lanes }: KeptCells): Set<number> {
  const { cells, adopted, doors } = input,
    { streets } = district,
    required = new Set<number>();
  streets.forEach((_, i) => {
    if (doors.lines.has(`${district.id}~s${i}`)) required.add(i);
  });
  for (const c of kept) {
    const own = lanes.get(c.id);
    if (own) for (const street of streetsOfLanes(c, own, streets, district.back)) required.add(street);
  }
  // Keep streets that any adopted house's entrance opens onto.
  for (const c of kept) {
    const { origin } = cells.get(c.id)!;
    for (const h of adopted.get(c.id) ?? []) {
      const to: Point = [origin[0] + h.entrance[2] / 100, origin[1] + h.entrance[3] / 100];
      streets.forEach((s, i) => {
        if (!required.has(i) && nearestOnPolyline(to, s.points).dist <= 0.5) required.add(i);
      });
    }
  }
  // Keep streets corresponding to user-detached lines so continuation keeps their indices intact.
  for (const points of detachedOf(input, district.id)) {
    const match = points.length >= 2 ? streets.findIndex(s => drawsPlannedLine(points, s.points)) : -1;
    if (match >= 0) required.add(match);
  }
  return required;
}

function cellRecord(
  { doc, cells, adopted, rules }: RecordInput,
  cell: CellPlan,
  keptLanes: ReadonlySet<number> | undefined,
  streetRemap: ReadonlyMap<number, number>,
  remaps: LineRemaps
): VectorFabricCell {
  const { cleared, detachedLines } = rules,
    { origin, ring, inside } = cells.get(cell.id)!,
    houses = adopted.get(cell.id) ?? [],
    offsets: number[] = [],
    coords: number[] = [];
  for (const h of houses) {
    offsets.push(coords.length / 2);
    coords.push(...h.ring);
  }
  const laneOf = new Map(
      cell.lanes.flatMap((_, i) => (!keptLanes || keptLanes.has(i) ? [i] : [])).map((i, n) => [i, n])
    ),
    lanes = cell.lanes.filter((_, i) => laneOf.has(i));
  if (keptLanes) remaps.lanes.set(cell.id, laneOf);
  const value: Omit<VectorFabricCell, "hash"> = {
    id: cell.id,
    districtId: cell.districtId,
    origin,
    ring,
    lanes: packLines(lanes, origin),
    attachments: cell.attachments.flatMap(a => {
      const street = streetRemap.get(a.street),
        lane = laneOf.get(a.lane);
      return street === undefined || lane === undefined ? [] : [{ ...a, lane, street }];
    }),
    mouths: cell.mouths.flatMap(m => (laneOf.has(m.lane) ? [{ ...m, lane: laneOf.get(m.lane)! }] : [])),
    houses: {
      offsets,
      coords,
      storeys: houses.map(h => h.storeys),
      dwellings: houses.map(h => h.dwellings),
      entrances: houses.flatMap(h => h.entrance),
      draws: houses.map(h => h.draw)
    },
    detached: [],
    ...(cleared?.[cell.id]?.length ? { cleared: [...cleared[cell.id]] } : {}),
    ...(detachedLines[cell.id]?.length
      ? { detachedLines: renumberedDetachedLines(doc, detachedLines[cell.id], lanes) }
      : {}),
    inside,
    ...(cell.plots ? { plots: packedPlots(cell.plots, origin, cell.drains) } : {})
  };
  return { ...value, hash: fabricCellHash(value) };
}

function districtRecord(
  { doc, plan, rules }: RecordInput,
  district: DistrictPlan,
  kept: readonly CellPlan[],
  pruned: Pick<DistrictPlan, "streets" | "mouths">
): VectorFabricDistrict {
  const origin = roundedOrigin(district.outline),
    detached = rules.detachedLines[district.id],
    record: Omit<VectorFabricDistrict, "hash"> = {
      id: district.id,
      seed: doc.recipe.seed,
      parameters: {
        lotArea: 80,
        laneWidthMeters: plan.laneWidthMeters,
        coverage: 0.9,
        streetCellMeters: COARSE_STREET_CELL_METERS,
        streetWidthMeters: COARSE_STREET_WIDTH_METERS
      },
      origin,
      outline: packPoints(district.outline, origin),
      boundaries: district.boundaries,
      streets: packLines(pruned.streets, origin),
      mouths: pruned.mouths,
      cellIds: kept.map(c => c.id),
      ...(detached?.length ? { detachedLines: renumberedDetachedLines(doc, detached, pruned.streets) } : {})
    };
  return { ...record, hash: fabricDistrictHash(record) };
}

/** Remap facility/placement entrance fabricLine references after street pruning. */
function renumberDoors(doc: VectorCityDocument, remaps: LineRemaps): void {
  for (const e of Object.values(doc.placements).flatMap(p => p.building?.entrances ?? [])) {
    const m = e.fabricLine && /^(.+)~([sl])(\d+)$/.exec(e.fabricLine);
    if (!m) continue;
    const index = (m[2] === "s" ? remaps.streets : remaps.lanes).get(m[1])?.get(Number(m[3]));
    if (index !== undefined) e.fabricLine = `${m[1]}~${m[2]}${index}`;
  }
}

/** Saves the planned districts and street blocks, with the houses adopted, as the document's fabric records. */
export function recordFabric(
  doc: VectorCityDocument,
  plan: VectorPerimeterPlan,
  cells: TownCells,
  adopted: RecordInput["adopted"],
  rules: HouseRules
): void {
  const input: RecordInput = { doc, plan, cells, adopted, rules, doors: facilityDoors(doc) },
    remaps: LineRemaps = { streets: new Map(), lanes: new Map() },
    fabric: VectorFabric = {
      algorithm: vectorUrbanAlgorithm({ plotFabric: plan.plotFabric ?? plan.compactFabric }),
      districts: {},
      cells: {}
    };
  for (const district of plan.districts) {
    const own = keptCells(input, district);
    if (!own) continue;
    const pruned = pruneUnusedDistrictStreets(
      district.streets,
      district.mouths,
      own.meaningful,
      requiredStreets(input, district, own)
    );
    remaps.streets.set(district.id, pruned.oldToNew);
    fabric.districts[district.id] = districtRecord(input, district, own.kept, pruned);
    for (const cell of own.kept)
      fabric.cells[cell.id] = cellRecord(input, cell, own.lanes.get(cell.id), pruned.oldToNew, remaps);
  }
  renumberDoors(doc, remaps);
  for (const [owner, list] of Object.entries(rules.detachedLines))
    if (list.length && !fabric.districts[owner] && !fabric.cells[owner])
      throw new Error(`dependency-protected-path:${list[0].pathId}`);
  doc.fabric = fabric;
  rejoinDetachedLines(doc, fabric);
}
