import RBush from "rbush";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import type { Point } from "@/city-editor/types/document";
import type { VectorCityDocument, VectorPlacement } from "@/city-editor/types/vector/document";
import type { VectorBlock, VectorPolygon } from "@/city-editor/types/vector/generation";

/** The land of `blocks` no site takes. */
export function vectorPerimeterResidual(doc: VectorCityDocument, blocks: VectorBlock[]) {
  const index = new RBush<{
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    polygon: VectorPlacement["site"];
  }>();
  for (const polygon of vectorOccupiedSites(doc, "reserved"))
    index.insert({
      minX: Math.min(...polygon.outer.map(p => p[0])),
      minY: Math.min(...polygon.outer.map(p => p[1])),
      maxX: Math.max(...polygon.outer.map(p => p[0])),
      maxY: Math.max(...polygon.outer.map(p => p[1])),
      polygon
    });
  // Set operations can leave slivers that are not simple polygons; residual land is display-only, so they go.
  const valid = (ring: Point[]) =>
    ring.length >= 3 && simpleContour(ring, true) && regionArea({ outer: ring, holes: [] }) > 1e-9;
  return blocks.flatMap(block => {
    const sites = index
        .search({
          minX: Math.min(...block.outer.map(p => p[0])),
          minY: Math.min(...block.outer.map(p => p[1])),
          maxX: Math.max(...block.outer.map(p => p[0])),
          maxY: Math.max(...block.outer.map(p => p[1]))
        })
        .map(item => item.polygon),
      // The block object is shared with the plan cache, so its outline is unchanged; the sites over it decide.
      key = JSON.stringify(sites),
      known = residuals.get(block);
    if (known?.key === key) return structuredClone(known.land);
    let land: VectorPolygon[];
    try {
      land = regionBoolean([block], sites, "difference").filter(p => valid(p.outer) && p.holes.every(valid));
    } catch {
      // The clipping kernel can fail on near-degenerate parcels; residual land is display-only, so that parcel shows
      // none. Burgage parcels are recorded in whole centimetres like their houses, which removed the failures measured
      // in B2 (plan §8.4); this stays as the guard.
      land = [];
    }
    residuals.set(block, { key, land });
    return structuredClone(land);
  });
}
/** Residual land of a cached plan block, by the occupied sites it was cut with. */
const residuals = new WeakMap<object, { key: string; land: VectorPolygon[] }>();
