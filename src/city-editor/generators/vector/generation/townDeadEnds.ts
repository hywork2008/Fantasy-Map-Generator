import RBush from "rbush";
import { nearestOnPolyline, polylineLength, segmentsIntersect } from "@/city-editor/generators/geom";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { fabricCellHash, fabricDistrictHash } from "@/city-editor/generators/vector/fabric/hash";
import { cellHouseRing, packLines, unpackLine } from "@/city-editor/generators/vector/fabric/pack";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { TownOutskirts } from "./townOutskirts";

/** An end this near another line's edge joins it. */
const JOIN_METERS = 1.5;
/** A door opens onto a line this near. */
const DOOR_METERS = 0.5;
/** The part of a building this near the line its door opens onto stands along it. */
const FRONT_METERS = 9;
/** A dead end runs on this far past the last thing that uses it. */
const PAST_METERS = 1;
/** A street ending this near water, a square or a precinct leads to it. */
const GOAL_METERS = 8;
/** Less than this is not worth cutting. */
const LEAST_CUT_METERS = 3;
/** What stays of a line nothing uses, within the surface of the street it leaves: the record keeps its lines' numbers. */
const STUB_METERS = 1;

interface Line {
  points: Point[];
  half: number;
  /** The record of a street or lane, and whether its block is one of the town's edge; none for a road. */
  owner?: { id: string; index: number; edge: boolean };
}
type Box = { minX: number; minY: number; maxX: number; maxY: number };
const boxOf = (points: Point[], pad = 0): Box => {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y] of points) {
    box.minX = Math.min(box.minX, x - pad);
    box.minY = Math.min(box.minY, y - pad);
    box.maxX = Math.max(box.maxX, x + pad);
    box.maxY = Math.max(box.maxY, y + pad);
  }
  return box;
};
/** Metres along a line to the place nearest `p`. */
const alongLine = (points: Point[], p: Point): number => {
  const hit = nearestOnPolyline(p, points),
    a = points[hit.segIndex];
  return polylineLength(points.slice(0, hit.segIndex + 1)) + Math.hypot(hit.point[0] - a[0], hit.point[1] - a[1]);
};
/** Where ab crosses cd; undefined where they do not, or run on one line. */
const crossingOf = (a: Point, b: Point, c: Point, d: Point): Point | undefined => {
  if (!segmentsIntersect(a, b, c, d)) return undefined;
  const r: Point = [b[0] - a[0], b[1] - a[1]],
    s: Point = [d[0] - c[0], d[1] - c[1]],
    det = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(det) < 1e-9) return undefined;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / det;
  return [a[0] + r[0] * t, a[1] + r[1] * t];
};
/** The first `length` metres of a line. */
const firstMeters = (points: Point[], length: number): Point[] => {
  const out: Point[] = [points[0]];
  let left = length;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l >= left) {
      out.push([a[0] + ((b[0] - a[0]) * left) / l, a[1] + ((b[1] - a[1]) * left) / l]);
      return out;
    }
    out.push(b);
    left -= l;
  }
  return out;
};

/**
 * Cuts the streets and lanes that run out into the fields of an unwalled town's edge back to the last house, workshop
 * or line on them: a street stays whole for one door at its foot, though the lots along the rest of it were left
 * empty. Run once the houses stand, before the land they leave goes back to the fields. Replaces `doc.fabric`.
 */
