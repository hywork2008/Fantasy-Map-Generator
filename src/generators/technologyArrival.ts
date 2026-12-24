/**
 * Knowledge from abroad while the simulation runs (docs/plan/technology-path-japan.md §4.4): what a region's course of
 * technology marks `fromAbroad` reaches the States with a port in the year the timeline has it, and the others some
 * years later a border. It only raises a stage: a State ahead of the timeline stays ahead, and none forgets.
 */
import { getTimelineStage, type TechnologyPath } from "@/data/technologyPaths";
import type { State } from "@/types/models";
import { type TechnologyProgress, type TechnologyStage, technologyStageRank } from "./technologyTypes";

/** Borders a State that no port State can be reached from counts as having. */
const UNREACHED_BORDERS = 5;

/** Borders between each State and the nearest one with a port; all 0 on a map without any. */
export function getBordersFromPorts(
  states: readonly State[],
  stateIds: ReadonlySet<number>,
  hasPort: (stateId: number) => boolean
): Map<number, number> {
  const borders = new Map<number, number>();
  let frontier = [...stateIds].filter(hasPort);
  if (!frontier.length) return new Map([...stateIds].map(id => [id, 0]));
  for (let hops = 0; frontier.length; hops++) {
    for (const id of frontier) borders.set(id, hops);
    const next = new Set<number>();
    for (const id of frontier)
      for (const neighbour of states[id]?.neighbors ?? [])
        if (stateIds.has(neighbour) && !borders.has(neighbour)) next.add(neighbour);
    frontier = [...next];
  }
  for (const id of stateIds) if (!borders.has(id)) borders.set(id, UNREACHED_BORDERS);
  return borders;
}

/**
 * The stage the outside world has brought a State to by the year, or undefined before the first contact. While going
 * abroad is forbidden the timeline is lower, so a map that starts then is not taught what an earlier one had learned.
 */
export function getArrivedStage(
  path: TechnologyPath,
  technologyId: string,
  year: number,
  delayYears: number
): TechnologyStage | undefined {
  const since = path.fromAbroad[technologyId];
  const heard = year - delayYears;
  const timeline = path.timelines[technologyId];
  return timeline && since !== undefined && heard >= since ? getTimelineStage(timeline, heard) : undefined;
}

/** The row at `stage`, with the years it passed on the way; the row itself when it is there already. */
export function raiseToStage(entry: TechnologyProgress, stage: TechnologyStage, year: number): TechnologyProgress {
  const rank = technologyStageRank(stage);
  if (rank <= technologyStageRank(entry.stage)) return entry;
  return {
    ...entry,
    stage,
    discoveredYear: entry.discoveredYear ?? year,
    demonstratedYear: entry.demonstratedYear ?? (rank >= technologyStageRank("demonstrated") ? year : undefined),
    adoptedYear: entry.adoptedYear ?? (rank >= technologyStageRank("adopted") ? year : undefined),
    diffusion: stage === "diffused" ? 1 : entry.diffusion
  };
}
