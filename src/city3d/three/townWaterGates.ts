import * as THREE from "three";
import type { TownWallStyle } from "@/buildings/fortifications/townWallStyle";
import { type WaterGatePlacement, waterGateLayout } from "@/buildings/fortifications/waterGateLayout";
import type { StructureMassing } from "@/city-editor/types/contracts/structureMassing";

/** A river's crossing of a town wall, as the structure massing laid it (`waterGateMassesAt`). */
export interface TownWaterGate {
  id: string;
  frame: { point: [number, number]; tangent: [number, number]; inward: [number, number] };
  openingMeters: number;
  wallWidthMeters: number;
  wallHeightMeters: number;
  /** Level of the river's surface, in the massing's heights. */
  waterMeters: number;
  works: { kind: "arch" | "chain"; raised: boolean };
  maxSpanMeters: number;
}

/** Farthest a curtain run may end from the opening's edge and still give the walk's level there. */
const RUN_END_REACH_METERS = 1.5;
/** The swept curtain runs this far into the bank towers. */
const CURTAIN_OVERLAP_METERS = 0.3;

/** The level of the walk of the curtain run that ends at `edge`. */
function walkLevelAt(edge: [number, number], runs: readonly StructureMassing[]): number | undefined {
  let best = RUN_END_REACH_METERS,
    level: number | undefined;
  for (const run of runs) {
    const line = run.centerline;
    if (!line?.length) continue;
    for (const i of [0, line.length - 1]) {
      const distance = Math.hypot(line[i][0] - edge[0], line[i][1] - edge[1]);
      if (distance >= best) continue;
      best = distance;
      level = run.topElevationsMeters?.[i] ?? run.baseElevationMeters + run.heightMeters;
    }
  }
  return level;
}

/**
 * The Blender-built parts of one water gate over its massing: which structures they replace, where each part stands
 * and the curtain to sweep over the bays. Undefined where a castle's curtain has cut the gate's massing.
 */
export function placeWaterGate(
  gate: TownWaterGate,
  style: TownWallStyle,
  structures: readonly StructureMassing[],
  runs: readonly StructureMassing[]
) {
  const own = (name: string) => structures.findIndex(part => part.id === `gate:${gate.id}:${name}`),
    flanks = [own("flank:0"), own("flank:1")],
    span = own(gate.works.kind === "chain" ? "chain" : "lintel");
  if (span < 0 || flanks.some(i => i < 0)) return undefined;
  const { point, tangent, inward } = gate.frame,
    field: [number, number] = [-inward[0], -inward[1]],
    // The parts' +X: the field side turned a quarter left.
    axis: [number, number] = [-field[1], field[0]],
    at = (s: number): [number, number] => [point[0] + axis[0] * s, point[1] + axis[1] * s],
    half = gate.openingMeters / 2,
    // Flank 0 stands at the tangent's start.
    turned = axis[0] * tangent[0] + axis[1] * tangent[1] < 0,
    banks = turned ? [flanks[1], flanks[0]] : flanks,
    walk = ([-1, 1] as const).map((sign, i) => {
      const flank = structures[banks[i]];
      return walkLevelAt(at(sign * half), runs) ?? flank.baseElevationMeters + flank.heightMeters - 2.5;
    }) as [number, number],
    layout = waterGateLayout({
      style,
      openingMeters: gate.openingMeters,
      wallWidthMeters: gate.wallWidthMeters,
      wallHeightMeters: gate.wallHeightMeters,
      waterMeters: gate.waterMeters,
      walkMeters: walk,
      works: gate.works,
      maxSpanMeters: gate.maxSpanMeters
    });
  if (!layout) return undefined;
  const grate = own("grate"),
    indexOf = (p: WaterGatePlacement) =>
      p.role === "tower" ? banks[p.along < 0 ? 0 : 1] : p.role === "grate" && grate >= 0 ? grate : span;
  const ends = [at(-half - CURTAIN_OVERLAP_METERS), at(half + CURTAIN_OVERLAP_METERS)];
  const curtain: StructureMassing | undefined = layout.curtain && {
    ...structures[span],
    kind: "wall",
    centerline: ends,
    ribbonOffsets: undefined,
    widthMeters: gate.wallWidthMeters,
    // A point on the town side: the battlements face away from it.
    anchor: [point[0] + inward[0] * 100, point[1] + inward[1] * 100],
    baseElevationMeters: layout.curtain.base,
    heightMeters: layout.curtain.top - layout.curtain.base,
    baseElevationsMeters: ends.map(() => layout.curtain!.base),
    topElevationsMeters: ends.map(() => layout.curtain!.top)
  };
  return {
    replaced: structures
      .filter(part => part.id.startsWith(`gate:${gate.id}:`) && !part.id.endsWith(":foundation"))
      .map(part => part.id),
    span,
    curtain,
    parts: layout.placements.map(p => ({
      part: p.part,
      index: indexOf(p),
      matrix: placementMatrix(p, at(p.along), field)
    }))
  };
}

/** Plan [x, y] is 3D (x, -z); the part's +Z faces the field. */
function placementMatrix(p: WaterGatePlacement, foot: [number, number], [fx, fy]: [number, number]): THREE.Matrix4 {
  const [sx, sy, sz] = p.scale,
    x = foot[0] + fx * p.field,
    y = foot[1] + fy * p.field;
  return new THREE.Matrix4().set(-fy * sx, 0, fx * sz, x, 0, sy, 0, p.base, -fx * sx, 0, -fy * sz, -y, 0, 0, 0, 1);
}
