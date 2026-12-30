import { pointInPolygon } from "@/city-editor/generators/geom";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { gateOpening } from "@/city-editor/generators/vector/geometry/network";
import { regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { townWallPaths } from "@/city-editor/generators/vector/townWalls";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { CASTLE_POSTERN_ID } from "./castleIds";
import { descriptorRoadIndex, OPEN_SEAM_METERS, openTownRing, wallBerm } from "./suburbs";

/** Half the width of the faubourg either side of its approach road. */
const FAUBOURG_HALF_METERS = 45;
/** A road ending this close to the wall line ends at its gate. */
const GATE_METERS = 15;

/** True when the town asks for the mesh editor's extramural shanty: an FMG city by its burg's flag, a standalone town
 * by `config.features.shanty`. */
export const wantsShanty = (doc: VectorCityDocument) =>
  // A hamlet has no shanty whatever its flag (docs/plan/ce-meshless-burg-group-generation.md §5.2.5).
  doc.context.settlementGroup !== "hamlet" &&
  (doc.site?.descriptor
    ? !!doc.site.descriptor.burg.shanty
    : !!doc.context.requestedSettings?.config?.features?.shanty);

/**
 * Land for the extramural shanty of a walled town (P6h). The mesh editor picks its shanty cells in the band from
 * just inside the wall's reach to 1.8 times it, in the cone of the two busiest approaches (`pickShanty`); a meshless
 * site ends at the wall, so the site grows by a strip along each of those roads from the wall out to that band's
 * outer edge, clear of water and reserved ground. The urban stage then picks the shanty blocks on it. An open town's
 * band runs from the edge of its own land (P9e-4), its strips a seam apart from it as its roadside strips are.
 */
export function raiseVectorShantyLand(
  doc: VectorCityDocument,
  /** The town's land runs on beyond its wall as residential outskirts (P9h-3): the strips start a seam beyond it. */
  outskirts = false
): {
  document: VectorCityDocument;
  grown: boolean;
  added?: boolean;
} {
  const site = doc.site;
  if (!site || !wantsShanty(doc)) return { document: doc, grown: false };
  const wall = townWallPaths(doc).find(p => pathIsClosed(p) && !p.id.includes("inner")),
    open = wall ? undefined : openTownRing(doc);
  if (!wall && !open) return { document: doc, grown: false };
  const ring = wall ? samplePath(wall).map(s => s.point) : open!,
    center = site.center,
    borderR = Math.max(...ring.map(p => Math.hypot(p[0] - center[0], p[1] - center[1]))),
    reach = borderR * 1.8,
    half = doc.frame.extentMeters / 2 - 4,
    descriptorRoads = site.descriptor?.roads ?? [],
    wallGap = (q: Point) => Math.min(...ring.map((a, i) => pointSegmentDistance(q, a, ring[(i + 1) % ring.length])));
  const approaches = Object.values(doc.paths)
    .filter(p => p.role === "road" && !p.id.startsWith("auto-approach:") && p.id !== CASTLE_POSTERN_ID)
    .map(p => {
      const i = descriptorRoadIndex(descriptorRoads, p.id);
      return { path: p, traffic: i >= 0 ? (descriptorRoads[i].traffic ?? 0) : 0 };
    })
    // A road through the wall, or one ending at its gate.
    .filter(r => {
      const line = samplePath(r.path).map(s => s.point);
      return (
        line.some(q => !pointInPolygon(q, ring)) && line.some(q => pointInPolygon(q, ring) || wallGap(q) < GATE_METERS)
      );
    })
    .sort((a, b) => b.traffic - a.traffic || (a.path.id < b.path.id ? -1 : 1))
    .slice(0, 2);
  const strips: VectorPolygon[] = [];
  for (const { path } of approaches) {
    // The road's run beyond the wall, out to the band's outer edge.
    // Every 5 m, so the run starts at the wall even on a two-point road.
    const coarse = samplePath(path).map(s => s.point),
      line = coarse
        .slice(1)
        .flatMap((b, i): Point[] => {
          const a = coarse[i],
            n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5));
          return Array.from(
            { length: n },
            (_, k): Point => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]
          );
        })
        .concat([coarse.at(-1)!]),
      outward = pointInPolygon(line[0], ring) || wallGap(line[0]) < wallGap(line.at(-1)!) ? line : [...line].reverse(),
      first = outward.findIndex(q => !pointInPolygon(q, ring)),
      run = outward.slice(Math.max(0, first)).filter(q => Math.hypot(q[0] - center[0], q[1] - center[1]) <= reach);
    // One straight strip from the wall crossing to the band's edge: overlapping pieces at bends pinch the outline.
    if (run.length < 2) continue;
    const a = run[0],
      b = run.at(-1)!,
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 10) continue;
    const n: Point = [(-(b[1] - a[1]) / l) * FAUBOURG_HALF_METERS, ((b[0] - a[0]) / l) * FAUBOURG_HALF_METERS],
      quad: Point[] = [
        [a[0] + n[0], a[1] + n[1]],
        [b[0] + n[0], b[1] + n[1]],
        [b[0] - n[0], b[1] - n[1]],
        [a[0] - n[0], a[1] - n[1]]
      ];
    strips.push({
      outer: quad.map(([x, y]): Point => [Math.max(-half, Math.min(half, x)), Math.max(-half, Math.min(half, y))]),
      holes: []
    });
  }
  if (!strips.length) return { document: doc, grown: false };
  let land = regionBoolean(strips, [], "union");
  // Clear of water, reserved ground and the wall.
  land = regionBoolean(
    land,
    [
      ...allVectorWater(doc),
      ...featureReservations(doc),
      ...(open
        ? (site.edge ?? site.domain).flatMap(r => [r, ...wallBerm(r.outer, OPEN_SEAM_METERS)])
        : [
            { outer: ring, holes: [] },
            // A berm before the wall keeps the strip off the gate openings, which belong to the town's land.
            // Also subtract each gate opening with a seam, because wider walls/gates protrude past 8 m.
            ...wallBerm(ring, 8),
            ...Object.values(doc.connections.gates).flatMap(g => {
              const opening = gateOpening(doc, g);
              return [{ outer: opening, holes: [] }, ...wallBerm(opening, OPEN_SEAM_METERS)];
            }),
            ...(outskirts ? (site.edge ?? site.domain).flatMap(r => [r, ...wallBerm(r.outer, OPEN_SEAM_METERS)]) : [])
          ])
    ],
    "difference"
  ).filter(r => regionArea(r) > 400);
  if (!land.length) return { document: doc, grown: false };
  const domain = regionBoolean(site.domain, land, "union");
  // A strip meeting the site outline at a sliver can pinch it; such a town keeps its site.
  if (!domain.every(p => simpleContour(p.outer, true) && p.holes.every(h => simpleContour(h, true))))
    return { document: doc, grown: false };
  return {
    document: { ...doc, site: { ...site, domain, ...(open ? { edge: site.edge ?? site.domain } : {}) } },
    grown: true,
    added: true
  };
}
