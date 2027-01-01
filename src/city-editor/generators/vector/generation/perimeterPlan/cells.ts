import RBush from "rbush";
import type { BurgagePlanContext } from "@/city-editor/generators/burgage/perimeterCell";
import { burgagePerimeterCell } from "@/city-editor/generators/burgage/perimeterCell";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { buildOrganicStreetCell, COARSE_STREET_WIDTH_METERS } from "@/city-editor/generators/organicBlocks";
import { buildPerimeterBlocks } from "@/city-editor/generators/perimeterBlocks";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/document";
import type { VectorBlock } from "@/city-editor/types/vector/generation";
import { growthRandom } from "@/utils/urbanMorphology";
import { boxOf } from "./boxes";
import { ceContext, ceParameters, districtFace } from "./ceInputs";
import { freshCell, keepCellResult, keptCellResult } from "./planCache";
import { recordableFabricLines, roundedOrigin } from "./records";
import type {
  CellPlan,
  FabricLine,
  PerimeterCellJob,
  PerimeterCellResult,
  PerimeterPlanContext,
  PerimeterStreetPlan
} from "./types";

const lineLength = (points: Point[]) =>
  points.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);
/** Fraction of the polyline's length at its closest point to `p`. */
function lineParameter(points: Point[], p: Point): number {
  const hit = nearestOnPolyline(p, points),
    total = lineLength(points);
  if (total <= 0) return 0;
  const before = lineLength(points.slice(0, hit.segIndex + 1)),
    a = points[hit.segIndex],
    b = points[Math.min(hit.segIndex + 1, points.length - 1)];
  return Math.min(1, Math.max(0, (before + Math.hypot(b[0] - a[0], b[1] - a[1]) * hit.t) / total));
}

/** Where the lanes of a street block end on the district streets near it. */
function laneAttachments(lanes: readonly FabricLine[], nearby: PerimeterCellJob["nearby"]): CellPlan["attachments"] {
  const attachments: CellPlan["attachments"] = [];
  lanes.forEach((lane, laneIndex) => {
    for (const end of [0, 1] as const) {
      const p = end === 0 ? lane.points[0] : lane.points.at(-1)!;
      // Lane ends lie on the block, so every street within 0.1 mm is among the nearby streets.
      const street = nearby.find(n => nearestOnPolyline(p, n.street.points).dist <= 1e-4);
      if (street)
        attachments.push({ lane: laneIndex, end, street: street.index, t: lineParameter(street.street.points, p) });
    }
  });
  return attachments;
}

/** Street-block jobs of every district, in district then street-block order. */
export function perimeterCellJobs(context: PerimeterPlanContext, plans: PerimeterStreetPlan[]): PerimeterCellJob[] {
  const reach = Math.max(COARSE_STREET_WIDTH_METERS, context.laneWidthMeters) + 1;
  return plans.flatMap(plan => {
    const streetIndex = new RBush<{ minX: number; minY: number; maxX: number; maxY: number; index: number }>();
    streetIndex.load(plan.streets.map((l, index) => ({ ...boxOf(l.points), index })));
    return plan.cells.map(cell => ({
      districtId: plan.districtId,
      cell,
      nearby: streetIndex
        .search(boxOf(cell.ring, reach))
        .sort((a, b) => a.index - b.index)
        .map(item => ({ index: item.index, street: plan.streets[item.index] }))
    }));
  });
}

/** The draws of a castle town's compounds lie below this. */
const COMPOUND_DRAW = 0.02;

