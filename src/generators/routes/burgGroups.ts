import type { WorldContext } from "@/context/worldContext";
import type { Burg } from "@/types/models";
import { distanceSquared } from "@/utils";

export type StateFeatureBurgGroup = { feature: number; stateId: number; burgs: Burg[] };

export type FeatureBurgGroup = { feature: number; burgs: Burg[] };

type AutonomousBurgGroup = { feature: number; burgs: Burg[]; allowedCells?: ReadonlySet<number> };

export function sortBurgsByStateAndFeature(burgs: Burg[]) {
  const burgsByStateFeature = new Map<string, StateFeatureBurgGroup>();
  const capitalsByStateFeature = new Map<string, StateFeatureBurgGroup>();
  const portsByStateFeature = new Map<string, StateFeatureBurgGroup>();

  const addBurg = (collection: Map<string, StateFeatureBurgGroup>, feature: number, stateId: number, burg: Burg) => {
    const key = `${stateId}:${feature}`;
    const group = collection.get(key);
    if (group) {
      group.burgs.push(burg);
      return;
    }
    collection.set(key, { feature, stateId, burgs: [burg] });
  };

  for (const burg of burgs) {
    if (!burg.i || burg.removed || !burg.state) continue;
    const { feature, capital, port, state } = burg;
    addBurg(burgsByStateFeature, feature as number, state, burg);
    if (capital) addBurg(capitalsByStateFeature, feature as number, state, burg);
    if (port) addBurg(portsByStateFeature, port as number, state, burg);
  }

  return {
    burgsByStateFeature: [...burgsByStateFeature.values()],
    capitalsByStateFeature: [...capitalsByStateFeature.values()],
    portsByStateFeature: [...portsByStateFeature.values()]
  };
}

/** Groups burgs by land / water feature without imposing a State boundary. */
export function sortBurgsByFeature(burgs: Burg[]) {
  const burgsByFeature = new Map<number, FeatureBurgGroup>();
  const capitalsByFeature = new Map<number, FeatureBurgGroup>();
  const portsByFeature = new Map<number, FeatureBurgGroup>();

  const addBurg = (collection: Map<number, FeatureBurgGroup>, feature: number, burg: Burg) => {
    const group = collection.get(feature);
    if (group) {
      group.burgs.push(burg);
      return;
    }
    collection.set(feature, { feature, burgs: [burg] });
  };

  for (const burg of burgs) {
    if (!burg.i || burg.removed || !burg.state) continue;
    addBurg(burgsByFeature, burg.feature as number, burg);
    if (burg.capital) addBurg(capitalsByFeature, burg.feature as number, burg);
    if (burg.port) addBurg(portsByFeature, burg.port as number, burg);
  }

  return {
    burgsByFeature: [...burgsByFeature.values()],
    capitalsByFeature: [...capitalsByFeature.values()],
    portsByFeature: [...portsByFeature.values()]
  };
}

export function getSortedBurgPairs(
  first: Burg[],
  second: Burg[],
  sharesFeature: (firstBurg: Burg, secondBurg: Burg) => boolean
): Array<[Burg, Burg]> {
  const pairs: Array<[Burg, Burg]> = [];
  for (const firstBurg of first) {
    for (const secondBurg of second) {
      if (sharesFeature(firstBurg, secondBurg)) pairs.push([firstBurg, secondBurg]);
    }
  }
  return pairs.toSorted(([firstA, secondA], [firstB, secondB]) => {
    const distanceDelta =
      distanceSquared([firstA.x, firstA.y], [secondA.x, secondA.y]) -
      distanceSquared([firstB.x, firstB.y], [secondB.x, secondB.y]);
    if (distanceDelta !== 0) return distanceDelta;
    return (firstA.i ?? 0) - (firstB.i ?? 0) || (secondA.i ?? 0) - (secondB.i ?? 0);
  });
}

/**
 * Groups independent burgs into local settlement networks. A state id of 0 normally means wilderness,
 * but a burg at that id is an inhabited autonomous settlement and must not be treated as roadless terrain.
 */
export function getAutonomousBurgGroups(world: WorldContext): AutonomousBurgGroup[] {
  const { pack } = world;
  const autonomousBurgs = pack.burgs.filter(burg => Boolean(burg?.i && !burg.removed && !burg.state));
  if (!autonomousBurgs.length) return [];

  const regionsByCell = new Map<number, { id: number; cells: ReadonlySet<number> }>();
  for (const region of pack.settlementFoundation?.regions ?? []) {
    const cells = new Set(region.cells);
    for (const cellId of region.cells) regionsByCell.set(cellId, { id: region.id, cells });
  }

  const groups = new Map<string, AutonomousBurgGroup>();
  for (const burg of autonomousBurgs) {
    const region = regionsByCell.get(burg.cell);
    const feature = burg.feature as number;
    // Older saves have no settlement plan. Keep their free burgs connected by land feature,
    // while the unclaimed-state filter below still prevents routes from crossing a State.
    const key = region ? `region:${region.id}:feature:${feature}` : `feature:${feature}`;
    const group = groups.get(key);
    if (group) {
      group.burgs.push(burg);
      continue;
    }
    groups.set(key, { feature, burgs: [burg], allowedCells: region?.cells });
  }

  return [...groups.values()];
}
