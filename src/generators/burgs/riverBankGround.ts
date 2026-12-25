import { cellAtPoint } from "@/services/harbourModel";
import type { RiverPoint } from "@/services/riverGeometry";
import { footprintTouchesWater, pointInWater } from "@/services/riverPhysicalGeometry";
import { coveredByTerrainCells } from "@/services/settlementRiverSite";
import { mapSetting } from "@/simulation/mapOptions";
import { heightToMeters, normalizeHeightExponent } from "@/utils/height";
import { populationWindowMeters } from "@/utils/requiredSiteBounds";
import type { Point } from "../voronoi";
import { insideSurvey, onMap, type RiverBankSurvey } from "./riverBankSurvey";

/** Whether the town's footprint and its access stand on dry, even land of its own landmass and state. */
export function supportsTown(
  survey: RiverBankSurvey,
  footprint: readonly RiverPoint[],
  access: readonly RiverPoint[],
  point: RiverPoint
): boolean {
  const { world, cellId, scale, radius, harbourModel, narrowed, unresolvedBounds, session, shore } = survey;
  const { pack } = world;
  const { cells } = pack;
  if (harbourModel && cellAtPoint(world, point[0] / scale, point[1] / scale, cellId) !== cellId) return false;
  // Cells along the border reach past it; the town and its reservation stay on the map.
  if (harbourModel && ![...footprint, point].every(p => onMap(survey, p))) return false;
  if (
    narrowed &&
    (!insideSurvey(survey, point, populationWindowMeters(radius) / 2) ||
      ![...footprint, ...access].every(p => insideSurvey(survey, p, 2)))
  )
    return false;
  const b = {
    minX: Math.min(...footprint.map(p => p[0])),
    minY: Math.min(...footprint.map(p => p[1])),
    maxX: Math.max(...footprint.map(p => p[0])),
    maxY: Math.max(...footprint.map(p => p[1]))
  };
  if (unresolvedBounds.some(w => w.minX <= b.maxX && w.maxX >= b.minX && w.minY <= b.maxY && w.maxY >= b.minY))
    return false;
  // City Editor exports every river in the town window as canonical water;
  // an unresolved one there would leave the town unopenable.
  const window = populationWindowMeters(radius) / 2;
  if (
    unresolvedBounds.some(
      w =>
        w.minX <= point[0] + window &&
        w.maxX >= point[0] - window &&
        w.minY <= point[1] + window &&
        w.maxY >= point[1] - window
    )
  )
    return false;
  const covering = session
    .terrain(world, b)
    .filter(t => footprintTouchesWater(footprint, { id: t.id, rings: [t.ring] }));
  // A river-mouth site is held to the drawn coast CE imports (shore.supports);
  // a coarse ocean cell under that drawn land is not water there.
  const drawnLand = shore
    ? covering.filter(t => !(cells.h[t.id] < 20 && pack.features[cells.f[t.id]]?.type === "ocean"))
    : covering;
  // Wholly on drawn land beyond the cell coast: the town's own cell stands for its terrain.
  const touched = shore && !drawnLand.length ? [{ id: cellId, ring: [] as RiverPoint[] }] : drawnLand;
  if (
    !touched.length ||
    touched.some(
      t =>
        !Number.isFinite(cells.h[t.id]) ||
        cells.h[t.id] < 20 ||
        (cells.s && cells.s[t.id] <= 0) ||
        cells.f[t.id] !== cells.f[cellId] ||
        (cells.state && cells.state[t.id] !== cells.state[cellId])
    )
  )
    return false;
  if (![...footprint, point].every(p => covering.some(t => pointInWater(p, { id: t.id, rings: [t.ring] }))))
    return false;
  if (
    !coveredByTerrainCells(
      footprint,
      covering.map(t => t.ring),
      { nonConvex: harbourModel }
    )
  )
    return false;
  const elevations = touched.map(t =>
    heightToMeters(cells.h[t.id], normalizeHeightExponent(mapSetting("heightExponent")))
  );
  // Bounded terrain proxy: relief over the core and slopes to adjacent land centres.
  if ((Math.max(...elevations) - Math.min(...elevations)) / (2 * radius) > 0.15) return false;
  const exponent = normalizeHeightExponent(mapSetting("heightExponent"));
  return touched.every(t =>
    (cells.c?.[t.id] ?? []).every(next => {
      if (cells.h[next] < 20) return true;
      const distance = Math.hypot(cells.p[next][0] - cells.p[t.id][0], cells.p[next][1] - cells.p[t.id][1]) * scale;
      if (!distance) return true;
      return (
        Math.abs(heightToMeters(cells.h[next], exponent) - heightToMeters(cells.h[t.id], exponent)) / distance <= 0.15
      );
    })
  );
}

/** Whether the town's present land routes can be linked straight to the new site over dry, surveyed land. */
export function supportsRoadLink(survey: RiverBankSurvey, point: RiverPoint): boolean {
  const { world, cellId, source, scale, harbourModel, narrowed, water, otherWater, unresolvedBounds, shore, terrain } =
    survey;
  const { pack } = world;
  const { cells } = pack;
  const existingOrigin: Point = [source[0] * scale, source[1] * scale];
  if (
    // Only land routes that reconnectRelocatedBurgLandRoutes links straight to
    // the new site; sea lanes and registered connections are re-engineered.
    !pack.routes.some(
      route =>
        route.group !== "searoutes" &&
        route.registeredConnectionId === undefined &&
        route.points.some(p => p[2] === cellId && Math.hypot(p[0] - source[0], p[1] - source[1]) < 1e-7)
    )
  )
    return true;
  const dx = existingOrigin[0] - point[0],
    dy = existingOrigin[1] - point[1];
  const length = Math.hypot(dx, dy);
  if (length < 1e-7) return true;
  const nx = -dy / length,
    ny = dx / length;
  const corridor: Point[] = [
    [point[0] + nx, point[1] + ny],
    [existingOrigin[0] + nx, existingOrigin[1] + ny],
    [existingOrigin[0] - nx, existingOrigin[1] - ny],
    [point[0] - nx, point[1] - ny]
  ];
  const corridorBounds = {
    minX: Math.min(...corridor.map(p => p[0])),
    maxX: Math.max(...corridor.map(p => p[0])),
    minY: Math.min(...corridor.map(p => p[1])),
    maxY: Math.max(...corridor.map(p => p[1]))
  };
  if (narrowed && !corridor.every(p => insideSurvey(survey, p))) return false;
  return (
    !unresolvedBounds.some(
      w =>
        w.minX <= corridorBounds.maxX &&
        w.maxX >= corridorBounds.minX &&
        w.minY <= corridorBounds.maxY &&
        w.maxY >= corridorBounds.minY
    ) &&
    ![water, ...otherWater].some(w => footprintTouchesWater(corridor, w)) &&
    (!shore || shore.supports(corridor)) &&
    coveredByTerrainCells(
      corridor,
      terrain
        .filter(
          t =>
            cells.h[t.id] >= 20 &&
            cells.f[t.id] === cells.f[cellId] &&
            (!cells.state || cells.state[t.id] === cells.state[cellId])
        )
        .map(t => t.ring),
      { nonConvex: harbourModel }
    )
  );
}
