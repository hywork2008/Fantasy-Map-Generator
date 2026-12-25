import { DEDICATED_TANNERY } from "@/buildings/medieval/dedicatedTanneryProfile";
import { placementFootprint } from "@/buildings/placementModels";
import type { BVFacilityRequest } from "@/city-editor/generators/allocateBVFacilities";
import { facilityUseOf } from "@/city-editor/generators/facilityUses";
import { isSimplePolygon, nearestOnPolyline } from "@/city-editor/generators/geom";
import { boxOf } from "@/city-editor/generators/vector/generation/perimeterPlan/boxes";
import {
  TANNERS_ROW_DEFAULTS,
  type TannersRowYard,
  tannersRow
} from "@/city-editor/generators/vector/generation/tannersRow";
import { waterDistance } from "@/city-editor/generators/vector/generation/urbanPacking";
import { regionArea, regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { pathSurface, simpleContour, surfacesOverlap } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPlacement } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { TanneryBends } from "@/city-editor/types/vector/urban";
import type { BankRun } from "./banks";
import { LEAT_MIN_YARDS, tryTannersLeat } from "./leat";
import { ROW_WALL_CLEARANCE_METERS, type RowLand } from "./rowLand";
import { WET_TANNERY_MODEL } from "./wetTannery";

/** A run whose bank holds fewer yards than this share of its length in frontages gets a leat. */
const LEAT_TRIGGER_SHARE = 0.6;
/** A run whose bends break its row into reaches of fewer yards than this, on average, gets a leat. */
const LEAT_YARDS_PER_REACH = 2.5;
/** With `leat` bends: a run whose yards fall into this many reaches or more gets a leat. */
const LEAT_SPLIT_REACHES = 3;

/** The wet tannery as a yard of the row. */
export type YardModel = ReturnType<typeof yardModel>;

export function yardModel(asset: BVFacilityRequest["asset"], bends: TanneryBends) {
  const footprint = placementFootprint(WET_TANNERY_MODEL, asset.bvModel!.quality)!,
    [intake, effluent] = DEDICATED_TANNERY.waterPorts;
  return {
    asset,
    footprint,
    entrance: asset.entrances.find(e => e.required) ?? asset.entrances[0],
    row: {
      ...TANNERS_ROW_DEFAULTS,
      frontageMeters: footprint.halfX * 2,
      depthMeters: footprint.halfZ * 2,
      intakeX: intake.position[0] - footprint.centerX,
      effluentX: effluent.position[0] - footprint.centerX,
      continuous: bends === "continuous"
    }
  };
}

/** A place for a yard on the bank. */
export interface YardSite {
  yard: TannersRowYard;
  /** Its order along its run. */
  key: number;
  /** Depth of the ground between the yard and the water. */
  apron: number;
  /** Index of its bank run. */
  run: number;
}

export interface TannersYards {
  sites: YardSite[];
  leats: { id: string; yards: TannersRowYard[] }[];
  /** Ground between the leats and the river. */
  islands: VectorPolygon[];
}

/** Whether a run is too bent for a row of its own, and long enough for a leat. */
function wantsLeat(
  run: BankRun,
  reaches: { yards: unknown[] }[],
  frontageMeters: number,
  bends: TanneryBends
): boolean {
  const got = reaches.reduce((n, r) => n + r.yards.length, 0),
    length = run.bank.slice(1).reduce((n, q, i) => n + Math.hypot(q[0] - run.bank[i][0], q[1] - run.bank[i][1]), 0),
    ideal = Math.floor(length / frontageMeters),
    filled = reaches.filter(r => r.yards.length).length;
  return (
    ideal >= LEAT_MIN_YARDS &&
    (got < ideal * LEAT_TRIGGER_SHARE ||
      (filled >= 2 && got / filled < LEAT_YARDS_PER_REACH) ||
      // With `leat` bends, a row the bends break into several reaches takes a leat too.
      (bends === "leat" && filled >= LEAT_SPLIT_REACHES))
  );
}

/**
 * The places for yards along the banks, in the order they fill. A bank too bent for a row (method B) gets a straight
 * tanners' leat drawn off the river above the run and back into it below, the yards lining its land side; the leat's
 * path joins the document and its water the land's.
 */
export function layYardSites(
  doc: VectorCityDocument,
  runs: readonly BankRun[],
  model: YardModel,
  land: RowLand,
  bends: TanneryBends
): TannersYards {
  const sites: YardSite[] = [],
    leats: TannersYards["leats"] = [],
    islands: VectorPolygon[] = [];
  for (const [index, run] of runs.entries()) {
    const { reaches } = tannersRow(run.bank, run.landSide, model.row);
    if (wantsLeat(run, reaches, model.row.frontageMeters, bends)) {
      const leat = tryTannersLeat(doc, run, model.row, leats.length, {
        ...land,
        occupied: land.occupied.all().map(o => o.polygon)
      });
      if (leat) {
        doc.paths[leat.path.id] = leat.path;
        land.water.push(pathSurface(leat.path));
        islands.push(...leat.island);
        const yards = tannersRow(leat.bank, run.landSide, model.row).reaches.flatMap(r => r.yards);
        leats.push({ id: leat.path.id, yards });
        for (const [k, yard] of yards.entries()) sites.push({ yard, key: run.startMeters + k, apron: 0, run: index });
        continue;
      }
    }
    for (const reach of reaches)
      for (const yard of reach.yards)
        sites.push({ yard, key: run.startMeters + reach.fromMeters, apron: reach.apronMeters, run: index });
  }
  // The trade gathers on one bank: the run holding the most yards fills first, nearest the town first along it.
  const capacity = new Map<number, number>();
  for (const y of sites) capacity.set(y.run, (capacity.get(y.run) ?? 0) + 1);
  // Every run below the town before any above it (`bankRuns`).
  const above = (y: YardSite) => (runs[y.run].upstream ? 1 : 0);
  sites.sort(
    (a, b) => above(a) - above(b) || capacity.get(b.run)! - capacity.get(a.run)! || a.run - b.run || a.key - b.key
  );
  return { sites, leats, islands };
}

