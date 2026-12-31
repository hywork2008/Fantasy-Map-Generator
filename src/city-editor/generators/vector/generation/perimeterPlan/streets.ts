import RBush from "rbush";
import { burgageSetting, burgageStreetCellMeters } from "@/city-editor/generators/burgage/perimeterCell";
import { nearestOnPolyline, polygonCentroid } from "@/city-editor/generators/geom";
import { planOrganicStreetCells, ROAD_FACADE_CLEARANCE_METERS } from "@/city-editor/generators/organicBlocks";
import type { Point } from "@/city-editor/types/document";
import { boxOf } from "./boxes";
import { ceContext, ceParameters, districtFace } from "./ceInputs";
import { keepStreetPlan, keptStreetPlan, streetPlanKey } from "./planCache";
import { recordableFabricLines, roundedOrigin } from "./records";
import type { PerimeterDistrictJob, PerimeterPlanContext, PerimeterStreetPlan } from "./types";

const roadIndices = new WeakMap<
  object,
  RBush<{ minX: number; minY: number; maxX: number; maxY: number; index: number }>
>();
/** Each side of a district as CE's street plan takes it: along a main road, a neighbour's street or open land. */
function districtBoundaries(context: PerimeterPlanContext, job: PerimeterDistrictJob) {
  let roadIndex = roadIndices.get(context);
  if (!roadIndex) {
    // Bounding boxes only narrow candidates; the original per-road tests and road order still decide.
    roadIndex = new RBush();
    roadIndex.load(context.roads.map((r, index) => ({ ...boxOf(r.points), index })));
    roadIndices.set(context, roadIndex);
  }
  const index = roadIndex,
    roadsNear = (p: Point, reach: number) =>
      index
        .search({ minX: p[0] - reach, minY: p[1] - reach, maxX: p[0] + reach, maxY: p[1] + reach })
        .sort((a, b) => a.index - b.index)
        .map(item => context.roads[item.index]);
  const { outline } = job;
  return outline.map((a, i) => {
    const b = outline[(i + 1) % outline.length],
      mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const road = roadsNear(mid, context.frontageReach).find(
      p => nearestOnPolyline(mid, p.points).dist <= p.frontage + 0.1
    );
    const neighbour = !road ? job.neighbours?.find(n => n.edge === i) : undefined;
    // A street shared with the district across a slit: kept by one, fronted by the other.
    if (neighbour && !neighbour.keep)
      return { a, b, feature: true, barrier: false, setback: ROAD_FACADE_CLEARANCE_METERS };
    return {
      a,
      b,
      feature: !!road,
      barrier: !road,
      setback: road ? ROAD_FACADE_CLEARANCE_METERS : 3,
      ...(neighbour || (!road && job.facilitySides?.includes(i)) ? { shared: true } : {})
    };
  });
}

/** Streets in order, without any street lying wholly on an earlier one (5 cm). Partial overlaps stay. */
function withoutRepeatedStreets<T extends { points: Point[] }>(streets: T[]): T[] {
  const kept: T[] = [],
    index = new RBush<{ minX: number; minY: number; maxX: number; maxY: number; points: Point[] }>();
  for (const street of streets) {
    const near = index.search(boxOf(street.points, 0.05)).map(item => item.points),
      covered = (p: Point) => near.some(points => nearestOnPolyline(p, points).dist <= 0.05);
    let repeated = near.length > 0;
    for (let i = 1; repeated && i < street.points.length; i++) {
      const a = street.points[i - 1],
        b = street.points[i],
        n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5));
      for (let k = 0; repeated && k <= n; k++)
        repeated = covered([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
    if (repeated) continue;
    kept.push(street);
    index.insert({ ...boxOf(street.points), points: street.points });
  }
  return kept;
}

/** First step of a district: CE's perimeter streets and street blocks. Pure in its arguments. */
export function planPerimeterStreets(context: PerimeterPlanContext, job: PerimeterDistrictJob): PerimeterStreetPlan {
  const { districtId, outline } = job,
    fullBoundaries = districtBoundaries(context, job);
  const boundaries = fullBoundaries.map(b => ({ feature: b.feature, barrier: b.barrier, setback: b.setback })),
    key = streetPlanKey(context, job, boundaries),
    known = keptStreetPlan(context, key);
  if (known) return known;
  // Classic keeps the district whole: the mesh editor fills each block by its own rows and lanes, with no
  // organic streets between them. A block of a town on a grid is whole too: its plots front the streets round it.
  const plan = context.classic
    ? { streets: [], cells: [{ id: `${districtId}:classic`, ring: outline, boundaries: fullBoundaries }] }
    : context.wholeBlocks
      ? { streets: [], cells: [{ id: `${districtId}:block`, ring: outline, boundaries: fullBoundaries }] }
      : planOrganicStreetCells(
          districtFace(districtId),
          outline,
          fullBoundaries,
          ceParameters(context),
          context.seed,
          context.burgage
            ? {
                ...ceContext(context),
                // Burgage street blocks are two plot depths across (plan §5.3).
                streetCellMeters: burgageStreetCellMeters(
                  context.burgage,
                  burgageSetting(context.burgage, polygonCentroid(outline))
                )
              }
            : ceContext(context)
        );
  const result: PerimeterStreetPlan = {
    districtId,
    outline,
    boundaries,
    // The CE street plan lists some streets twice (in the fixed inputs, 61 of 355 at 1,000 people). The mesh
    // editor never noticed; saved records would store, draw and measure them twice.
    streets: recordableFabricLines(withoutRepeatedStreets(plan.streets), roundedOrigin(outline)),
    cells: plan.cells
  };
  keepStreetPlan(context, key, result);
  return result;
}
