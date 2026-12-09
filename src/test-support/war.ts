import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";

/**
 * Test helper: puts `attacker` and `defender` at war the way a player-directed map does — a player
 * authorization between the two (activeConflict.ts). It needs no troops, unlike an autonomous
 * goal (docs/plan/war-status-review.md §13); an `Enemy` relation alone is not war (§5.1).
 * Returns a function that restores the contexts.
 */
export function startTestWar(attacker: number, defender = 9999): () => void {
  const options = worldContext.options;
  const extensions = simulationContext.extensions;
  const authorization = { origin: "player", startedAt: { year: 0, month: 0, day: 0 } };
  const nobility = (extensions?.nobility ?? {}) as Record<string, unknown>;
  const byState = (nobility.conflictAuthorizationsByState ?? {}) as Record<string, Record<string, unknown>>;
  worldContext.options = { ...(options ?? {}), conflictAutonomy: "playerDirected" } as typeof worldContext.options;
  simulationContext.extensions = {
    ...(extensions ?? {}),
    nobility: {
      ...nobility,
      conflictAuthorizationsByState: {
        ...byState,
        [attacker]: { ...(byState[attacker] ?? {}), [defender]: authorization },
        [defender]: { ...(byState[defender] ?? {}), [attacker]: authorization }
      }
    }
  } as typeof simulationContext.extensions;
  return () => {
    worldContext.options = options;
    simulationContext.extensions = extensions;
  };
}
