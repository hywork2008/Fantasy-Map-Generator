import { simulationContext } from "@/context/simulationContext";
import { asNumber, isRecord } from "../sliceReaders";
import type { SignalMap } from "./signalTypes";

/** Tech points and completed hulls of the Shipbuilding extension. */
export function applyShipbuildingSignals(map: SignalMap): void {
  const shipbuilding = simulationContext.extensions?.shipbuilding;
  if (isRecord(shipbuilding) && isRecord(shipbuilding.runtimeState)) {
    const runtime = shipbuilding.runtimeState;
    if (isRecord(runtime.stateTechPoints)) {
      for (const [rawId, points] of Object.entries(runtime.stateTechPoints)) {
        const stateId = Number(rawId);
        const signals = map.get(stateId);
        if (signals) signals.shipTechPoints = asNumber(points);
      }
    }
    if (isRecord(runtime.completedHulls)) {
      for (const [key, count] of Object.entries(runtime.completedHulls)) {
        // keys: owner:ownerId:shipClassId — owner is "state" | "market"
        const parts = key.split(":");
        if (parts[0] !== "state") continue;
        const stateId = Number(parts[1]);
        const signals = map.get(stateId);
        if (signals) signals.completedHulls += asNumber(count);
      }
    }
  }
}
