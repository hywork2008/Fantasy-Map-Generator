import type { WorldContext } from "@/context/worldContext";
import { dualPortShore } from "@/services/dualPortShore";
import { harbourModelEnabled, reservationRadiusMeters } from "@/services/harbourSiting";
import { RegionalRiverGeometry } from "@/services/regionalRiverGeometry";
import type { RiverPoint } from "@/services/riverGeometry";
import { type PhysicalWaterPolygon, pointInWater } from "@/services/riverPhysicalGeometry";
import { SettlementGeometrySession } from "@/services/settlementGeometrySession";
import { findRiverSettlementSiteSteps, type RiverSettlementSite } from "@/services/settlementRiverSite";
import type { RiverGeometryBounds } from "@/services/worldRiverGeometry";
import { mapSetting } from "@/simulation/mapOptions";
import { generationRequestStore } from "@/state/generationRequestStore";
import type { Burg } from "@/types/models";
import { burgLotOccupancy, occupancyRadiusMeters } from "@/utils/cultureLotOccupancy";
import { mapUnitMeters } from "@/utils/mapUnitMeters";
import { populationWindowMeters } from "@/utils/requiredSiteBounds";
import type { Point } from "../voronoi";
import { findInlandSite } from "./inlandTownSite";
import type { PlacementWork } from "./placementWork";
import { supportsRoadLink, supportsTown } from "./riverBankGround";
import type { RiverBankSurvey } from "./riverBankSurvey";
import { getSettlementScore, provisionalPopulation } from "./settlementScore";
import { sitedHarbourTown } from "./shorePosition";

/** Bank sampling step for a river-mouth (sea and river) port site. */
const DUAL_PORT_ALONG_STEP_METERS = 20;

export function* shiftTowardsRiverBankSteps(
  work: PlacementWork,
  cellId: number,
  riversById: Map<number, { i: number; cells: number[] }>,
  origin?: Point
): Generator<void, Point> {
  // Also reached from port promotion; timed as bank positioning either way.
  const previous = work.shiftPhase;
  work.shiftPhase = "river-bank";
  try {
    return yield* riverBankSteps(work, cellId, riversById, origin);
  } finally {
    work.shiftPhase = previous;
  }
}