/** One street block of burgage plots: its lanes, plots and house fronts (plan §5). */
function computeBurgageCell(
  context: PerimeterPlanContext,
  burgage: BurgagePlanContext,
  job: PerimeterCellJob
): PerimeterCellResult {
  const { districtId, cell, nearby } = job,
    local = burgagePerimeterCell(
      burgage,
      cell,
      context.seed,
      context.laneWidthMeters,
      nearby.map(n => n.street)
    );
  const lanes = recordableFabricLines(local.lanes, roundedOrigin(cell.ring));
  // In whole centimetres, as the houses on them are recorded: their shared edges then coincide exactly, and the
  // residual land's clipping does not meet two edges a few millimetres apart.
  const parcel = (ring: Point[], id: string): VectorBlock => {
    const outer = ring.map((p): Point => [Math.round(p[0] * 100) / 100 || 0, Math.round(p[1] * 100) / 100 || 0]);
    return {
      id,
      outer,
      holes: [],
      areaMeters2: regionArea({ outer, holes: [] }),
      frontage: [],
      reachable: true
    };
  };
  return {
    cell: {
      id: cell.id,
      districtId,
      ring: cell.ring,
      lanes,
      attachments: laneAttachments(lanes, nearby),
      mouths: [],
      plots: local.plots,
      ...(local.drains.length ? { drains: local.drains } : {})
    },
    // The plots and the open ground are the street block's parcels: what no house covers is yard and garden.
    // Clipping can leave a ring a validated block refuses (a repeated or collinear point); that land is left out.
    blocks: [
      // Named as compact parcels are (`<street block>:parcel:<n>`): the wards, the parks and the facilities' barred
      // blocks find their street block from that name (`streetBlockOf`).
      ...local.plots.map((p, i) => parcel(p.ring, `${cell.id}:parcel:${i}`)),
      ...local.open.map((ring, i) => parcel(ring, `${cell.id}:parcel:${local.plots.length + i}`))
    ].filter(b => simpleContour(b.outer, true) && b.areaMeters2 > 1e-6),
    houses: [
      ...local.houses.map(polygon => ({
        cellId: cell.id,
        districtId,
        polygon,
        draw: growthRandom(JSON.stringify(polygon))
      })),
      // Rear houses draw in the upper half: their recorded draw orders them among themselves.
      ...local.rearHouses.map(polygon => ({
        cellId: cell.id,
        districtId,
        polygon,
        draw: 0.5 + 0.5 * growthRandom(JSON.stringify(polygon)),
        rear: true as const
      })),
      // Long houses stand with the street house before them, in its turn.
      ...local.tenements.map(({ ring, households, behind }) => ({
        cellId: cell.id,
        districtId,
        polygon: ring,
        draw: growthRandom(JSON.stringify(behind ?? ring)),
        households
      })),
      // A compound's outbuildings stand with its main house, as a farmstead's do.
      ...(local.compounds ?? []).flatMap(({ id, buildings }) => {
        // They stand before the townspeople's houses fill up: the lord's men hold the town.
        const draw = COMPOUND_DRAW * growthRandom(JSON.stringify(buildings[0]));
        return buildings.map((polygon, i) => ({
          cellId: cell.id,
          districtId,
          polygon,
          draw,
          farmstead: id,
          ...(i ? { outbuilding: true as const } : {})
        }));
      })
    ]
  };
}

function computePerimeterCell(context: PerimeterPlanContext, job: PerimeterCellJob): PerimeterCellResult {
  if (context.burgage) return computeBurgageCell(context, context.burgage, job);
  const { districtId, cell, nearby } = job,
    local = context.classic
      ? buildPerimeterBlocks(
          districtFace(districtId),
          cell.ring,
          cell.boundaries,
          ceParameters(context),
          context.seed,
          true,
          true
        )
      : buildOrganicStreetCell(
          districtFace(districtId),
          cell,
          ceParameters(context),
          context.seed,
          ceContext(context),
          nearby.map(n => n.street)
        );
  const lanes = recordableFabricLines(
    local.lanes.map(l => ({ points: l.points, widthMeters: l.widthMeters })),
    roundedOrigin(cell.ring)
  );
  return {
    cell: {
      id: cell.id,
      districtId,
      ring: cell.ring,
      lanes,
      attachments: laneAttachments(lanes, nearby),
      mouths: [],
      ...(local.plots?.length ? { plots: local.plots.map(p => ({ ...p, kind: "plot" as const })) } : {})
    },
    blocks: local.blocks.map((outer, i) => ({
      id: `${cell.id}:parcel:${i}`,
      outer,
      holes: [],
      areaMeters2: regionArea({ outer, holes: [] }),
      frontage: [],
      reachable: true
    })),
    houses: [
      ...local.buildings.map(b => ({
        cellId: cell.id,
        districtId,
        polygon: b.polygon,
        draw: b.occupancyDraw ?? growthRandom(JSON.stringify(b.polygon))
      })),
      ...(local.rearBuildings ?? []).map(b => ({
        cellId: cell.id,
        districtId,
        polygon: b.polygon,
        draw: 0.5 + 0.5 * (b.occupancyDraw ?? growthRandom(JSON.stringify(b.polygon))),
        rear: true as const
      }))
    ]
  };
}

/** Second step: one street block's lanes, parcels and candidate lots on its own random stream. Pure. */
export function planPerimeterCell(context: PerimeterPlanContext, job: PerimeterCellJob): PerimeterCellResult {
  const known = keptCellResult(context, job);
  if (known) return known;
  const result = computePerimeterCell(context, job);
  keepCellResult(context, job, result);
  return freshCell(result);
}
