import type { WorldContext } from "@/context/worldContext";
import { MIN_LAKE_PORTS } from "@/services/lakePorts";
import { pow } from "@/simulation/deterministicMath";
import type { Burg } from "@/types/models";
import { getLakePortCapacity } from "./lakePortRules";
import type { PortCandidate } from "./portCandidates";

export function selectPorts(
  world: WorldContext,
  candidates: PortCandidate[],
  lockedLakePorts: Burg[] = [],
  options: { byState?: boolean } = {}
): PortCandidate[] {
  const { cells } = world.pack;
  const rank = (candidate: PortCandidate) =>
    (candidate.burg.capital ? -1000 : 0) + (candidate.haven !== null ? cells.harbor[candidate.burg.cell] : 0);

  if (candidates[0]?.waterKind === "lake") {
    return selectLakePorts(world, candidates, lockedLakePorts, rank);
  }

  const promoted = new Set<PortCandidate>();
  for (const c of candidates) if (c.preferred) promoted.add(c);

  const groups = new Map<string, PortCandidate[]>();
  for (const c of candidates) {
    const key = options.byState ? `${c.landFeature}:${getPortState(world, c.burg)}` : String(c.landFeature);
    const group = groups.get(key);
    if (group) group.push(c);
    else groups.set(key, [c]);
  }
  for (const group of groups.values()) {
    if (group.some(c => promoted.has(c))) continue; // landmass (or state+landmass) already has a port here
    promoted.add(group.reduce((best, c) => (rank(c) < rank(best) ? c : best)));
  }

  if (promoted.size < 2) {
    const rest = candidates.filter(c => !promoted.has(c)).sort((a, b) => rank(a) - rank(b));
    for (const c of rest) {
      promoted.add(c);
      if (promoted.size >= 2) break;
    }
  }

  if (promoted.size < 2) return []; // a sea route needs two endpoints; a lone port is useless

  return [...promoted];
}

/**
 * Lakes get a small, distributed set of representative ports. The capacity
 * scales with the lake's share of the map (2–6), then large multi-State
 * lakes reserve one suitable port for each unrepresented shore State.
 */
function selectLakePorts(
  world: WorldContext,
  candidates: PortCandidate[],
  lockedPorts: Burg[],
  rank: (candidate: PortCandidate) => number
): PortCandidate[] {
  const { cells, features } = world.pack;
  const haven = candidates[0]?.haven;
  if (haven === null || haven === undefined) return [];
  const lake = features[cells.f[haven]];
  if (!lake) return [];

  const capacity = getLakePortCapacity(world, lake);
  if (capacity === 0 || candidates.length + lockedPorts.length < MIN_LAKE_PORTS) return [];
  const slots = Math.max(0, capacity - lockedPorts.length);
  if (slots === 0) return [];

  const selected: PortCandidate[] = [];
  const occupiedStates = new Set(lockedPorts.map(port => getPortState(world, port)).filter(stateId => stateId !== 0));
  const candidatesByState = new Map<number, PortCandidate[]>();
  for (const candidate of candidates) {
    const stateId = getPortState(world, candidate.burg);
    if (!stateId || occupiedStates.has(stateId)) continue;
    if (!candidatesByState.has(stateId)) candidatesByState.set(stateId, []);
    candidatesByState.get(stateId)!.push(candidate);
  }

  const stateRepresentatives = [...candidatesByState.values()]
    .map(group => group.sort((a, b) => rank(a) - rank(b))[0])
    .sort((a, b) => rank(a) - rank(b));
  for (const representative of stateRepresentatives) {
    if (selected.length >= slots) break;
    const next = selectSpacedLakeCandidate([representative], selected, lockedPorts, lake.area, capacity, rank);
    if (next) selected.push(next);
  }

  while (selected.length < slots) {
    const remaining = candidates.filter(candidate => !selected.includes(candidate));
    const next = selectSpacedLakeCandidate(remaining, selected, lockedPorts, lake.area, capacity, rank);
    if (!next) break;
    selected.push(next);
  }

  return selected;
}

function selectSpacedLakeCandidate(
  candidates: PortCandidate[],
  selected: PortCandidate[],
  lockedPorts: Burg[],
  lakeArea: number,
  capacity: number,
  rank: (candidate: PortCandidate) => number
): PortCandidate | undefined {
  if (!candidates.length) return;
  const existingPorts = [...lockedPorts, ...selected.map(candidate => candidate.burg)];
  if (!existingPorts.length) return [...candidates].sort((a, b) => rank(a) - rank(b))[0];

  const minDistanceSquared = lakeArea > 0 ? lakeArea / pow(capacity, 2) : 0;
  const distanceToNearestPort = (candidate: PortCandidate) =>
    Math.min(...existingPorts.map(port => pow(candidate.burg.x - port.x, 2) + pow(candidate.burg.y - port.y, 2)));
  const spaced = candidates.filter(candidate => distanceToNearestPort(candidate) >= minDistanceSquared);
  if (spaced.length) return [...spaced].sort((a, b) => rank(a) - rank(b))[0];

  return [...candidates].sort((a, b) => {
    const distanceDifference = distanceToNearestPort(b) - distanceToNearestPort(a);
    return distanceDifference || rank(a) - rank(b);
  })[0];
}

export function getPortState(world: WorldContext, burg: Burg): number {
  return burg.state || world.pack.cells.state?.[burg.cell] || 0;
}
