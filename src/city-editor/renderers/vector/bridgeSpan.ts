import { bridgeGeometry, isRiverBridge } from "@/city-editor/generators/vector/geometry/network";
import { regionProbe } from "@/city-editor/generators/vector/geometry/regions";
import { pointSegmentDistance } from "@/city-editor/generators/vector/geometry/sampling";
import type { PathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorBridge, VectorCityDocument } from "@/city-editor/types/vector/document";

/** What a bridge's end stands on, from the water's edge: enough to cover the road's end, which stops up to a metre short. */
export const ABUTMENT_METERS = 1;
const STEP_METERS = 0.1;
/** No bridge is drawn shorter than this. */
const MIN_LENGTH_METERS = 2;

/**
 * A bridge as it is drawn: from bank to bank. The document's bridge also takes in the dry landings that its roads meet
 * on, metres from the water; drawn that long, its parapets would close the roads that run along the river.
 */
export function drawnBridge(
  doc: VectorCityDocument,
  bridge: VectorBridge,
  waters: Map<string, PathSurface>
): { from: Point; to: Point; deck: Point[] } {
  const { from, to, deck } = bridgeGeometry(doc, bridge, waters),
    water = isRiverBridge(bridge) ? waters.get(bridge.riverAnchor.pathId) : undefined;
  if (!water) return { from, to, deck };
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]),
    axis: Point = [(to[0] - from[0]) / length, (to[1] - from[1]) / length],
    half = Math.hypot(deck[3][0] - deck[0][0], deck[3][1] - deck[0][1]) / 2,
    probe = regionProbe(water),
    banks = [water.outer, ...water.holes].flatMap(ring =>
      ring.map((p, i): [Point, Point] => [p, ring[(i + 1) % ring.length]])
    ),
    /** Whether the bridge's whole width, `d` metres from its start, stands clear of the water. */
    dry = (d: number) =>
      [-1, -0.5, 0, 0.5, 1].every(k => {
        const p: Point = [from[0] + axis[0] * d - axis[1] * half * k, from[1] + axis[1] * d + axis[0] * half * k];
        return (
          !probe.contains(p) &&
          (!probe.near(p, ABUTMENT_METERS) || banks.every(([a, b]) => pointSegmentDistance(p, a, b) >= ABUTMENT_METERS))
        );
      }),
    reach = (length - MIN_LENGTH_METERS) / 2;
  let start = 0,
    end = length;
  while (start + STEP_METERS < reach && dry(start + STEP_METERS)) start += STEP_METERS;
  while (length - end + STEP_METERS < reach && dry(end - STEP_METERS)) end -= STEP_METERS;
  const at = (d: number, k: number): Point => [
    from[0] + axis[0] * d - axis[1] * half * k,
    from[1] + axis[1] * d + axis[0] * half * k
  ];
  return { from: at(start, 0), to: at(end, 0), deck: [at(start, -1), at(end, -1), at(end, 1), at(start, 1)] };
}