export function trimTownDeadEnds(doc: VectorCityDocument, outskirts: TownOutskirts): void {
  const fabric = doc.fabric;
  if (!fabric) return;
  const lines: Line[] = Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => ({
        points: samplePath(p).map(s => s.point),
        half: Math.max(p.width.leftMeters, p.width.rightMeters)
      })),
    /** Each building's outline with the places its doors open onto. */
    users: { doors: Point[]; outline: Point[] }[] = [];
  const add = (
    record: { id: string; origin: Point; detachedLines?: { index: number }[] },
    districtId: string,
    packed: Parameters<typeof unpackLine>[0]
  ) =>
    packed.widths.forEach((width, index) => {
      // A line the user made a road of their own is among the paths.
      if (record.detachedLines?.some(l => l.index === index)) return;
      lines.push({
        points: unpackLine(packed, index, record.origin),
        half: width / 2,
        owner: { id: record.id, index, edge: outskirts.open(districtId) }
      });
    });
  for (const d of Object.values(fabric.districts)) add(d, d.id, d.streets);
  for (const c of Object.values(fabric.cells)) {
    add(c, c.districtId, c.lanes);
    c.houses.offsets.forEach((_, i) => {
      const [x, y] = c.houses.entrances.slice(i * 4 + 2, i * 4 + 4);
      users.push({ doors: [[c.origin[0] + x / 100, c.origin[1] + y / 100]], outline: cellHouseRing(c, i) });
    });
  }
  for (const p of Object.values(doc.placements))
    if (p.building) users.push({ doors: p.building.entrances.map(e => e.connector.at(-1)!), outline: p.site.outer });

  const goals = [
    ...allVectorWater(doc),
    ...featureReservations(doc),
    ...Object.values(doc.regions).map(r => ({ outer: r.outer, holes: r.holes }))
  ].flatMap(g => [g.outer, ...g.holes].map(r => [...r, r[0]]));
  const lineIndex = new RBush<Box & { line: Line }>(),
    doorIndex = new RBush<Box & { door: Point; outline: Point[] }>();
  // The boxes stay those of the whole lines: a cut line lies within its own.
  lineIndex.load(lines.map(line => ({ ...boxOf(line.points), line })));
  doorIndex.load(users.flatMap(({ doors, outline }) => doors.map(door => ({ ...boxOf([door]), door, outline }))));

  const cut = new Set<Line>();
  /** Cuts the far end of `points` if it is a dead end in the open; undefined where it stays. */
  const shortened = (line: Line, points: Point[]): Point[] | undefined => {
    const end = points.at(-1)!;
    if (!line.owner?.edge && !outskirts.facesCountry(end)) return undefined;
    // One that leads to a quay, the river, the square or a precinct has a use of its own.
    if (goals.some(g => nearestOnPolyline(end, g).dist <= GOAL_METERS)) return undefined;
    const others = lineIndex
      .search(boxOf(points, 6))
      .map(item => item.line)
      .filter(o => o !== line);
    if (others.some(o => nearestOnPolyline(end, o.points).dist <= Math.max(JOIN_METERS, o.half))) return undefined;
    let used = 0;
    const use = (p: Point) => {
      used = Math.max(used, alongLine(points, p));
    };
    for (const o of others) {
      for (const p of [o.points[0], o.points.at(-1)!])
        if (nearestOnPolyline(p, points).dist <= Math.max(JOIN_METERS, line.half)) use(p);
      for (let i = 1; i < o.points.length; i++)
        for (let k = 1; k < points.length; k++) {
          const at = crossingOf(o.points[i - 1], o.points[i], points[k - 1], points[k]);
          if (at) use(at);
        }
    }
    for (const { door, outline } of doorIndex.search(boxOf(points, DOOR_METERS)))
      if (nearestOnPolyline(door, points).dist <= DOOR_METERS) {
        use(door);
        for (const p of outline) if (nearestOnPolyline(p, points).dist <= FRONT_METERS) use(p);
      }
    const total = polylineLength(points),
      length = used > 0 ? used + PAST_METERS : STUB_METERS;
    return total - length >= LEAST_CUT_METERS ? firstMeters(points, length) : undefined;
  };
  // A cut can only free what lies farther out: a lane cut back may leave the end of its street without a use.
  for (let changed = true, pass = 0; changed && pass < 4; pass++) {
    changed = false;
    for (const line of lines) {
      if (!line.owner) continue;
      const far = shortened(line, line.points);
      if (far) line.points = far;
      const near = shortened(line, [...line.points].reverse());
      if (near) line.points = near.reverse();
      if (!far && !near) continue;
      cut.add(line);
      changed = true;
    }
  }
  if (!cut.size) return;

  const cutOf = new Map<string, Map<number, Point[]>>();
  for (const { owner, points } of cut) {
    const own = cutOf.get(owner!.id) ?? new Map<number, Point[]>();
    own.set(owner!.index, points);
    cutOf.set(owner!.id, own);
  }
  const packed = (record: { id: string; origin: Point }, from: Parameters<typeof unpackLine>[0]) =>
    packLines(
      from.widths.map((widthMeters, i) => ({
        widthMeters,
        points: cutOf.get(record.id)?.get(i) ?? unpackLine(from, i, record.origin)
      })),
      record.origin
    );
  const districts = { ...fabric.districts },
    cells = { ...fabric.cells };
  for (const c of Object.values(fabric.cells)) {
    const district = fabric.districts[c.districtId],
      moved = cutOf.get(c.districtId);
    if (!cutOf.has(c.id) && !c.attachments.some(a => moved?.has(a.street))) continue;
    const { hash: _hash, ...record } = c;
    record.lanes = packed(c, c.lanes);
    // A lane's place on a street is a share of the street's length.
    record.attachments = c.attachments.map(a => {
      const street = moved?.get(a.street);
      if (!street) return a;
      const whole = unpackLine(district.streets, a.street, district.origin),
        at = firstMeters(whole, a.t * polylineLength(whole)).at(-1)!;
      return { ...a, t: Math.min(1, alongLine(street, at) / polylineLength(street)) };
    });
    cells[c.id] = { ...record, hash: fabricCellHash(record) };
  }
  for (const d of Object.values(fabric.districts)) {
    if (!cutOf.has(d.id)) continue;
    const { hash: _hash, ...record } = d;
    record.streets = packed(d, d.streets);
    districts[d.id] = { ...record, hash: fabricDistrictHash(record) };
  }
  doc.fabric = { ...fabric, districts, cells };
}

/** Whether a road the user made of a fabric line (`drawn`) is the plan's line, whole or cut back at one end by
 * `trimTownDeadEnds`. */
export function drawsPlannedLine(drawn: readonly Point[], planned: readonly Point[]): boolean {
  const same = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= 0.02;
  if (drawn.length < 2 || drawn.length > planned.length) return false;
  if (drawn.length === planned.length && drawn.every((p, i) => same(p, planned[i]))) return true;
  const runsAlong = (short: readonly Point[], whole: readonly Point[]) =>
    short.slice(0, -1).every((p, i) => same(p, whole[i])) &&
    nearestOnPolyline(short.at(-1)!, [whole[short.length - 2], whole[short.length - 1]]).dist <= 0.02;
  return runsAlong(drawn, planned) || runsAlong([...drawn].reverse(), [...planned].reverse());
}
