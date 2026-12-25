import { planCirculadeLayout } from "@/city-editor/generators/circuladeLayout";
import {
  bramCoreRadiusMeters,
  planPolygonalCirculadeLayout,
  urbanDiskRadiusMeters
} from "@/city-editor/generators/polygonalCirculadeLayout";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion } from "@/city-editor/generators/vector/geometry/regions";
import { densify, ringDistance } from "@/city-editor/generators/vector/geometry/rings";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import { ringsClearOf } from "./concentricRings";
import { wallSurfaces } from "./landBlocks";

/** Side street width relative to a main street (5 m to 3 m by default). */
export const MINOR_STREET_WIDTH_RATIO = 0.6;
/**
 * The mesh editor's concentric plans (P4d), laid before the routed streets: a circulade's organic rings, spokes
 * and through street (`planCirculadeLayout`), or Bram's sixteen-sided core (`planPolygonalCirculadeLayout`), around
 * the site centre and sized to the built-up disc as the mesh editor sizes them. Rings and spokes are side streets;
 * the through street is a main street. Each line breaks where it would cross water, a precinct or a wall; the rings
 * and spokes are first carried round the civic centre (`ringsClearOf`).
 */
export function layConcentricStreets(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  extended: Set<string>
) {
  const hub = doc.site!.center,
    radius = Math.max(...doc.site!.domain.flatMap(d => d.outer.map(p => distance(p, hub)))),
    walled = Object.values(doc.paths).some(p => p.role === "wall"),
    urban = urbanDiskRadiusMeters(radius, walled),
    plan =
      settings.layout === "bram"
        ? planPolygonalCirculadeLayout(hub, settings.seed, bramCoreRadiusMeters(urban), true, 16)
        : planCirculadeLayout(hub, urban, settings.seed, true),
    main = settings.roadWidthMeters / 2,
    side = main * MINOR_STREET_WIDTH_RATIO;
  // The rings wrap the civic centre instead of breaking at it (P9h-3), kept off it as `layRoadRuns` keeps them off.
  const civic = Object.entries(doc.environment?.features ?? {})
      .filter(([id]) => id.startsWith("feature:civic-"))
      .map(([, f]) => f.boundary),
    reach = side + settings.clearanceMeters + 1.5,
    { rings, spokes } = civic.length
      ? ringsClearOf(
          hub,
          plan.ringRoads,
          plan.radialRoads,
          p => containsRegion(civic, p) || civic.some(c => ringDistance(p, c.outer) <= reach)
        )
      : { rings: plan.ringRoads, spokes: plan.radialRoads };
  for (const ring of rings) layRoadRuns(doc, ring, true, "auto-ring", side, settings, extended);
  for (const spoke of spokes) layRoadRuns(doc, spoke, false, "auto-spoke", side, settings, extended);
  layRoadRuns(doc, plan.throughRoad, false, "auto-through", main, settings, extended);
}
/** The line of a razed wall as open road runs, cut back from water by the road's clearance (P4b). The runs are
 * reached by the street routing, so their ends are no route ports. */
export function boulevard(
  doc: VectorCityDocument,
  line: VectorPath,
  settings: VectorGenerationSettings,
  extended: Set<string>
) {
  const points = samplePath(line).map(s => s.point);
  layRoadRuns(doc, points, true, "auto-boulevard", settings.roadWidthMeters / 2, settings, extended);
}
/**
 * Lay `points` as generated roads, broken wherever they would enter water, a reserved precinct, a wall or the
 * site edge (kept off by the road's clearance). A closed line that stays clear is one closed road. Runs shorter
 * than 10 m are dropped; the ends of the runs are no route ports, the street routing reaches them.
 */
function layRoadRuns(
  doc: VectorCityDocument,
  points: Point[],
  closed: boolean,
  prefix: string,
  half: number,
  settings: VectorGenerationSettings,
  extended: Set<string>
) {
  const line = closed && distance(points[0], points.at(-1)!) >= 1e-6 ? [...points, points[0]] : points,
    keepOff = [
      ...allVectorWater(doc).map(w => ({ outer: w.outer, holes: w.holes })),
      ...featureReservations(doc),
      ...wallSurfaces(doc)
    ],
    reach = half + settings.clearanceMeters + 1,
    clear = (p: Point) =>
      containsRegion(doc.site!.domain, p) &&
      doc.site!.domain.every(d => ringDistance(p, d.outer) > reach) &&
      !keepOff.some(w => containsRegion([w], p)) &&
      keepOff.every(w => ringDistance(p, w.outer) > reach && w.holes.every(h => ringDistance(p, h) > reach)),
    dense = densify(line, 2, closed);
  let number = 0;
  const road = (run: Point[], isClosed: boolean) => {
    let id = `${prefix}:${number++}`;
    while (Object.hasOwn(doc.paths, id)) id = `${prefix}:${number++}`;
    doc.paths[id] = {
      id,
      revision: 0,
      role: "road",
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource(run, "freehand", isClosed, 0.1),
      width: { leftMeters: half, rightMeters: half, stations: [] }
    };
    extended.add(id);
  };
  if (closed && dense.every(clear)) {
    road(dense, true);
    return;
  }
  let run: Point[] = [];
  const flush = () => {
    if (run.length >= 2) {
      let length = 0;
      for (let i = 1; i < run.length; i++) length += distance(run[i - 1], run[i]);
      if (length > 10) road(run, false);
    }
    run = [];
  };
  // A closed line starts its walk at a blocked point so no run is split across the seam.
  const start = closed ? dense.findIndex(p => !clear(p)) : -1;
  for (let i = 1; i <= dense.length; i++) {
    const p = dense[closed ? (start + i) % dense.length : i - 1];
    if (!clear(p)) flush();
    else if (!run.length || distance(run.at(-1)!, p) > 1e-3) run.push(p);
  }
  flush();
}
