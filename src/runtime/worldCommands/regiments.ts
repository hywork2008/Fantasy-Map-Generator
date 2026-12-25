import type { WorldContext } from "@/context/worldContext";
import type { LegacyMutationOutcome } from "./commit";

export interface MoveRegimentRequest {
  readonly stateId: number;
  readonly regimentId: number;
  readonly x: number;
  readonly y: number;
}

export interface MoveRegimentCommand {
  readonly type: "regiment.move";
  readonly payload: MoveRegimentRequest;
}

export function moveRegiment(world: WorldContext, request: MoveRegimentRequest): LegacyMutationOutcome<void> {
  const { stateId, regimentId, x, y } = request;
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("regiment.move requires finite coordinates");
  const regiment = world.pack.states[stateId]?.military?.find(item => item.i === regimentId);
  if (!regiment) throw new Error(`regiment.move could not find regiment ${stateId}/${regimentId}`);

  regiment.x = x;
  regiment.y = y;
  return { result: undefined, topics: ["simulation.military"] };
}
