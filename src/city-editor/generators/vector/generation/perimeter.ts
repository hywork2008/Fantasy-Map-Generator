import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorBlock } from "@/city-editor/types/vector/generation";
import type { VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { perimeterCellJobs, planPerimeterCell } from "./perimeterPlan/cells";
import { perimeterJobs } from "./perimeterPlan/districtJobs";
import { joinPerimeterPlan } from "./perimeterPlan/joinPlan";
import { rotatePlanCache } from "./perimeterPlan/planCache";
import { planPerimeterStreets } from "./perimeterPlan/streets";
import type {
  PerimeterCellResult,
  PerimeterDistrictJob,
  PerimeterDistrictResult,
  PerimeterPlanContext,
  PerimeterRequest,
  PerimeterStreetPlan,
  VectorPerimeterPlan
} from "./perimeterPlan/types";

export const PERIMETER_HOUSE_MODEL = "ce-perimeter-house";

/** A district's plan from its streets and its street blocks' results in street-block order. */
export function assemblePerimeterDistrict(
  plan: PerimeterStreetPlan,
  cells: PerimeterCellResult[]
): PerimeterDistrictResult {
  return {
    district: {
      id: plan.districtId,
      outline: plan.outline,
      boundaries: plan.boundaries,
      streets: plan.streets.map(l => ({ points: l.points, widthMeters: l.widthMeters })),
      mouths: [],
      cells: cells.map(c => c.cell)
    },
    blocks: cells.flatMap(c => c.blocks),
    houses: cells.flatMap(c => c.houses)
  };
}

/** Answers a request here; workers call the same function. */
export function planPerimeterRequest(request: PerimeterRequest): PerimeterStreetPlan[] | PerimeterCellResult[] {
  if (request.kind === "streets") rotatePlanCache();
  return request.kind === "streets"
    ? request.jobs.map(job => planPerimeterStreets(request.context, job))
    : request.jobs.map(job => planPerimeterCell(request.context, job));
}

/** Area used to balance work across workers: the district outline or the street-block ring. */
export function perimeterJobArea(request: PerimeterRequest, index: number): number {
  const ring = request.kind === "streets" ? request.jobs[index].outline : request.jobs[index].cell.ring;
  return (
    Math.abs(
      ring.reduce((sum, p, i) => sum + p[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * p[1], 0)
    ) / 2
  );
}

/** Both steps of one district in place. */
export function planPerimeterDistrict(
  context: PerimeterPlanContext,
  job: PerimeterDistrictJob
): PerimeterDistrictResult {
  const streets = planPerimeterStreets(context, job);
  return assemblePerimeterDistrict(
    streets,
    perimeterCellJobs(context, [streets]).map(cell => planPerimeterCell(context, cell))
  );
}

/** District results from street plans and the flat list of street-block results, both in order. */
export function assemblePerimeterDistricts(
  plans: PerimeterStreetPlan[],
  cells: PerimeterCellResult[]
): PerimeterDistrictResult[] {
  let at = 0;
  return plans.map(plan => {
    const own = cells.slice(at, at + plan.cells.length);
    at += plan.cells.length;
    return assemblePerimeterDistrict(plan, own);
  });
}

/** CE's coarse-district layout for every reachable skeleton block, kept as district and street-block plans.
 * Generated streets and lanes never become `VectorPath`s; their ends on main roads become explicit mouths. */
export function planVectorPerimeter(
  doc: VectorCityDocument,
  blocks: VectorBlock[],
  settings: VectorUrbanSettings
): VectorPerimeterPlan {
  const { context, jobs } = perimeterJobs(doc, blocks, settings);
  return joinPerimeterPlan(
    doc,
    jobs.map(job => planPerimeterDistrict(context, job)),
    settings
  );
}
