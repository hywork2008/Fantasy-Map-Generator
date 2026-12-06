import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { regionArea, regionBoolean, regionsOverlap } from "./geometry/regions";
import { simpleContour } from "./geometry/surfaces";
import { allVectorWater } from "./geometry/water";

const ring = (outer: Point[]): VectorPolygon => ({ outer, holes: [] });
const FORMS = new Set(["livestockPen", "granary", "warehouse", "timberYard", "stoneYard", "fuelStack"]);

/** Ground the cargo gate works keep (P9f-2). */
export const commerceReservations = (doc: VectorCityDocument): VectorPolygon[] => [
  ...(doc.environment?.commerce?.yards ?? []).map(y => ring(y.polygon)),
  ...(doc.environment?.commerce?.warehouses ?? []).map(w => ring(w.footprint))
];

const point = (v: unknown): v is Point =>
  Array.isArray(v) && v.length === 2 && v.every(n => typeof n === "number" && Number.isFinite(n));
const polygon = (v: unknown): v is Point[] =>
  Array.isArray(v) && v.length >= 3 && v.length <= 16 && v.every(point) && simpleContour(v as Point[], true);

/** Stored gate works are simple rings on dry land inside the site, apart from each other. */
export function validateVectorCommerce(doc: VectorCityDocument): string[] {
  const works = doc.environment?.commerce;
  if (works === undefined) return [];
  try {
    const water = allVectorWater(doc),
      domain = doc.site?.domain ?? [],
      yards = works.yards;
    const ok =
      Array.isArray(yards) &&
      yards.length <= 32 &&
      new Set(yards.map(y => y.id)).size === yards.length &&
      yards.every(
        y =>
          typeof y.id === "string" &&
          typeof y.name === "string" &&
          FORMS.has(y.form) &&
          typeof y.outside === "boolean" &&
          Number.isFinite(y.areaM2) &&
          Number.isFinite(y.year) &&
          polygon(y.polygon) &&
          regionBoolean([ring(y.polygon)], domain, "difference").every(r => regionArea(r) < 1e-3) &&
          !regionsOverlap([ring(y.polygon)], water, 1e-3)
      ) &&
      yards.every((a, i) =>
        yards.slice(i + 1).every(b => !regionsOverlap([ring(a.polygon)], [ring(b.polygon)], 1e-3))
      ) &&
      (works.warehouses === undefined ||
        (Array.isArray(works.warehouses) &&
          works.warehouses.length <= 32 &&
          new Set(works.warehouses.map(w => w.id)).size === works.warehouses.length &&
          works.warehouses.every(
            w =>
              typeof w.id === "string" &&
              ["quayRow", "compound", "stateStore", "dock"].includes(w.layout) &&
              polygon(w.footprint) &&
              Number.isFinite(w.storeys) &&
              w.storeys > 0 &&
              regionBoolean([ring(w.footprint)], domain, "difference").every(r => regionArea(r) < 1e-3) &&
              !regionsOverlap([ring(w.footprint)], water, 1e-3) &&
              (w.ridge === undefined || w.ridge.every(point)) &&
              (w.court === undefined || polygon(w.court)) &&
              (w.cut === undefined || polygon(w.cut))
          )));
    return ok ? [] : ["commerce"];
  } catch {
    return ["commerce"];
  }
}
