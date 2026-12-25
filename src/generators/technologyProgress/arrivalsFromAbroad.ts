import { worldContext } from "@/context/worldContext";
import { areTechnologyArrivalsEnabled, getTechnologyArrivalYears } from "@/simulation/technologyArrivalSettings";
import { getArrivedStage, getBordersFromPorts, raiseToStage } from "../technologyArrival";
import { progressKey, type TechnologyProgress, type TechnologySignals } from "../technologyTypes";
import { getTechnologyPath } from "./technologyPath";

/** The year's arrivals from abroad, before the States' own progress (technologyArrival.ts). */
export function bringTechnologiesFromAbroad(
  year: number,
  byKey: Map<string, TechnologyProgress>,
  liveStateIds: ReadonlySet<number>,
  signalsByState: ReadonlyMap<number, TechnologySignals>
): void {
  const path = getTechnologyPath(year);
  if (!path || !areTechnologyArrivalsEnabled()) return;
  const yearsPerBorder = getTechnologyArrivalYears();
  const borders = getBordersFromPorts(
    worldContext.pack?.states ?? [],
    liveStateIds,
    id => (signalsByState.get(id)?.portCount ?? 0) > 0
  );
  for (const [stateId, hops] of borders)
    for (const technologyId of Object.keys(path.fromAbroad)) {
      const key = progressKey(technologyId, "state", stateId);
      const entry = byKey.get(key);
      const stage = entry && getArrivedStage(path, technologyId, year, hops * yearsPerBorder);
      if (stage) byKey.set(key, raiseToStage(entry, stage, year));
    }
}
