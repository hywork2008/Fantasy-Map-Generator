import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { Gallows, Windmill } from "@/city-editor/types/vector/landmark";
import { regionsOverlap } from "./geometry/regions";
import { allVectorWater } from "./geometry/water";

const ring = (outer: Point[]): VectorPolygon => ({ outer, holes: [] });
const disc = (center: Point, radius: number, steps = 12): Point[] =>
  Array.from({ length: steps }, (_, i): Point => {
    const t = (i / steps) * Math.PI * 2;
    return [center[0] + Math.cos(t) * radius, center[1] + Math.sin(t) * radius];
  });

/** The ground a windmill's sails sweep, as the mesh editor claims it. */
export const windmillSweep = (mill: { center: Point; sailLength: number }) => disc(mill.center, mill.sailLength + 1.2);
/** The ground a windmill keeps: its yard by the road or the river, else what its sails sweep. */
export const windmillGround = (mill: Pick<Windmill, "center" | "sailLength" | "yard">) =>
  mill.yard ?? windmillSweep(mill);
const WAY_HALF_METERS = 1.5;
/** The ground of a mill's cart way: three metres wide. */
export function windmillWayStrip([from, to]: Point[]): Point[] {
  const l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1,
    n: Point = [(-(to[1] - from[1]) * WAY_HALF_METERS) / l, ((to[0] - from[0]) * WAY_HALF_METERS) / l];
  return [
    [from[0] - n[0], from[1] - n[1]],
    [to[0] - n[0], to[1] - n[1]],
    [to[0] + n[0], to[1] + n[1]],
    [from[0] + n[0], from[1] + n[1]]
  ];
}
/** The gallows mound, as the mesh editor claims it. */
export const gallowsMound = (gallows: { center: Point }) => disc(gallows.center, 8);
/** The ground the gallows keep: their yard, else the mound alone. */
export const gallowsGround = (gallows: Pick<Gallows, "center" | "yard">) => gallows.yard ?? gallowsMound(gallows);

/** The yard of the leper hospital's model, along the road and back from it (assets-src/models/leperhospital.py). */
export const LEPER_HOSPITAL_METERS = { width: 30, depth: 24 } as const;
/** The corners of its yard. */
export function leperHospitalYard({ center, angle }: { center: Point; angle: number }): Point[] {
  const along: Point = [Math.cos(angle), Math.sin(angle)],
    front: Point = [Math.sin(angle), -Math.cos(angle)],
    { width, depth } = LEPER_HOSPITAL_METERS;
  return [
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1]
  ].map(([u, v]) => [
    center[0] + (along[0] * u * width + front[0] * v * depth) / 2,
    center[1] + (along[1] * u * width + front[1] * v * depth) / 2
  ]);
}

/** The commons round the gallows, on which nobody builds. */
export const gallowsCommons = (doc: VectorCityDocument): VectorPolygon[] =>
  (doc.environment?.landmarks?.gallows ?? []).flatMap(g => (g.common ? [ring(g.common)] : []));

/** How far round the gallows no tree grows, for them to be seen from afar. */
const GALLOWS_TREELESS_METERS = 45;
/** The ground kept bare of trees round the gallows: their common, and a circle that reaches across the road too. */
export const gallowsTreeless = (doc: VectorCityDocument): VectorPolygon[] =>
  (doc.environment?.landmarks?.gallows ?? []).flatMap(g =>
    g.common ? [ring(g.common), ring(disc(g.center, GALLOWS_TREELESS_METERS, 24))] : []
  );

/** Ground the windmills, the gallows and the leper hospital keep. */
export const openLandmarkReservations = (doc: VectorCityDocument): VectorPolygon[] => {
  const marks = doc.environment?.landmarks;
  return marks
    ? [
        ...marks.windmills.flatMap(m => [ring(windmillGround(m)), ...(m.way ? [ring(windmillWayStrip(m.way))] : [])]),
        ...marks.gallows.map(g => ring(gallowsGround(g))),
        ...(marks.leperHospitals ?? []).map(h => ring(leperHospitalYard(h)))
      ]
    : [];
};

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const point = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && v.every(finite);

/** Stored windmills, gallows and leper hospitals stand on dry land in the frame. */
export function validateVectorOpenLandmarks(doc: VectorCityDocument): string[] {
  const marks = doc.environment?.landmarks;
  if (marks === undefined) return [];
  try {
    const water = allVectorWater(doc),
      half = doc.frame.extentMeters / 2;
    // They stand on open ground in the frame, beyond the site's urban land as often as not.
    const sited = (polygon: Point[]) =>
      polygon.every(q => Math.abs(q[0]) <= half && Math.abs(q[1]) <= half) &&
      !regionsOverlap([ring(polygon)], water, 1e-3);
    const hospitals = marks.leperHospitals ?? [];
    const ok =
      Array.isArray(marks.windmills) &&
      Array.isArray(marks.gallows) &&
      marks.windmills.length <= 16 &&
      marks.gallows.length <= 2 &&
      Array.isArray(hospitals) &&
      hospitals.length <= 1 &&
      hospitals.every(h => point(h.center) && finite(h.angle) && sited(leperHospitalYard(h))) &&
      new Set([...marks.windmills, ...marks.gallows, ...hospitals].map(m => m.id)).size ===
        marks.windmills.length + marks.gallows.length + hospitals.length &&
      marks.windmills.every(
        m =>
          ["post", "tower"].includes(m.kind) &&
          point(m.center) &&
          [m.baseRadius, m.facing, m.sailAngle, m.sailLength].every(finite) &&
          m.baseRadius > 0 &&
          m.sailLength > m.baseRadius &&
          sited(windmillSweep(m)) &&
          (m.yard === undefined ||
            (Array.isArray(m.yard) && m.yard.length === 4 && m.yard.every(point) && sited(m.yard))) &&
          (m.way === undefined ||
            (Array.isArray(m.way) && m.way.length === 2 && m.way.every(point) && sited(windmillWayStrip(m.way))))
      ) &&
      marks.gallows.every(
        g =>
          point(g.center) &&
          finite(g.moundRadius) &&
          g.moundRadius > 0 &&
          Array.isArray(g.pillars) &&
          g.pillars.length <= 4 &&
          g.pillars.every(point) &&
          Array.isArray(g.path) &&
          g.path.every(point) &&
          sited(gallowsMound(g)) &&
          (g.yard === undefined ||
            (Array.isArray(g.yard) && g.yard.length === 4 && g.yard.every(point) && sited(g.yard))) &&
          (g.common === undefined ||
            (Array.isArray(g.common) && g.common.length >= 3 && g.common.length <= 256 && g.common.every(point)))
      );
    return ok ? [] : ["landmarks"];
  } catch {
    return ["landmarks"];
  }
}