/** Whether a yard's site lies on dry ground clear of the wall's glacis, of the land set aside (fields, woods, burial
 * grounds), of other sites, gates and junctions, and of the roads. */
function siteFree(site: VectorPolygon, land: RowLand): boolean {
  const meets = (other: VectorPolygon) => regionsOverlap([site], [other], 1e-7);
  return !(
    land.water.some(meets) ||
    land.walls.some(w => site.outer.some(p => nearestOnPolyline(p, w).dist < ROW_WALL_CLEARANCE_METERS)) ||
    land.setAside.some(meets) ||
    land.occupied.search(boxOf(site.outer)).some(o => meets(o.polygon)) ||
    land.protectedLand.some(o => surfacesOverlap(site, o)) ||
    land.roads.some(meets)
  );
}

/** The yard's site with the revetment behind it, out to the bank, which is the yard's own ground. */
function withRevetment(
  site: VectorPolygon,
  apron: number,
  { footprint: fp }: YardModel,
  land: RowLand,
  ring: (r: Point[]) => Point[]
): VectorPolygon[] {
  const { half, occupied, roads, water, setAside } = land,
    frameRing: Point[] = [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half]
    ];
  try {
    const back = fp.halfZ,
      strip = regionBoolean(
        regionBoolean(
          [
            {
              outer: ring([
                [-fp.halfX, back],
                [fp.halfX, back],
                [fp.halfX, back + apron + 0.5],
                [-fp.halfX, back + apron + 0.5]
              ]),
              holes: []
            }
          ],
          [{ outer: frameRing, holes: [] }],
          "intersection"
        ),
        [...occupied.search(boxOf(site.outer, apron + 1)).map(o => o.polygon), ...roads, ...water, ...setAside],
        "difference"
      ),
      joined = regionBoolean([site, ...strip], [], "union").filter(r => regionArea(r) > 0.05);
    if (
      joined.length === 1 &&
      !joined[0].holes.length &&
      simpleContour(joined[0].outer, true) &&
      isSimplePolygon(joined[0].outer, 1e-12)
    )
      return joined;
  } catch {
    // the site alone
  }
  return [site];
}

/**
 * A tannery on one of the places, not yet joined to any street; "frame" when it would stand beyond the map's frame,
 * where the row goes on unseen (the town's map is not widened for its tanneries). Undefined where the land is taken.
 */
export function yardPlacement(
  doc: VectorCityDocument,
  { yard, apron }: YardSite,
  request: BVFacilityRequest,
  model: YardModel,
  land: RowLand
): VectorPlacement | "frame" | undefined {
  const { asset, entrance } = model;
  const a = (yard.facingDegrees * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    mx = yard.mirrored ? -1 : 1,
    transform = (q: readonly number[]): Point => {
      const x = q[0] * mx;
      return [x * c - q[1] * s + yard.position[0], x * s + q[1] * c + yard.position[1]];
    },
    ring = (r: Point[]) => (yard.mirrored ? [...r].reverse() : r).map(transform);
  const site: VectorPolygon = { outer: ring(asset.minimumSite[0].outer), holes: [] };
  if (site.outer.some(p => Math.abs(p[0]) > land.half - 1 || Math.abs(p[1]) > land.half - 1)) return "frame";
  if (!siteFree(site, land)) return undefined;
  const reserved = withRevetment(site, apron, model, land, ring);
  const door = transform([entrance.point[0], entrance.point[1] - 0.3 * Math.sign(entrance.point[1] || -1)]),
    front: Point = [s, -c];
  let id = `urban:${request.id}`;
  while (doc.placements[id]) id += "x";
  return {
    id,
    modelId: WET_TANNERY_MODEL,
    position: yard.position,
    facingDegrees: yard.facingDegrees >= 360 - 1e-9 ? 0 : yard.facingDegrees,
    origin: "automatic",
    editPolicy: "editable",
    // The yard and its revetment are one parcel: the street plan keeps off both.
    site: reserved[0],
    accesses: [],
    ...(yard.mirrored ? { mirrored: true as const } : {}),
    building: {
      kind: "facility",
      label: asset.name,
      districtId: "tanners-row",
      provenance: "bv",
      dimensionSource: asset.dimensionSource ?? "Provisional dimensions",
      heightMeters: asset.bvModel?.heightMeters ?? 6,
      footprint: asset.footprint.map(p => ({ outer: ring(p.outer), holes: [] })),
      reserved,
      // Joined to its street by connectTanneryRow: the door, and a stub one metre before it.
      entrances: [
        {
          id: entrance.id,
          point: door,
          outward: front,
          widthMeters: entrance.widthMeters,
          connector: [door, [door[0] + front[0], door[1] + front[1]]]
        }
      ],
      dwellings: asset.residentialDwellings ?? 0,
      floorFootprintMeters2: 0,
      storeys: 0,
      residentialShare: 0,
      pool: facilityUseOf(request),
      riverbankDistanceMeters: waterDistance(doc, [site])
    }
  };
}