/** Searches the banks of the town's river for dry ground; gives the point to place it on (map units). */
export function* riverBankSteps(
  work: PlacementWork,
  cellId: number,
  _riversById: Map<number, { i: number; cells: number[] }>,
  origin?: Point,
  burgOverride?: Burg,
  sessionOverride?: SettlementGeometrySession,
  /** Roads are relinked to the new site with dry-checked links afterwards (relocatedBurgRoutes). */
  relinkRoutes = false
): Generator<void, Point> {
  const world = work.worldContext;
  const { pack } = world;
  const { cells } = pack;
  const source = origin ?? cells.p[cellId];
  const burg = burgOverride ?? pack.burgs.find(b => b?.i && b.cell === cellId);
  const river = pack.rivers.find(r => r.i === cells.r[cellId]);
  if (!river) return source;
  const unit = mapSetting("distanceUnit", world);
  const session = sessionOverride ?? work.geometrySession ?? new SettlementGeometrySession();
  if (!sessionOverride && !work.geometrySession) session.prepare(world, unit);
  const prepared = session.source(river.i);
  const unresolved = (reason: string): Point => {
    if (burg) {
      delete burg.riverPlacement;
      burg.riverSiteStatus = {
        riverId: river.i,
        status: "unresolved",
        reason
      };
    }
    return source;
  };
  if (!prepared) return unresolved("invalid-source");
  if (!(prepared instanceof RegionalRiverGeometry)) return unresolved(prepared.reason);
  const scale = mapUnitMeters(world.distanceScale, unit);
  // Population is still finalized once, after roads. Reserve a deterministic local core now.
  const base = cells.capacity ? getSettlementScore(work.worldContext, cellId, cells.s?.[cellId] ?? 0) / 5 : 0;
  const population = (burg?.population ?? base * (burg?.capital ? 1.5 : 1)) * world.populationRate * world.urbanization;
  // Reserve the town City Editor will draw (Lot occupancy guide), so the bank
  // gap is not the difference between two radius models.
  // Harbour model (H3): reserve Rres, the provisional population × HARBOUR_RESERVATION_FACTOR,
  // and keep the town's centre inside its own cell (H1).
  const harbourModel = harbourModelEnabled(world);
  const radius = harbourModel
    ? reservationRadiusMeters(
        pack,
        burg ?? ({ cell: cellId, culture: cells.culture?.[cellId] } as Burg),
        Number.isFinite(population) ? population : 50,
        generationRequestStore.getState().initialPopulationSaturation
      )
    : occupancyRadiusMeters(
        Number.isFinite(population) ? population : 50,
        burgLotOccupancy(pack, burg ?? ({ cell: cellId, culture: cells.culture?.[cellId] } as Burg)),
        burg ?? {}
      );
  const polygon = (cells.v?.[cellId] ?? []).map(v => pack.vertices.p[v]);
  if (polygon.length < 3) return unresolved("missing-terrain");
  let maxMove = Math.max(radius * 3, ...polygon.map(p => Math.hypot(p[0] - source[0], p[1] - source[1]) * scale * 2));
  if (work.shoreShapesFeatures !== pack.features) {
    work.shoreShapes.clear();
    work.shoreShapesFeatures = pack.features;
  }
  const shore = burg ? dualPortShore(world, burg, scale, radius, maxMove, work.shoreShapes) : null;
  // Search river banks near the coast, rather than overwriting coast placement
  // with the bank nearest an unrelated cell centre. Terrain checks still apply.
  let originMeters: Point = shore ? [shore.origin[0], shore.origin[1]] : [source[0] * scale, source[1] * scale];
  const otherWater: PhysicalWaterPolygon[] = [];
  const unresolvedBounds: RiverGeometryBounds[] = [];
  let reach = maxMove + radius * 2 + 22;
  let bounds = {
    minX: originMeters[0] - reach,
    maxX: originMeters[0] + reach,
    minY: originMeters[1] - reach,
    maxY: originMeters[1] + reach
  };
  let target = yield* session.resolveSteps(world, river, unit, bounds);
  let narrowed = false;
  // A distant folded bend must not veto a usable local bank. Re-query a
  // smaller, complete domain rather than omitting invalid water from it.
  const minimumReach = populationWindowMeters(radius) / 2 + radius * 2 + 22;
  while ("reason" in target && target.reason === "folded-banks" && reach > minimumReach) {
    reach = Math.max(minimumReach, reach / 2);
    maxMove = Math.min(maxMove, reach - radius * 2 - 22);
    bounds = {
      minX: originMeters[0] - reach,
      maxX: originMeters[0] + reach,
      minY: originMeters[1] - reach,
      maxY: originMeters[1] + reach
    };
    narrowed = true;
    target = yield* session.resolveSteps(world, river, unit, bounds);
  }
  if (!("geometry" in target)) return unresolved(target.reason);
  const mouth = shore?.mouth(target.geometry.water.rings);
  if (mouth) originMeters = [mouth[0], mouth[1]];
  const nearby = session.rivers(bounds);
  for (const otherId of nearby) {
    if (otherId === river.i) continue;
    const other = pack.rivers.find(r => r.i === otherId)!;
    const resolved = yield* session.resolveSteps(world, other, unit, bounds);
    if ("reason" in resolved && resolved.reason === "no-local-water") continue;
    if (!("geometry" in resolved)) {
      if (!resolved.bounds) return unresolved("unresolved-other-river");
      unresolvedBounds.push(resolved.bounds);
    } else otherWater.push(resolved.geometry.water);
  }
  const terrain = session.terrain(world, bounds);
  const survey: RiverBankSurvey = {
    world,
    cellId,
    burg,
    river,
    source,
    scale,
    radius,
    harbourModel,
    polygon,
    shore,
    session,
    bounds,
    narrowed,
    water: target.geometry.water,
    otherWater,
    unresolvedBounds,
    nearby,
    terrain
  };
  const search = {
    geometry: target.geometry,
    origin: originMeters,
    radiusMeters: radius,
    bankGapMeters: 20,
    accessWidthMeters: 2,
    maxMoveMeters: maxMove,
    maxCandidates: 128,
    otherWater,
    supports: (footprint: readonly RiverPoint[], access: readonly RiverPoint[], point: RiverPoint) =>
      supportsTown(survey, footprint, access, point)
  };
  const result = yield* findRiverSettlementSiteSteps({
    ...search,
    ...(shore
      ? {
          admits: (point: RiverPoint) => shore.accepts(point),
          alongStepMeters: DUAL_PORT_ALONG_STEP_METERS
        }
      : {}),
    supports: (footprint, access, point) =>
      (!shore ||
        (shore.accepts(point) &&
          shore.supports(footprint) &&
          (cells.c?.[terrain.find(t => pointInWater(point, { id: t.id, rings: [t.ring] }))?.id ?? -1] ?? []).some(
            id => cells.h[id] < 20 && pack.features[cells.f[id]]?.type === "ocean"
          ))) &&
      (!burgOverride || relinkRoutes || supportsRoadLink(survey, point)) &&
      search.supports(footprint, access, point)
  });
  // No jointly supported site: preserve a valid existing reservation. For a
  // new town, retain ordinary river placement rather than inventing a coast.
  if (!("site" in result)) {
    // Harbour model: an estuary town that cannot reach both waters from its own cell keeps the sea
    // when it is large (a capital or an upper-third town), else the river (§16.4). A river site
    // that still reaches the coast keeps both; only a large town away from the coast gives up the
    // river.
    const large = Boolean(shore && harbourModel && burg && !burgOverride && prefersSeaPort(work, burg));
    const reachesCoast = (point: RiverPoint) => Boolean(shore?.accepts(point));
    const seaInstead = (): Point | null => {
      const haven = cells.haven[cellId];
      const sea = burg && haven ? sitedHarbourTown(work, burg, haven) : null;
      if (!sea || !burg) return null;
      burg.riverPort = false;
      delete burg.riverPlacement;
      delete burg.riverSiteStatus;
      return sea;
    };
    // Port promotion may already have moved `source` to the coast; the town stays on its reservation.
    if (shore && burg?.riverPlacement && burg.riverSiteStatus?.status === "placed") {
      const reserved = (burg.i && !burgOverride && work.reservedRiverSites.get(burg.i)) || source;
      if (!large || burg.riverPlacement.coastConstrained || reachesCoast([reserved[0] * scale, reserved[1] * scale]))
        return reserved;
    }
    let fallback: { site: RiverSettlementSite } | { reason: string } | null = null;
    if (shore) {
      // Nearest supported bank to the coast, not to the old town position.
      fallback = yield* findRiverSettlementSiteSteps({
        ...search,
        origin: originMeters
      });
      if ("site" in fallback && (!large || reachesCoast(fallback.site.point)))
        return (
          adoptRiverSite(work.worldContext, fallback.site, terrain, burg, river.i, scale, false) ??
          unresolved("missing-terrain")
        );
    }
    if (large) {
      const sea = seaInstead();
      if (sea) return sea;
    }
    if (fallback && "site" in fallback)
      return (
        adoptRiverSite(work.worldContext, fallback.site, terrain, burg, river.i, scale, false) ??
        unresolved("missing-terrain")
      );
    return (burgOverride ? null : findInlandSite(survey, result.reason)) ?? unresolved(result.reason);
  }
  return (
    adoptRiverSite(work.worldContext, result.site, terrain, burg, river.i, scale, !!shore) ??
    unresolved("missing-terrain")
  );
}

