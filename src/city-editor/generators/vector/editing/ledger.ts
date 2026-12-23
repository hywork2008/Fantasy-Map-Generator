import { polygonArea } from "@/city-editor/generators/geom";
import { SLOPE_BANK_RUN_METERS } from "@/city-editor/generators/terrainField/corridor";
import { adoptFreeformBridges } from "@/city-editor/generators/vector/freeformBridges";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { vectorGroundNow } from "@/city-editor/generators/vector/terrain";
import type { LandZone } from "@/city-editor/types/freeformCity";
import type { Point } from "@/city-editor/types/primitives";
import type { TerrainRiverCorridor } from "@/city-editor/types/terrain";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import { rebuildRoadGraph } from "./network";
import { commitVectorBeside } from "./objects";
import { curveSource } from "./paths";

/** The mesh editor's ledger limits (`commitLedger`): a river at least 4 m long and 1-80 m wide, a zone of 4 m2. */
const MIN_RIVER_METERS = 4;
const MIN_ZONE_AREA = 4;
const OVERLAP = 1e-5;

/** Paths and regions of the Freeform ledger keep the ids the Freeform import gives them. */
export const ledgerRiverPathId = (id: string) => `freeform:river:${id}`;
export const ledgerZoneRegionId = (id: string) => `freeform:zone:${id}`;

/** The hand-graded ground of a Freeform site or of the terrain settings, which the ledger tool draws on; a generated
 * city's natural relief has none. */
function ledgerOf(doc: Readonly<VectorCityDocument>) {
  const terrain = doc.environment?.terrain;
  if (!terrain || doc.environment?.relief) throw Error("ledger-ground");
  return terrain;
}

export function vectorLedgerAvailable(doc: Readonly<VectorCityDocument>): boolean {
  return !!doc.environment?.terrain && !doc.environment.relief;
}

/** The ledger's rivers and zones that are still drawn, in ledger order. */
export function vectorLedgerEntries(doc: Readonly<VectorCityDocument>) {
  const terrain = doc.environment?.terrain;
  return {
    rivers: (terrain?.rivers ?? []).filter(r => doc.paths[ledgerRiverPathId(r.id)]).map(r => r.id),
    zones: (terrain?.zones ?? [])
      .filter(z => doc.regions[ledgerZoneRegionId(z.id)])
      .map(z => ({ id: z.id, kind: z.kind }))
  };
}

const insideFrame = (doc: Readonly<VectorCityDocument>, p: Point) =>
  Math.abs(p[0]) <= doc.frame.extentMeters / 2 && Math.abs(p[1]) <= doc.frame.extentMeters / 2;

