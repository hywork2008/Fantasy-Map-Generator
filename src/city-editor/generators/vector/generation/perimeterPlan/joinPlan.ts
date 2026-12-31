import RBush from "rbush";
import { isBurgageFabric } from "@/city-editor/generators/burgage/profiles";
import { isCompactV2Fabric, isSubdividedFabric } from "@/city-editor/generators/compactBlocks";
import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { createGenerationJoiner } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { plannedRoads } from "@/city-editor/generators/vector/fabric/lines";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/generation/urbanPacking";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { isJapaneseTown } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/document";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { boxOf } from "./boxes";
import { recordableLinePoints, roundedOrigin } from "./records";
import type { FabricLine, PerimeterDistrictResult, VectorPerimeterPlan } from "./types";

/** Where a street or lane that ends at `p` meets a main road, and the node there; undefined away from the roads. */
function roadMouths(
  doc: VectorCityDocument,
  settings: VectorUrbanSettings,
  own: ReadonlySet<string>
): (p: Point) => { target: Point; nodeId: string } | undefined {
  const primary = plannedRoads(doc, own);
  const primarySamples = primary.map(path => ({ path, points: samplePath(path).map(p => p.point) }));
  const primaryIndex = new RBush<{ minX: number; minY: number; maxX: number; maxY: number; index: number }>();
  primaryIndex.load(primarySamples.map((r, index) => ({ ...boxOf(r.points), index })));
  const roadsNear = (p: Point, reach: number) =>
    primaryIndex
      .search({ minX: p[0] - reach, minY: p[1] - reach, maxX: p[0] + reach, maxY: p[1] + reach })
      .sort((a, b) => a.index - b.index)
      .map(item => primarySamples[item.index]);
  const endpointReach =
    Math.max(0, ...primary.map(p => Math.max(p.width.leftMeters, p.width.rightMeters))) +
    settings.laneWidthMeters / 2 +
    0.7 +
    1e-6;
  const water = allVectorWater(doc);
  // Street and lane ends on a main road join it through an explicit node. A short connector closes any gap.
  const joiner = createGenerationJoiner(doc);
  return p => {
    const road = roadsNear(p, endpointReach)
      .map(r => ({ ...r, near: nearestOnPolyline(p, r.points) }))
      .sort((a, b) => a.near.dist - b.near.dist)[0];
    if (
      !road ||
      road.near.dist >
        Math.max(road.path.width.leftMeters, road.path.width.rightMeters) + settings.laneWidthMeters / 2 + 0.7
    )
      return;
    const anchor = nearestRoadAnchor(road.path, p),
      target = evaluateAnchor(road.path, anchor);
    if (
      Object.values(doc.connections.gates).some(g => {
        const center = evaluateAnchor(doc.paths[g.wallPathId], g.anchor);
        return Math.hypot(target[0] - center[0], target[1] - center[1]) < g.widthMeters * 2;
      })
    )
      return;
    if (Math.hypot(target[0] - p[0], target[1] - p[1]) >= 1e-6) {
      const connector = {
        id: "connector",
        revision: 0,
        role: "road" as const,
        origin: "automatic" as const,
        editPolicy: "editable" as const,
        source: curveSource([p, target], "polyline", false),
        width: { leftMeters: settings.laneWidthMeters / 2, rightMeters: settings.laneWidthMeters / 2, stations: [] }
      };
      if (regionsOverlap([pathSurface(connector)], water, 1e-5)) return;
    }
    return { target, nodeId: joiner.ensure(anchor) };
  };
}

/** Joins district plans, in job order, to the road graph: street and lane ends on a main road get mouths. */
export function joinPerimeterPlan(
  doc: VectorCityDocument,
  districts: PerimeterDistrictResult[],
  settings: VectorUrbanSettings,
  /** Roads the user made of the plan's own lines (`plannedRoads`). */
  own: ReadonlySet<string> = new Set()
): VectorPerimeterPlan {
  const result: VectorPerimeterPlan = {
    districts: districts.map(d => d.district),
    houses: districts.flatMap(d => d.houses),
    blocks: districts.flatMap(d => d.blocks),
    laneWidthMeters: settings.laneWidthMeters,
    ...(isBurgageFabric(settings.plotFabric) ? { plotFabric: settings.plotFabric } : {}),
    ...(isJapaneseTown(settings.plotFabric) ? { oneHousehold: true as const } : {}),
    ...(settings.plotFabric === "compact-medium" ||
    isCompactV2Fabric(settings.plotFabric) ||
    isSubdividedFabric(settings.plotFabric)
      ? { compactFabric: settings.plotFabric }
      : {})
  };
  const mouth = roadMouths(doc, settings, own);
  const join = (lines: FabricLine[], origin: Point, add: (index: number, end: 0 | 1, nodeId: string) => void) => {
    const count = lines.length;
    for (let i = 0; i < count; i++)
      for (const end of [0, 1] as const) {
        const p = end === 0 ? lines[i].points[0] : lines[i].points.at(-1)!,
          joined = mouth(p);
        if (!joined) continue;
        // Skip a connector whose endpoints collapse to the same centimetre quantum when packed.
        if (
          Math.hypot(joined.target[0] - p[0], joined.target[1] - p[1]) < 1e-6 ||
          !recordableLinePoints([p, joined.target], origin)
        )
          add(i, end, joined.nodeId);
        else {
          lines.push({ points: [p, joined.target], widthMeters: settings.laneWidthMeters });
          add(lines.length - 1, 1, joined.nodeId);
        }
      }
  };
  for (const district of result.districts) {
    join(district.streets, roundedOrigin(district.outline), (street, end, nodeId) =>
      district.mouths.push({ street, end, nodeId })
    );
    for (const cell of district.cells)
      join(cell.lanes, roundedOrigin(cell.ring), (lane, end, nodeId) => cell.mouths.push({ lane, end, nodeId }));
  }
  return result;
}
