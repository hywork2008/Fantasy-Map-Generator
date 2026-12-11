/**
 * Extension commands for the player's domain governance and lord wars
 * (docs/plan/nobility-roster-ui-and-domain-governance.md §4-§6, §7.3).
 *
 * The Player Character panel dispatches these instead of calling the simulation functions, so each
 * action goes through the host's commit seam: its topics are marked, the save sees the change and
 * views refresh, like the panel's other actions.
 */

import { playerCharacterStore } from "@/extensions/characters/state/playerCharacterStore";
import { getHoldingsLedger } from "@/extensions/nobility/nobilityContext";
import type { DomainFeudMode, LordWarMode } from "@/extensions/nobility/types";
import type { DataTopic } from "@/runtime/worldRuntime";
import type { SimulationExtensionAPI } from "@/types/extension-api";
import { executeLordForeignWarAction, startDomainFeud } from "./domainFeuds";
import { executeGovernanceAction, type GovernanceActionOptions } from "./governanceActions";
import { concedeHoldingUprising, suppressHoldingUprising } from "./governanceRebellion";
import { GOVERNANCE_ACTION_IDS, type GovernanceActionId } from "./governanceTypes";

export const DOMAIN_GOVERNANCE_EXECUTE_COMMAND = "domainGovernance.execute";
export const DOMAIN_GOVERNANCE_UPRISING_COMMAND = "domainGovernance.resolveUprising";
export const DOMAIN_WAR_FOREIGN_COMMAND = "domainWar.foreign";
export const DOMAIN_WAR_FEUD_COMMAND = "domainWar.feud";

/** Governance actions and uprising settlements: purses, cell infrastructure, grain, towns, rural cells. */
const GOVERNANCE_TOPICS: readonly DataTopic[] = [
  "extension.nobility",
  "extension.economy",
  "extension.characters",
  "simulation.cells",
  "simulation.burgs",
  "map.settlements"
];
/** Lord wars and feuds: diplomacy, plunder and fines between purses, the liege's solidarity. */
const WAR_TOPICS: readonly DataTopic[] = [
  "extension.nobility",
  "extension.economy",
  "extension.characters",
  "simulation.states"
];

const GOVERNANCE_ACTION_SET = new Set<string>(GOVERNANCE_ACTION_IDS);
const LORD_WAR_MODES = new Set<string>(["formal", "undeclared_invasion", "border_raid"]);
const FEUD_MODES = new Set<string>(["formal_feud", "undeclared_raid"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/**
 * The acting character must be the current player and hold the holding: the panel only offers the
 * player's own holdings, and a command must not let anyone act for another lord.
 */
function assertPlayerHolding(characterId: unknown, holdingId: unknown, command: string): void {
  if (!isNonNegativeInteger(characterId) || !isPositiveInteger(holdingId)) {
    throw new Error(`nobility.${command} requires characterId and holdingId`);
  }
  if (playerCharacterStore.getState().playerCharacterId !== characterId) {
    throw new Error(`nobility.${command}: character ${characterId} is not the player character`);
  }
  const holding = getHoldingsLedger().find(h => h.id === holdingId && h.retiredYear === undefined);
  if (!holding || holding.holderCharacterId !== characterId) {
    throw new Error(`nobility.${command}: holding ${holdingId} is not held by character ${characterId}`);
  }
}

function readGovernanceOptions(value: unknown): GovernanceActionOptions {
  if (value === undefined) return {};
  if (!isRecord(value)) throw new Error("nobility.domainGovernance.execute options must be an object");
  // The action functions clamp and check each option; only the shape is checked here.
  return value as GovernanceActionOptions;
}

export function registerDomainGovernanceCommands(api: SimulationExtensionAPI, extensionId: string): () => void {
  const unregisterExecute = api.registerExtensionCommand({
    extensionId,
    name: DOMAIN_GOVERNANCE_EXECUTE_COMMAND,
    topics: GOVERNANCE_TOPICS,
    execute: value => {
      if (!isRecord(value)) throw new Error("nobility.domainGovernance.execute requires a payload");
      assertPlayerHolding(value.characterId, value.holdingId, DOMAIN_GOVERNANCE_EXECUTE_COMMAND);
      if (typeof value.actionId !== "string" || !GOVERNANCE_ACTION_SET.has(value.actionId)) {
        throw new Error("nobility.domainGovernance.execute requires a governance actionId");
      }
      const result = executeGovernanceAction(
        value.holdingId as number,
        value.actionId as GovernanceActionId,
        readGovernanceOptions(value.options)
      );
      return { changed: result.ok, result };
    }
  });

  const unregisterUprising = api.registerExtensionCommand({
    extensionId,
    name: DOMAIN_GOVERNANCE_UPRISING_COMMAND,
    topics: GOVERNANCE_TOPICS,
    execute: value => {
      if (!isRecord(value)) throw new Error("nobility.domainGovernance.resolveUprising requires a payload");
      assertPlayerHolding(value.characterId, value.holdingId, DOMAIN_GOVERNANCE_UPRISING_COMMAND);
      if (value.route !== "suppress" && value.route !== "concede") {
        throw new Error("nobility.domainGovernance.resolveUprising requires route suppress or concede");
      }
      const holdingId = value.holdingId as number;
      const result =
        value.route === "suppress" ? suppressHoldingUprising(holdingId) : concedeHoldingUprising(holdingId);
      return { changed: result.ok, result };
    }
  });

  const unregisterForeign = api.registerExtensionCommand({
    extensionId,
    name: DOMAIN_WAR_FOREIGN_COMMAND,
    topics: WAR_TOPICS,
    execute: value => {
      if (!isRecord(value)) throw new Error("nobility.domainWar.foreign requires a payload");
      assertPlayerHolding(value.characterId, value.holdingId, DOMAIN_WAR_FOREIGN_COMMAND);
      if (!isPositiveInteger(value.targetStateId)) throw new Error("nobility.domainWar.foreign requires targetStateId");
      if (typeof value.mode !== "string" || !LORD_WAR_MODES.has(value.mode)) {
        throw new Error("nobility.domainWar.foreign requires a war mode");
      }
      if (value.targetHoldingId !== undefined && !isPositiveInteger(value.targetHoldingId)) {
        throw new Error("nobility.domainWar.foreign targetHoldingId must be a holding id");
      }
      const result = executeLordForeignWarAction(
        value.holdingId as number,
        value.targetStateId,
        value.mode as LordWarMode,
        { targetHoldingId: value.targetHoldingId as number | undefined }
      );
      return { changed: result.ok, result };
    }
  });

  const unregisterFeud = api.registerExtensionCommand({
    extensionId,
    name: DOMAIN_WAR_FEUD_COMMAND,
    topics: WAR_TOPICS,
    execute: value => {
      if (!isRecord(value)) throw new Error("nobility.domainWar.feud requires a payload");
      assertPlayerHolding(value.characterId, value.holdingId, DOMAIN_WAR_FEUD_COMMAND);
      if (!isPositiveInteger(value.targetHoldingId))
        throw new Error("nobility.domainWar.feud requires targetHoldingId");
      if (typeof value.mode !== "string" || !FEUD_MODES.has(value.mode)) {
        throw new Error("nobility.domainWar.feud requires a feud mode");
      }
      const result = startDomainFeud(value.holdingId as number, value.targetHoldingId, value.mode as DomainFeudMode);
      return { changed: result.ok, result };
    }
  });

  return () => {
    unregisterFeud();
    unregisterForeign();
    unregisterUprising();
    unregisterExecute();
  };
}