function freshLedgerId(taken: readonly { id: string }[], prefix: string) {
  let n = 1;
  while (taken.some(item => item.id === `${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

/**
 * Draws a river into the Freeform ledger by the mesh editor's ledger tool (`commitRiver`): at least 4 m long and
 * 1-80 m wide, inside the map, crossing no pad, house, building or wall. Its bed falls downstream and lies at least
 * its depth (a tenth of its width, 1.4 m at least) under the ground, and its banks slope back 6 m. A road it crosses
 * takes a bridge by the bridge rules (square to the river, within the period's skew); where none can be built the
 * river is refused, as the mesh editor refuses it.
 */
export function addVectorLedgerRiver(
  source: VectorCityDocument,
  centerline: readonly Point[],
  widthMeters: number
): { document: VectorCityDocument; riverId: string } {
  const terrain = ledgerOf(source);
  if (!(widthMeters >= 1 && widthMeters <= 80)) throw Error("ledger-river-width");
  const line = centerline.map((p): Point => [p[0], p[1]]);
  let length = 0;
  for (let i = 1; i < line.length; i++) length += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  if (line.length < 2 || length < MIN_RIVER_METERS || !simpleContour(line, false)) throw Error("ledger-short");
  if (line.some(p => !insideFrame(source, p))) throw Error("ledger-frame");
  const riverId = freshLedgerId(terrain.rivers, "ledger-river"),
    pathId = ledgerRiverPathId(riverId);
  if (source.paths[pathId]) throw Error("ledger-id");
  const path: VectorPath = {
    id: pathId,
    revision: 0,
    role: "river",
    origin: "manual",
    editPolicy: "editable",
    source: curveSource(line, "polyline", false),
    width: { leftMeters: widthMeters / 2, rightMeters: widthMeters / 2, stations: [], interpolation: "linear" }
  };
  const surface = pathSurface(path),
    pads = terrain.plots.map(p => ({ outer: p.outline, holes: [] }));
  if (regionsOverlap([surface], [...pads, ...vectorOccupiedSites(source, "site")], OVERLAP)) throw Error("ledger-plot");
  if (
    regionsOverlap(
      [surface],
      Object.values(source.paths)
        .filter(p => p.role === "wall")
        .map(pathSurface),
      OVERLAP
    )
  )
    throw Error("ledger-wall");
  // The bed falls downstream and stays at least its depth under the ground (the mesh editor's `descendingBed`).
  const ground = vectorGroundNow(source),
    depthMeters = Math.max(1.4, widthMeters * 0.1),
    bed: number[] = [];
  let level = ground(line[0]) - depthMeters;
  bed.push(level);
  for (let i = 1; i < line.length; i++) {
    const run = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    level = Math.min(ground(line[i]) - depthMeters, level - Math.max(0.05, run * 0.002));
    bed.push(level);
  }
  const corridor: TerrainRiverCorridor = {
    kind: "riverCorridor",
    id: riverId,
    sourceId: pathId,
    centerline: line,
    widthsMeters: line.map(() => widthMeters),
    bedMeters: bed,
    depthMeters,
    bank: { kind: "slope", runMeters: SLOPE_BANK_RUN_METERS }
  };
  const document = commitVectorBeside(source, doc => {
    doc.paths[pathId] = path;
    doc.environment!.terrain!.rivers.push(corridor);
    try {
      adoptFreeformBridges(doc, new Set([pathId]));
    } catch {
      throw Error("ledger-bridge");
    }
    rebuildRoadGraph(doc);
  });
  return { document, riverId };
}

/** Draws a park, farm or forest into the Freeform ledger (`commitZone`): a polygon of 4 m2 at least, inside the map. */
export function addVectorLedgerZone(
  source: VectorCityDocument,
  kind: LandZone["kind"],
  polygon: readonly Point[]
): { document: VectorCityDocument; zoneId: string } {
  const terrain = ledgerOf(source);
  if (!["park", "farm", "forest"].includes(kind)) throw Error("ledger-zone-kind");
  const ring = polygon.map((p): Point => [p[0], p[1]]);
  if (ring.length < 3 || Math.abs(polygonArea(ring)) < MIN_ZONE_AREA || !simpleContour(ring, true))
    throw Error("ledger-short");
  if (ring.some(p => !insideFrame(source, p))) throw Error("ledger-frame");
  const zoneId = freshLedgerId(terrain.zones, "ledger-zone"),
    regionId = ledgerZoneRegionId(zoneId);
  if (source.regions[regionId]) throw Error("ledger-id");
  const document = commitVectorBeside(source, doc => {
    doc.environment!.terrain!.zones.push({ id: zoneId, kind, polygon: structuredClone(ring) });
    doc.regions[regionId] = { id: regionId, kind, outer: structuredClone(ring), holes: [] };
  });
  return { document, zoneId };
}

/** Takes a ledger river away with its bridges (`removeRiver`). */
export function removeVectorLedgerRiver(source: VectorCityDocument, riverId: string): VectorCityDocument {
  const terrain = ledgerOf(source),
    pathId = ledgerRiverPathId(riverId);
  if (!terrain.rivers.some(r => r.id === riverId) || !source.paths[pathId]) throw Error("ledger-missing");
  if (
    Object.values(source.placements).some(p => p.accesses.some(a => a.pathId === pathId)) ||
    Object.values(source.environment?.features ?? {}).some(f => f.waterAnchor?.pathId === pathId) ||
    JSON.stringify(source.environment?.harbor ?? null).includes(JSON.stringify(pathId))
  )
    throw Error("ledger-referenced");
  return commitVectorBeside(source, doc => {
    delete doc.paths[pathId];
    for (const [key, b] of Object.entries(doc.connections.bridges))
      if (b.riverAnchor?.pathId === pathId) delete doc.connections.bridges[key];
    const t = doc.environment!.terrain!;
    t.rivers = t.rivers.filter(r => r.id !== riverId);
    rebuildRoadGraph(doc);
  });
}

/** Takes a ledger zone away (`removeZone`). */
export function removeVectorLedgerZone(source: VectorCityDocument, zoneId: string): VectorCityDocument {
  const terrain = ledgerOf(source);
  if (!terrain.zones.some(z => z.id === zoneId)) throw Error("ledger-missing");
  return commitVectorBeside(source, doc => {
    delete doc.regions[ledgerZoneRegionId(zoneId)];
    const t = doc.environment!.terrain!;
    t.zones = t.zones.filter(z => z.id !== zoneId);
  });
}
