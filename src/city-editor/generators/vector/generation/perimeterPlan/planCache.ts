import { packPoints } from "@/city-editor/generators/vector/fabric/pack";
import type { VectorFabric } from "@/city-editor/types/vector/fabric";
import { roundedOrigin } from "./records";
import type {
  PerimeterCellJob,
  PerimeterCellResult,
  PerimeterDistrictJob,
  PerimeterPlanContext,
  PerimeterRequest,
  PerimeterStreetPlan
} from "./types";

/** Everything besides the district's own outline and boundaries that its plan reads. */
const planKeys = new WeakMap<object, string>();
export function planKey(context: PerimeterPlanContext): string {
  let key = planKeys.get(context);
  if (key === undefined) {
    key = JSON.stringify([
      context.seed,
      context.laneWidthMeters,
      context.hub,
      context.extentMeters,
      context.walls,
      !!context.classic,
      context.burgage ?? null,
      context.blockScale ?? 1,
      context.compactV2 ?? null,
      context.subdivided ?? null,
      context.ground ?? null
    ]);
    planKeys.set(context, key);
  }
  return key;
}
/** Street plans of this and the previous generation, by content. Plans are pure in their key, so a dependency
 * update that leaves a district's outline and road frontage unchanged gets the same plan without recomputing.
 * Cached plans are shared and must not be mutated. */
const streetPlans = {
  current: new Map<string, PerimeterStreetPlan>(),
  previous: new Map<string, PerimeterStreetPlan>()
};
/** Street-block results by the cached street block object they came from, for one context key. */
const cellResults = new WeakMap<object, { key: string; nearby: string; result: PerimeterCellResult }>();
export const streetPlanKey = (
  context: PerimeterPlanContext,
  job: PerimeterDistrictJob,
  boundaries: PerimeterStreetPlan["boundaries"]
) =>
  `${planKey(context)}|${job.districtId}|${JSON.stringify(job.outline)}|${JSON.stringify(boundaries)}|${JSON.stringify(job.neighbours ?? [])}|${JSON.stringify(job.facilitySides ?? [])}`;

/** A copy whose parts that joining and adoption extend are new arrays; everything else stays shared. */
export const freshCell = (r: PerimeterCellResult): PerimeterCellResult => ({
  cell: { ...r.cell, lanes: [...r.cell.lanes], attachments: [...r.cell.attachments], mouths: [] },
  blocks: [...r.blocks],
  houses: [...r.houses]
});

/** The kept plan of a district's streets, kept on for the next generation too. */
export function keptStreetPlan(context: PerimeterPlanContext, key: string): PerimeterStreetPlan | undefined {
  const known = streetPlans.current.get(key) ?? streetPlans.previous.get(key);
  if (known) keepStreetPlan(context, key, known);
  return known;
}
/** The kept result of a street block. The cell object itself comes from a cached street plan, so its ring and district
 * streets are unchanged. */
export function keptCellResult(context: PerimeterPlanContext, job: PerimeterCellJob): PerimeterCellResult | undefined {
  const known = cellResults.get(job.cell);
  return known && known.key === planKey(context) && known.nearby === nearbyKey(job)
    ? freshCell(known.result)
    : undefined;
}
/** Keeps a street block's result as it is: joining extends the arrays of the result it is given. */
export function keepCellResult(
  context: PerimeterPlanContext,
  job: PerimeterCellJob,
  result: PerimeterCellResult
): void {
  cellResults.set(job.cell, { key: planKey(context), nearby: nearbyKey(job), result });
}
const nearbyKey = (job: PerimeterCellJob) => job.nearby.map(n => n.index).join(",");

/** Keeps plans computed elsewhere (a worker pool) so later dependency updates here can reuse them. */
export function rememberPerimeterResults(
  request: PerimeterRequest,
  results: PerimeterStreetPlan[] | PerimeterCellResult[]
) {
  if (request.kind === "streets") {
    rotatePlanCache();
    request.jobs.forEach((job, i) => {
      const plan = results[i] as PerimeterStreetPlan;
      keepStreetPlan(request.context, streetPlanKey(request.context, job, plan.boundaries), plan);
    });
  } else {
    // Joining extends the arrays of the result it is given; the cache keeps its own.
    request.jobs.forEach((job, i) => {
      keepCellResult(request.context, job, freshCell(results[i] as PerimeterCellResult));
    });
  }
}
const outlineKeys = new WeakMap<PerimeterStreetPlan, string>();
/** Keeps a street plan, with its seed, lane width, district id and outline as the record stores them (whole
 * centimetres from the rounded origin). */
export function keepStreetPlan(context: PerimeterPlanContext, key: string, plan: PerimeterStreetPlan) {
  streetPlans.current.set(key, plan);
  if (!outlineKeys.has(plan)) {
    const origin = roundedOrigin(plan.outline);
    outlineKeys.set(
      plan,
      `${context.seed}|${context.laneWidthMeters}|${plan.districtId}|${origin}|${packPoints(plan.outline, origin)}`
    );
  }
}
/** True when every district of the records has a kept street plan for the same seed, lane width and outline.
 * Road frontage, walls and the hub are not
 * compared, so a true answer can still miss; it only decides whether preparing the plans is worth starting. */
export function perimeterPlansKept(fabric: Readonly<VectorFabric> | undefined): boolean {
  const districts = Object.values(fabric?.districts ?? {});
  if (!districts.length) return true;
  const kept = new Set(
    [...streetPlans.current.values(), ...streetPlans.previous.values()].map(p => outlineKeys.get(p))
  );
  return districts.every(d => kept.has(`${d.seed}|${d.parameters.laneWidthMeters}|${d.id}|${d.origin}|${d.outline}`));
}
/** Starts a generation: plans kept from before the previous one are dropped. */
export function rotatePlanCache() {
  streetPlans.previous = streetPlans.current;
  streetPlans.current = new Map();
}
