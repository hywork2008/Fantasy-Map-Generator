/** What the player character does for a living, and what the current town offers. */

import { getCullCooldowns, getEscortCooldowns, getSteamPumpTrials } from "@/extensions/economy/economyContext";
import {
  getCharacterConstructionEmployment,
  getCharacterPendingConstructionApplication
} from "@/extensions/economy/generators/constructionHire";
import { getConstructionJobPosting } from "@/extensions/economy/generators/constructionJobPostings";
import {
  getCharacterEscortContract,
  getCharacterPendingEscortApplication
} from "@/extensions/economy/generators/escortHire";
import { getEscortJobPostingsForBurg, getLiveEscortOpenSeats } from "@/extensions/economy/generators/escortJobPostings";
import { getCharacterInstructMission } from "@/extensions/economy/generators/technologyInstruct";
import {
  burgHasActiveExperimentalWorkshop,
  burgHasActiveMine,
  burgHasSteamTrial,
  getCharacterPendingResearchApplication,
  getCharacterResearchEmployment
} from "@/extensions/economy/generators/technologyResearchHire";
import {
  getCharacterCullContract,
  getCharacterPendingCullApplication
} from "@/extensions/economy/generators/threatCullHire";
import {
  getCullJobPostingsForBurg,
  getLiveOpenSeats,
  getSimulationOrdinalDay
} from "@/extensions/economy/generators/threatCullJobPostings";

/** Reads jobs, applications, missions and openings from the economy; `burgId` is where the character is now. */
export function readWorkStatus(playerCharacterId: number, burgId: number | undefined) {
  const seat = getCharacterConstructionEmployment(playerCharacterId);
  const pendingApp = getCharacterPendingConstructionApplication(playerCharacterId);
  const cullContract = getCharacterCullContract(playerCharacterId);
  const cullPendingApp = getCharacterPendingCullApplication(playerCharacterId);
  const escortContract = getCharacterEscortContract(playerCharacterId);
  const escortPendingApp = getCharacterPendingEscortApplication(playerCharacterId);
  const researchSeat = getCharacterResearchEmployment(playerCharacterId);
  const researchPendingApp = getCharacterPendingResearchApplication(playerCharacterId);
  const instructMission = getCharacterInstructMission(playerCharacterId);
  const trial =
    burgId != null
      ? getSteamPumpTrials().find(
          entry => entry.burgId === burgId && (entry.status === "building" || entry.status === "running")
        )
      : undefined;
  const posting = burgId != null ? getConstructionJobPosting(burgId) : null;
  const cullPosts = burgId != null ? getCullJobPostingsForBurg(burgId) : [];
  const openCullPosts = cullPosts.filter(p => getLiveOpenSeats(p.i) > 0);
  const escortPosts = burgId != null ? getEscortJobPostingsForBurg(burgId) : [];
  const openEscortPosts = escortPosts.filter(p => getLiveEscortOpenSeats(p.i) > 0);
  const cullCooldownUntil = getCullCooldowns()[String(playerCharacterId)];
  const escortCooldownUntil = getEscortCooldowns()[String(playerCharacterId)];
  const ordinal = getSimulationOrdinalDay();
  const onCullInjuryCooldown = typeof cullCooldownUntil === "number" && ordinal < cullCooldownUntil;
  const onEscortInjuryCooldown = typeof escortCooldownUntil === "number" && ordinal < escortCooldownUntil;
  const onInjuryCooldown = onCullInjuryCooldown || onEscortInjuryCooldown;
  const cooldownUntil = onCullInjuryCooldown
    ? cullCooldownUntil
    : onEscortInjuryCooldown
      ? escortCooldownUntil
      : undefined;
  return {
    seat,
    pendingApp,
    posting,
    burgId: burgId ?? null,
    cullContract,
    cullPendingApp,
    openCullPosts,
    escortContract,
    escortPendingApp,
    openEscortPosts,
    researchSeat,
    researchPendingApp,
    instructMission,
    hasWorkshop: burgId != null && burgHasActiveExperimentalWorkshop(burgId),
    hasMine: burgId != null && burgHasActiveMine(burgId),
    hasTrial: burgId != null && burgHasSteamTrial(burgId),
    trialMineId: trial?.mineOperationId ?? null,
    onInjuryCooldown,
    cooldownDaysLeft: onInjuryCooldown && cooldownUntil != null ? Math.max(0, Math.ceil(cooldownUntil - ordinal)) : 0
  };
}

export type WorkStatus = ReturnType<typeof readWorkStatus>;

/** Bound to a job, a mission or a pending application of any kind, or recovering from an injury. */
export function isTiedUp(status: WorkStatus | null): boolean {
  return Boolean(
    status?.seat ||
      status?.pendingApp ||
      status?.cullContract ||
      status?.cullPendingApp ||
      status?.escortContract ||
      status?.escortPendingApp ||
      hasResearchCommitment(status) ||
      status?.onInjuryCooldown
  );
}

export function hasResearchCommitment(status: WorkStatus | null): boolean {
  return Boolean(status?.researchSeat || status?.researchPendingApp || status?.instructMission);
}
