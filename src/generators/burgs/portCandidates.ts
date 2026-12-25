import type { WorldContext } from "@/context/worldContext";
import { mapSetting } from "@/simulation/mapOptions";
import type { Burg } from "@/types/models";
import { normalizeHeightExponent } from "@/utils/height";
import { NON_NAVIGABLE_LAKE_GROUPS } from "../features";
import { evaluateHarborElevation } from "../harborSiteConditions";
import { Rivers } from "../river-generator";
import { getLakePortCapacity, isRiverPortBesideSmallLake, resolveLakePortFeature } from "./lakePortRules";

export type PortCandidate = {
  burg: Burg;
  haven: number | null; // adjacent water cell for coastal ports; null for river ports
  portFeatureId: number; // the water/drain feature the port trades on
  landFeature: number; // the landmass the burg sits on
  waterKind: "sea" | "lake" | "river";
  preferred: boolean; // safe harbour, capital harbour, or river port — promoted unconditionally
};

/**
 * Elevation Unsuitable gate (docs/plan/harbor-siting.md §3.1/§5.2): a burg cell whose land-side
 * elevation exceeds HARBOR_ELEVATION_UNSUITABLE_MIN_M (>100m) has no feasible footing for a
 * formal harbor/shipyard, regardless of coastalHabitat. Below that, elevation only degrades
 * capacity (`elevationFactor`, applied in portCapacity.ts) — it never excludes the candidate.
 */
export function elevationAllowsFormalHarbor(world: WorldContext, cellId: number): boolean {
  const heightExponent = normalizeHeightExponent(mapSetting("heightExponent", world));
  const { tier } = evaluateHarborElevation(world.pack.cells.h[cellId], heightExponent);
  return tier !== "unsuitable";
}

export function collectPortCandidates(world: WorldContext, burgs: Burg[]): Map<number, PortCandidate[]> {
  const { cells, features } = world.pack;
  const temp = world.grid.cells.temp;

  const byWater = new Map<number, PortCandidate[]>();
  const addCandidate = (selectionFeatureId: number, candidate: PortCandidate) => {
    if (!byWater.has(selectionFeatureId)) byWater.set(selectionFeatureId, []);
    byWater.get(selectionFeatureId)!.push(candidate);
  };

  for (const burg of burgs) {
    if (!burg.i || burg.lock) continue;
    const haven = cells.haven[burg.cell];
    const landFeature = cells.f[burg.cell];

    if (haven && !isRiverPortBesideSmallLake(world, burg.cell)) {
      const harbor = cells.harbor[burg.cell];
      if (!harbor) continue;
      const featureId = cells.f[haven];
      const feature = features[featureId];
      if (!feature || feature.cells <= 1) continue;
      if (NON_NAVIGABLE_LAKE_GROUPS.has(feature.group)) continue;
      if (temp[cells.g[burg.cell]] <= 0) continue; // frozen
      if (!elevationAllowsFormalHarbor(world, burg.cell)) continue;

      const isLake = feature.type === "lake";
      if (isLake && getLakePortCapacity(world, feature) === 0) continue;

      const portFeatureId = isLake ? resolveLakePortFeature(world, featureId) : featureId;
      // River-Port Lab burgs exist to be ports, so they skip the per-landmass representative pick.
      const preferred = (harbor && Boolean(burg.capital)) || harbor === 1 || Boolean(burg.labSiteKind);
      // A lake must compete only with settlements on that lake. Grouping an
      // outlet lake under the ocean feature used to make every lake shore a
      // preferred ocean port.
      const selectionFeatureId = isLake ? -featureId : featureId;
      addCandidate(selectionFeatureId, {
        burg,
        haven,
        portFeatureId,
        landFeature,
        waterKind: isLake ? "lake" : "sea",
        preferred
      });
    } else {
      if (!Rivers.isNavigable(burg.cell)) continue;
      const portFeatureId = Rivers.resolveDrainFeature(burg.cell);
      if (!portFeatureId) continue;
      addCandidate(portFeatureId, {
        burg,
        haven: null,
        portFeatureId,
        landFeature,
        waterKind: "river",
        preferred: true
      });
    }
  }

  return byWater;
}

export function getLockedLakePorts(world: WorldContext, haven: number | null): Burg[] {
  if (haven === null) return [];
  const { burgs, cells } = world.pack;
  const lakeFeatureId = cells.f[haven];
  return burgs.filter(
    burg =>
      burg.i && burg.lock && burg.port && cells.haven[burg.cell] && cells.f[cells.haven[burg.cell]] === lakeFeatureId
  );
}
