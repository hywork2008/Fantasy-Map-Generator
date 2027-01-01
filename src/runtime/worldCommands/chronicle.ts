import { chronicleWarId, type ImportedChronicleWar, type ScheduledChronicleWar } from "@/types/chronicleImport";
import type { ChronicleEvent, State } from "@/types/models";
import type { CommandTarget } from "./commandTarget";
import type { LegacyMutationOutcome } from "./commit";

export interface ImportChronicleRequest {
  readonly wars: readonly ImportedChronicleWar[];
  /** What is still to come; it waits in the simulation until its day. */
  readonly scheduled: readonly ScheduledChronicleWar[];
}

export interface ImportChronicleCommand {
  readonly type: "chronicle.import";
  readonly payload: ImportChronicleRequest;
}

type ChronicleGroup = (string | ChronicleEvent)[];

const groupEvents = (group: ChronicleGroup) =>
  group.filter((entry): entry is ChronicleEvent => typeof entry === "object" && entry !== null);

/** Years since a group's latest event; a group without events sorts last. */
const groupAge = (group: ChronicleGroup) => Math.min(...groupEvents(group).map(event => event.yearsAgo));

/**
 * Puts imported wars in the Relations history (`pack.states[0].diplomacy`), newest first, and in the war
 * records of their two leaders, and sets their later events to come. A war imported before is replaced;
 * every other group keeps its place.
 */
export function importChronicle(
  { world, simulation }: Pick<CommandTarget, "world" | "simulation">,
  { wars, scheduled }: ImportChronicleRequest
): LegacyMutationOutcome<void> {
  const { states, burgs } = world.pack;
  const assertState = (id: number) => {
    if (!states[id]?.i || states[id].removed) throw new Error(`chronicle.import could not find active state ${id}`);
  };
  for (const event of [...wars.flatMap(war => war.events), ...scheduled.flatMap(war => war.events)]) {
    assertState(event.from);
    assertState(event.to);
    if (event.toBurg !== undefined && (!burgs[event.toBurg]?.i || burgs[event.toBurg].removed))
      throw new Error(`chronicle.import could not find active burg ${event.toBurg}`);
  }
  for (const { attacker, defender } of [...wars.flatMap(war => war.campaign ?? []), ...scheduled]) {
    if (attacker !== undefined) assertState(attacker);
    if (defender !== undefined) assertState(defender);
  }
  if (!wars.length && !scheduled.length) return { result: undefined, topics: [] };

  const keys = new Set([...wars, ...scheduled].map(war => war.key));
  const warIds = new Set([...keys].map(chronicleWarId));
  const groups = ((states[0].diplomacy ?? []) as unknown as ChronicleGroup[]).filter(
    group => group.length && !groupEvents(group).some(event => event.warId && warIds.has(event.warId))
  );
  for (const war of wars) {
    const group: ChronicleGroup = [war.name, ...war.events];
    const age = groupAge(group);
    const at = groups.findIndex(other => groupAge(other) > age);
    groups.splice(at < 0 ? groups.length : at, 0, group);
  }
  states[0].diplomacy = groups as unknown as State["diplomacy"];

  for (const state of states) {
    if (state.campaigns?.some(campaign => campaign.chronicleKey && keys.has(campaign.chronicleKey)))
      state.campaigns = state.campaigns.filter(campaign => !campaign.chronicleKey || !keys.has(campaign.chronicleKey));
  }
  for (const { campaign } of wars) {
    if (!campaign) continue;
    for (const id of [campaign.attacker, campaign.defender])
      states[id].campaigns = [...(states[id].campaigns ?? []), { ...campaign }];
  }

  const waiting = [...(simulation.scheduledChronicle ?? []).filter(war => !keys.has(war.key)), ...scheduled];
  if (waiting.length) simulation.scheduledChronicle = waiting;
  else delete simulation.scheduledChronicle;
  return { result: undefined, topics: ["map.politics", "simulation.states"] };
}
