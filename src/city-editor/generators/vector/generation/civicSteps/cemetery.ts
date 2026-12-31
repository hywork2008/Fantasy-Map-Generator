import { polygonArea } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { isNaturalRiverPath } from "@/city-editor/generators/vector/generation/townMoat";
import { regionsExceed, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorBurialSite, VectorPolygon } from "@/city-editor/types/vector/generation";
import type { BurialCultureProfile } from "@/data/burialCultures";

/** Clear of every road surface, the water and the other civic land, by this much. */
const CEMETERY_CLEARANCE_METERS = 3;

/**
 * A cemetery sited by the mesh editor's zoning rules (`wards.ts`) on the meshless site (P6a). Outside the town it
 * lies alongside an approach road (its middle about 25 m from the road) beyond the built-up disc, best some 120 m
 * past the town's edge; a culture that burns its dead on a river bank takes the bank nearest the centre.
 */
export function siteVectorCemetery(
  doc: VectorCityDocument,
  site: Exclude<VectorBurialSite, "churchyard">,
  size: { lengthMeters: number; depthMeters: number },
  taken: VectorPolygon[],
  profile: BurialCultureProfile
): { boundary: VectorPolygon; center: Point; axes: [Point, Point] } | undefined {
  const center = doc.site!.center,
    water = allVectorWater(doc),
    roads = Object.values(doc.paths).filter(p => p.role === "road"),
    blocked = [...roads.map(pathSurface), ...taken],
    half = doc.frame.extentMeters / 2 - 2,
    // The built-up disc: the site as sized for the houses.
    radius = Math.max(
      ...doc.site!.domain.flatMap(p => p.outer).map(p => Math.hypot(p[0] - center[0], p[1] - center[1]))
    ),
    rng = makeRng(`${doc.recipe.seed}:cemetery:${profile.id}`),
    depth = size.depthMeters,
    length = Math.max(size.lengthMeters, site === "extramural" ? 30 : 20);
  const candidates: { boundary: VectorPolygon; center: Point; axes: [Point, Point]; score: number }[] = [];
  const lines = site === "extramural" ? roads : Object.values(doc.paths).filter(isNaturalRiverPath);
  for (const line of lines) {
    const offset =
      site === "extramural"
        ? depth / 2 + 8
        : Math.max(line.width.leftMeters, line.width.rightMeters) + depth / 2 + CEMETERY_CLEARANCE_METERS;
    const samples = samplePath(line).map(s => s.point);
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1],
        b = samples[i],
        span = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (span < 1e-6) continue;
      const u: Point = [(b[0] - a[0]) / span, (b[1] - a[1]) / span];
      for (let t = 0; t < span; t += 10) {
        const p: Point = [a[0] + u[0] * t, a[1] + u[1] * t],
          out = Math.hypot(p[0] - center[0], p[1] - center[1]) - radius;
        if (site === "extramural" ? out < depth || out > 260 : out > -depth) continue;
        for (const side of [1, -1]) {
          const v: Point = [-u[1] * side, u[0] * side],
            c: Point = [p[0] + v[0] * offset, p[1] + v[1] * offset],
            corner = (du: number, dv: number): Point => [c[0] + u[0] * du + v[0] * dv, c[1] + u[1] * du + v[1] * dv],
            rect = (grow: number) => [
              corner(-length / 2 - grow, -depth / 2 - grow),
              corner(length / 2 + grow, -depth / 2 - grow),
              corner(length / 2 + grow, depth / 2 + grow),
              corner(-length / 2 - grow, depth / 2 + grow)
            ],
            outer = rect(0);
          if (outer.some(q => Math.abs(q[0]) > half || Math.abs(q[1]) > half)) continue;
          const ccw = (ring: Point[]) => (polygonArea(ring) < 0 ? ring.reverse() : ring),
            boundary: VectorPolygon = { outer: ccw(outer), holes: [] },
            grown: VectorPolygon = { outer: ccw(rect(CEMETERY_CLEARANCE_METERS)), holes: [] },
            wet = (regions: VectorPolygon[]) => regionsOverlap([grown], regions, 1e-5);
          if (wet(water) || wet(blocked)) continue;
          if (
            site === "extramural"
              ? regionsOverlap([boundary], doc.site!.domain, 1e-5)
              : regionsExceed([boundary], doc.site!.domain, 1e-5)
          )
            continue;
          // The mesh editor's scores: near the gate road some 120 m out, or the bank nearest the centre.
          const score =
            site === "extramural"
              ? 30 / (1 + Math.abs(out - 120) / 60) +
                (profile.zoning === "topographic_hill" || profile.zoning === "isolated_highland" ? out * 0.2 : 0) +
                rng() * 10
              : -Math.hypot(c[0] - center[0], c[1] - center[1]) + rng() * 10;
          candidates.push({ boundary, center: c, axes: [u, v], score });
        }
      }
    }
  }
  return candidates.sort((x, y) => y.score - x.score)[0];
}
