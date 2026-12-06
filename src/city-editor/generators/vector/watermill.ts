import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { regionArea, regionBoolean, regionsOverlap } from "./geometry/regions";
import { simpleContour } from "./geometry/surfaces";
import { allVectorWater } from "./geometry/water";

const ring = (outer: Point[]): VectorPolygon => ({ outer, holes: [] });

/** Ground a watermill keeps: its millhouse (P9g-4). */
export const watermillReservations = (doc: VectorCityDocument): VectorPolygon[] =>
  (doc.environment?.watermills ?? []).map(m => ring(m.millhousePolygon));

const point = (v: unknown): v is Point =>
  Array.isArray(v) && v.length === 2 && v.every(n => typeof n === "number" && Number.isFinite(n));
const polygon = (v: unknown): v is Point[] =>
  Array.isArray(v) && v.length >= 3 && v.length <= 16 && v.every(point) && simpleContour(v as Point[], true);

/** Stored millhouses are simple rings on dry land inside the site; each wheel stands in the water beside it. */
export function validateVectorWatermills(doc: VectorCityDocument): string[] {
  const mills = doc.environment?.watermills;
  if (mills === undefined) return [];
  try {
    const water = allVectorWater(doc),
      domain = doc.site?.domain ?? [];
    const ok =
      Array.isArray(mills) &&
      mills.length <= 32 &&
      new Set(mills.map(m => m.id)).size === mills.length &&
      mills.every(
        m =>
          typeof m.id === "string" &&
          ["gristmill", "fulling", "forge"].includes(m.kind) &&
          polygon(m.millhousePolygon) &&
          m.millhouseRidge.every(point) &&
          point(m.wheel.center) &&
          Number.isFinite(m.wheel.radius) &&
          regionBoolean([ring(m.millhousePolygon)], domain, "difference").every(r => regionArea(r) < 1e-3) &&
          !regionsOverlap([ring(m.millhousePolygon)], water, 1e-3)
      );
    return ok ? [] : ["watermills"];
  } catch {
    return ["watermills"];
  }
}
