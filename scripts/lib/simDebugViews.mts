/**
 * Read-only debug views for the simulation channel server (docs/plan/simulation-channel-server.md §16):
 * what a human shares as "channel + burg id" and an AI needs to reproduce an FMG/CE defect without
 * opening a browser. Everything here derives from the loaded world; nothing is written back,
 * except `burgSite`, which runs the same road convergence City Editor runs when it opens.
 */
import type { WorldContext } from "../../src/context/worldContext";
import { getBurgSiteDescriptor } from "../../src/services/burgSiteDescriptor";
import {
  cellAtPoint,
  harbourDiagnostics,
  routeCrossingChecks,
  settlementDiagnostics as worldSettlementDiagnostics
} from "../../src/services/harbourDiagnostics";
import { burgHarbours, getHarbours } from "../../src/services/harbourModel";
import { burgCityRadiusMeters, drawnShoreNearBurg, waterfrontIssues } from "../../src/services/waterfrontSettlement";
import { optionsStore } from "../../src/state/optionsStore";
import type { Burg, Route } from "../../src/types/models";
import type { FractalizedShape } from "../../src/utils/coastlineFractal";
import { mapUnitMeters } from "../../src/utils/mapUnitMeters";

type Point = [number, number];
const status = (message: string, code: number) => Object.assign(new Error(message), { status: code });
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export function createDebugViews(getWorld: () => WorldContext) {
  const shapes = new Map<number, FractalizedShape | null>();
  const world = () => getWorld();
  const scale = () => mapUnitMeters(world().distanceScale, optionsStore.getState().distanceUnit);
  const polygon = (cellId: number): Point[] => {
    const { cells, vertices } = world().pack;
    return (cells.v[cellId] ?? []).map(v => vertices.p[v] as Point);
  };
  const liveBurgs = () => world().pack.burgs.filter((b): b is Burg => Boolean(b?.i) && !b.removed);

  const cellAt = (x: number, y: number, hint: number) => cellAtPoint(world(), x, y, hint);

  function cell(cellId: number) {
    const { pack } = world();
    const { cells } = pack;
    if (!Number.isSafeInteger(cellId) || cellId < 0 || cellId >= cells.i.length) throw status("Not found", 404);
    const at = <T,>(array: ArrayLike<T> | undefined) => (array ? array[cellId] : undefined);
    const feature = pack.features[cells.f[cellId]];
    return {
      i: cellId,
      p: cells.p[cellId],
      polygon: polygon(cellId),
      h: cells.h[cellId],
      land: cells.h[cellId] >= 20,
      t: at(cells.t),
      feature: feature ? { i: feature.i, type: feature.type, group: feature.group } : null,
      river: at(cells.r) || null,
      flux: at(cells.fl),
      haven: at(cells.haven) || null,
      harbor: at(cells.harbor),
      burg: at(cells.burg) || null,
      state: at(cells.state),
      province: at(cells.province),
      culture: at(cells.culture),
      biome: at(cells.biome),
      population: at(cells.pop),
      neighbors: Array.from(cells.c[cellId] ?? []).map(id => ({ i: id, h: cells.h[id], burg: cells.burg?.[id] || null })),
      routes: cells.routes?.[cellId] ?? {}
    };
  }

  function nearbyBurgs(burg: Burg, limit = 8) {
    const metres = scale();
    return liveBurgs()
      .filter(other => other.i !== burg.i)
      .map(other => ({ other, d: Math.hypot(other.x - burg.x, other.y - burg.y) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, limit)
      .map(({ other, d }) => ({
        i: other.i,
        name: other.name,
        cell: other.cell,
        distanceMapUnits: round(d, 3),
        distanceMeters: Math.round(d * metres),
        sharesHomeCellNeighborhood: Array.from(world().pack.cells.c[burg.cell] ?? []).includes(other.cell),
        port: { sea: !!other.waterAccess?.port.sea, river: !!other.waterAccess?.port.river }
      }));
  }

  const crossingReport = (route: Route) => routeCrossingChecks(world(), route, scale(), shapes);

  function burgContext(burgId: number) {
    const w = world();
    const { pack } = w;
    const burg = pack.burgs[burgId];
    if (!burg?.i || burg.removed) throw status("Not found", 404);
    const metres = scale();
    const home = pack.cells.p[burg.cell];
    const physical = cellAt(burg.x, burg.y, burg.cell);
    const radius = burgCityRadiusMeters(pack, burg, w.populationRate, w.urbanization);
    const shore = drawnShoreNearBurg(w, burg, metres, Math.max(radius * 6, 2000), shapes);
    const routes = pack.routes.filter(route =>
      route.points.some(p => p[2] === burg.cell || Math.hypot(p[0] - burg.x, p[1] - burg.y) < 1e-6)
    );
    return {
      burg: { ...burg, production: undefined, demographics: undefined, coa: undefined },
      metersPerMapUnit: metres,
      cityRadiusMeters: Math.round(radius),
      placement: {
        homeCell: burg.cell,
        homeCellCenter: home,
        displacementMapUnits: round(Math.hypot(burg.x - home[0], burg.y - home[1]), 3),
        displacementMeters: Math.round(Math.hypot(burg.x - home[0], burg.y - home[1]) * metres),
        cellUnderBurg: physical,
        outsideHomeCell: physical !== burg.cell,
        cellUnderBurgIsWater: physical !== null && pack.cells.h[physical] < 20,
        riverPhysicalCellId: burg.riverPlacement?.physicalCellId ?? null,
        riverSiteStatus: burg.riverSiteStatus ?? null,
        drawnShore: shore ? { distanceMeters: Math.round(shore.distanceMeters), point: shore.point, onLand: shore.onLand([burg.x, burg.y]) } : null,
        waterfrontIssues: waterfrontIssues(w, burg, radius, metres, shapes)
      },
      harbours: burgHarbours(w, optionsStore.getState().distanceUnit, burg.i!),
      homeCell: cell(burg.cell),
      underCell: physical !== null && physical !== burg.cell ? cell(physical) : null,
      nearbyBurgs: nearbyBurgs(burg),
      routes: routes.map(route => ({
        i: route.i,
        group: route.group,
        feature: route.feature,
        points: route.points,
        endpoints: [route.points[0], route.points.at(-1)].map(p => p && pack.cells.burg[p[2]]),
        crossings: crossingReport(route)
      }))
    };
  }

  /** World-wide settlement defects (docs/plan/estuary-port-pair-relocation.md §2). */
  const settlementDiagnostics = (minSeparationRadii = 2) =>
    worldSettlementDiagnostics(world(), optionsStore.getState().distanceUnit, minSeparationRadii, shapes);

  /** Harbour-model baseline (docs/plan/fmg-harbour-model.md §7). */
  const harbours = (detailLimit = 50, quayScope?: "cellAndAdjacentWater" | "homeCell") =>
    harbourDiagnostics(world(), optionsStore.getState().distanceUnit, { detailLimit, quayScope });

  function burgSite(burgId: number) {
    const descriptor = getBurgSiteDescriptor(burgId);
    if (!descriptor) throw status("Not found", 404);
    return descriptor;
  }

  /** Harbour read model (docs/plan/fmg-harbour-model.md §4, stage H1), optionally one town's. */
  const harbourList = (burgId?: number) => {
    const all = getHarbours(world(), optionsStore.getState().distanceUnit);
    return burgId === undefined ? all : all.filter(h => h.burg === burgId);
  };

  return { cell, burgContext, burgSite, settlementDiagnostics, harbours, harbourList };
}