/** Harbour model: a capital or an upper-third town keeps its sea port when it cannot have both. */
function prefersSeaPort(work: PlacementWork, burg: Burg): boolean {
  return Boolean(burg.capital) || provisionalPopulation(work.worldContext, burg) >= work.largePortPopulation;
}

function adoptRiverSite(
  world: WorldContext,
  site: RiverSettlementSite,
  terrain: { id: number; ring: RiverPoint[] }[],
  burg: Burg | undefined,
  riverId: number,
  scale: number,
  coastConstrained: boolean
): Point | null {
  const point: Point = [site.point[0] / scale, site.point[1] / scale];
  const physicalCellId = terrain.find(t => pointInWater(site.point, { id: t.id, rings: [t.ring] }))?.id;
  if (physicalCellId === undefined) return null;
  if (burg) {
    burg.riverPlacement = {
      riverId,
      bank: site.bank,
      ...(coastConstrained ? { coastConstrained: true } : {}),
      widthMeters: site.widthMeters,
      physicalCellId,
      bankDistanceMeters: site.bankDistanceMeters,
      geometryVersion: site.geometryVersion,
      sourceSegmentId: site.sourceSegmentId,
      sourceParameter: site.sourceParameter,
      footprintMeters: site.footprint.map(p => [p[0], p[1]]),
      accessMeters: site.access.map(p => [p[0], p[1]]),
      accessWidthMeters: 2,
      accessFootprintMeters: site.accessFootprint.map(p => [p[0], p[1]])
    };
    burg.riverSiteStatus = { riverId, status: "placed" };
    // Harbour model (H3): the reserved radius the site was searched for (half the footprint side).
    if (harbourModelEnabled(world)) {
      const [a, b] = site.footprint;
      burg.siteRadiusMeters = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
      burg.sitePopulation = provisionalPopulation(world, burg);
    }
  }
  // Keep full precision: rounding a tested footprint would invalidate its dry reservation.
  return point;
}
