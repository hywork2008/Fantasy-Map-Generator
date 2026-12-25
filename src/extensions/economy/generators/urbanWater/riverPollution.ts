import { getWorldContext } from "@/extensions/economy/economyContext";
import { propagateRiverPollution } from "../urbanWaterInstitutions";
import type { UrbanWaterSystem } from "../urbanWaterTypes";
import { geographyOfBurg } from "./geography";
import { recomputeSystemPreservingState } from "./recomputeSystem";
import { actualUrbanPeople } from "./waterMath";

export function collectBurgRiverMeta(systems: readonly UrbanWaterSystem[]): {
  pollution: Map<number, { upstreamPollutionImport: number; downstreamPollutionExport: number }>;
  burgRiver: Map<number, number>;
  burgUpstreamRank: Map<number, number>;
} {
  const world = getWorldContext();
  const cells = world.pack.cells;
  const burgs = world.pack.burgs;
  const nodes: Array<{ burgId: number; riverId: number; upstreamRank: number; exportLoad: number }> = [];
  const burgRiver = new Map<number, number>();
  const burgUpstreamRank = new Map<number, number>();

  for (const system of systems) {
    const burg = burgs[system.burgId];
    if (!burg?.i || !system.hasDownstreamOutfall) continue;
    const riverId = cells.r?.[burg.cell] ?? 0;
    if (!riverId) continue;
    const height = cells.h?.[burg.cell] ?? 50;
    const river = world.pack.rivers?.find(r => r.i === riverId);
    let upstreamRank = height;
    if (river?.cells?.length) {
      const idx = river.cells.indexOf(burg.cell);
      if (idx >= 0) upstreamRank = river.cells.length - idx;
    }
    burgRiver.set(system.burgId, riverId);
    burgUpstreamRank.set(system.burgId, upstreamRank);
    nodes.push({
      burgId: system.burgId,
      riverId,
      upstreamRank,
      exportLoad: system.downstreamPollutionExport
    });
  }

  return {
    pollution: propagateRiverPollution(nodes),
    burgRiver,
    burgUpstreamRank
  };
}

/** Apply upstream river pollution imports and recompute contamination-sensitive fields. */
export function applyRiverPollutionExternalities(systems: UrbanWaterSystem[]): UrbanWaterSystem[] {
  const world = getWorldContext();
  const burgs = world.pack.burgs;
  const { pollution } = collectBurgRiverMeta(systems);
  if (!pollution.size) return systems;

  return systems.map(system => {
    const transfer = pollution.get(system.burgId);
    if (!transfer) return system;
    const burg = burgs[system.burgId];
    if (!burg?.i) return { ...system, ...transfer };

    const geography = geographyOfBurg(burg);
    const people = actualUrbanPeople(burg, world.populationRate, world.urbanization);
    return recomputeSystemPreservingState(burg, geography, people, system, {
      upstreamPollutionImport: transfer.upstreamPollutionImport
    });
  });
}
