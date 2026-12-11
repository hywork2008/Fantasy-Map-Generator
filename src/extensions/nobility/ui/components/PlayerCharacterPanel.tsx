import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { PREP_TEMPLATES, type PrepTemplateId } from "@/extensions/characters/adventurerTemplates";
import { usePlayerCharacterState } from "@/extensions/characters/store/playerCharacterState";
import { useCharactersUiState } from "@/extensions/characters/ui/charactersUiState";
import { openCharacterMarket } from "@/extensions/economy/controllers/characterMarket";
import { getCullCooldowns, getEscortCooldowns, getSteamPumpTrials } from "@/extensions/economy/economyContext";
import { buildCharacterReadiness } from "@/extensions/economy/generators/characterReadiness";
import {
  getCharacterConstructionEmployment,
  getCharacterPendingConstructionApplication
} from "@/extensions/economy/generators/constructionHire";
import { getConstructionJobPosting } from "@/extensions/economy/generators/constructionJobPostings";
import {
  getCharacterEscortContract,
  getCharacterPendingEscortApplication
} from "@/extensions/economy/generators/escortHire";
import {
  ESCORT_PLAYER_HIRE_LAG_DAYS,
  getEscortJobPostingsForBurg,
  getLiveEscortOpenSeats
} from "@/extensions/economy/generators/escortJobPostings";
import {
  adjustDomainLevyForLord,
  cycleDomainPolicyForLord,
  cycleDomainWorksTargetForLord,
  DOMAIN_REMIT_ACTION_CAP,
  DOMAIN_SPEND_ACTION_CAP,
  drawHouseholdPurseToPersonal,
  fundDomainWorksForLord,
  getFiscalAuthorityView,
  HOUSEHOLD_DRAW_ACTION_CAP,
  issueForeignDebtForRuler,
  issuePublicDebtForRuler,
  negotiateDebtRateForRuler,
  PUBLIC_SEIZE_ACTION_CAP,
  remitDomainToStateTreasury,
  repayPublicDebtForRuler,
  seizePublicTreasuryToPersonal,
  spendDomainTreasury,
  toggleWarFootingForRuler
} from "@/extensions/economy/generators/fiscalAuthority";
import { applyPrepTemplateSkills } from "@/extensions/economy/generators/prepTemplateSkills";
import { getCharacterInstructMission } from "@/extensions/economy/generators/technologyInstruct";
import {
  burgHasActiveExperimentalWorkshop,
  burgHasActiveMine,
  burgHasSteamTrial,
  getCharacterPendingResearchApplication,
  getCharacterResearchEmployment,
  RESEARCH_PLAYER_HIRE_LAG_DAYS,
  type ResearchPlayerHireRole
} from "@/extensions/economy/generators/technologyResearchHire";
import { targetDifficulty } from "@/extensions/economy/generators/threatCullCombat";
import {
  getCharacterCullContract,
  getCharacterPendingCullApplication
} from "@/extensions/economy/generators/threatCullHire";
import {
  CULL_PLAYER_HIRE_LAG_DAYS,
  getCullJobPostingsForBurg,
  getLiveOpenSeats,
  getSimulationOrdinalDay
} from "@/extensions/economy/generators/threatCullJobPostings";
import { openOutfitter } from "@/extensions/economy/ui/outfitterActions";
import { tip } from "@/extensions/hostServices";
import { Dialog, isDialogOpen, openDialog } from "@/extensions/hostUi";
import { formatPrice } from "@/extensions/hostUtils";
import {
  buildPlayerCharacterSummary,
  selectRandomPlayerCharacter
} from "@/extensions/nobility/controllers/playerCharacter";
import { isSvgRenderMode, togglePlayerMoveMode } from "@/extensions/nobility/controllers/playerCharacterTravel";
import { getApi, getViewApi, getWorldContext } from "@/extensions/nobility/nobilityContext";
import { translateActionResult } from "@/i18n/simulationText";
import type { SimulationMessage } from "@/simulation/viewPort";
import "./playerCharacterPanel.css";
import { getStateFormLabel } from "@/i18n/generatedNames";
import { DomainGovernanceSection } from "./DomainGovernanceSection";

const ECONOMY_EXTENSION_ID = "economy";
const CHARACTERS_EXTENSION_ID = "characters";

/**
 * Always-visible top-right HUD for the nobility focus character.
 * Mounted via registerDialog so it only exists while the extension is enabled.
 * Uses the shared Dialog shell for drag, resize, and minimize like other UI panels.
 */
export const PlayerCharacterPanel: React.FC = () => {
  const { i18n, t } = useTranslation();
  const playerCharacterId = usePlayerCharacterState(state => state.playerCharacterId);
  // Intentionally subscribed so in-place mutations (aging, succession) re-render the HUD.
  const refreshToken = usePlayerCharacterState(state => state.refreshToken);
  const isMoveMode = usePlayerCharacterState(state => state.isMoveMode);
  const pendingTravel = usePlayerCharacterState(state => state.pendingTravel);
  const openCharacterDetails = useCharactersUiState(state => state.openCharacterDetails);
  const requestDetailsTab = useCharactersUiState(state => state.requestDetailsTab);
  type ResearchAction = ResearchPlayerHireRole | "teach" | "copy";
  const [researchRole, setResearchRole] = useState<ResearchAction>("workshopResearcher");
  const [teachIds, setTeachIds] = useState<string[]>([]);

  // refreshToken is an intentional extra dep: characters mutate in place on ticks.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see comment above
  const summary = useMemo(() => {
    if (playerCharacterId === null) return null;
    const { pack } = getWorldContext();
    const character = pack.characters?.find(c => c.i === playerCharacterId);
    if (!character) return null;
    return buildPlayerCharacterSummary(character, pack);
  }, [playerCharacterId, refreshToken, i18n.language]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshToken forces recompute after fiscal draws
  const fiscal = useMemo(() => {
    if (!summary) return null;
    const { pack } = getWorldContext();
    const state = pack.states?.[summary.stateId];
    if (!state?.i) return null;
    const character = pack.characters?.find(c => c.i === summary.id);
    return getFiscalAuthorityView(state, character);
  }, [summary, refreshToken]);

  // Render mode is sticky session state; read live so a mid-session switch updates the toolbar.
  const showMoveAction = isSvgRenderMode();

  // Mission lag/countdown advances in economy.tick — re-read work status without a click.
  useEffect(() => {
    const onSimUpdated = () => {
      usePlayerCharacterState.getState().bumpRefreshToken();
    };
    const onLoadoutOrInventory = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : undefined;
      if (!detail || typeof detail !== "object") return;
      if ((detail as { characterId?: unknown }).characterId === playerCharacterId) {
        usePlayerCharacterState.getState().bumpRefreshToken();
      }
    };
    document.addEventListener("fmg:simulation-updated", onSimUpdated);
    document.addEventListener("fmg:character-loadout-changed", onLoadoutOrInventory);
    document.addEventListener("fmg:character-inventory-changed", onLoadoutOrInventory);
    return () => {
      document.removeEventListener("fmg:simulation-updated", onSimUpdated);
      document.removeEventListener("fmg:character-loadout-changed", onLoadoutOrInventory);
      document.removeEventListener("fmg:character-inventory-changed", onLoadoutOrInventory);
    };
  }, [playerCharacterId]);

  const handleOpenDetails = () => {
    if (playerCharacterId === null) return;
    openCharacterDetails(playerCharacterId);
    openDialog("characterDetails");
  };

  const handlePrepare = () => {
    if (playerCharacterId === null) return;
    requestDetailsTab("loadout");
    openCharacterDetails(playerCharacterId);
    openDialog("characterDetails");
  };

  const handleReroll = () => {
    const newId = selectRandomPlayerCharacter({ excludeCurrent: true });
    // Keep Character Details in sync when it is already open, so the user sees the new pick.
    if (newId !== null && isDialogOpen("characterDetails")) {
      openCharacterDetails(newId);
    }
  };

  const handleZoomToLocation = () => {
    if (!summary?.location) return;
    getViewApi().zoomTo(summary.location.x, summary.location.y, 20, 2000);
  };

  const handleToggleMove = () => {
    togglePlayerMoveMode();
  };

  // refreshToken also refreshes job board / hire state read from economy slices.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see comment above
  const workStatus = useMemo(() => {
    if (playerCharacterId === null) return null;
    const seat = getCharacterConstructionEmployment(playerCharacterId);
    const pendingApp = getCharacterPendingConstructionApplication(playerCharacterId);
    const cullContract = getCharacterCullContract(playerCharacterId);
    const cullPendingApp = getCharacterPendingCullApplication(playerCharacterId);
    const escortContract = getCharacterEscortContract(playerCharacterId);
    const escortPendingApp = getCharacterPendingEscortApplication(playerCharacterId);
    const researchSeat = getCharacterResearchEmployment(playerCharacterId);
    const researchPendingApp = getCharacterPendingResearchApplication(playerCharacterId);
    const instructMission = getCharacterInstructMission(playerCharacterId);
    const burgId = summary?.location?.burgId;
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
  }, [playerCharacterId, refreshToken, summary?.location?.burgId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshToken / loadout events recompute readiness
  const readiness = useMemo(() => {
    if (playerCharacterId === null) return null;
    const { pack } = getWorldContext();
    const character = pack.characters?.find(c => c.i === playerCharacterId);
    if (!character) return null;
    const compareTarget = workStatus?.openCullPosts?.[0]?.target ?? workStatus?.cullContract?.target ?? null;
    return buildCharacterReadiness(character, { compareTarget });
  }, [playerCharacterId, refreshToken, workStatus?.openCullPosts, workStatus?.cullContract?.target]);

  const huntUndergearedAdvisory = useMemo(() => {
    if (!readiness || !workStatus?.openCullPosts?.[0]) return null;
    const target = workStatus.openCullPosts[0].target;
    const difficulty = targetDifficulty(target);
    if (readiness.combatScoreEstimate >= difficulty - 15) return null;
    return t("extensions.playerCharacterPanel.undergunned", {
      target: target.label,
      estimate: Math.round(readiness.combatScoreEstimate),
      difficulty: Math.round(difficulty)
    });
  }, [readiness, workStatus?.openCullPosts, t]);

  const hasConstructionCommitment = Boolean(workStatus?.seat || workStatus?.pendingApp);
  const hasCullCommitment = Boolean(workStatus?.cullContract || workStatus?.cullPendingApp);
  const hasEscortCommitment = Boolean(workStatus?.escortContract || workStatus?.escortPendingApp);
  const hasResearchCommitment = Boolean(
    workStatus?.researchSeat || workStatus?.researchPendingApp || workStatus?.instructMission
  );
  // Panel-only: on active hunt/escort, block Move so the player does not leave mid-mission by accident.
  const canMove =
    Boolean(summary?.location) && !pendingTravel && !workStatus?.cullContract && !workStatus?.escortContract;

  const handleApplyConstruction = () => {
    if (playerCharacterId === null || workStatus?.burgId == null) return;
    const result = getApi().dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.applyConstruction",
      payload: { characterId: playerCharacterId, burgId: workStatus.burgId }
    });
    const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
    if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
    else if (!result) tip(t("messages.playerCharacterPanel.enableEconomyExtensionApply"), false, "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleResignConstruction = () => {
    if (playerCharacterId === null) return;
    const result = getApi().dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.resignConstruction",
      payload: { characterId: playerCharacterId }
    });
    const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
    if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleApplyCull = () => {
    if (playerCharacterId === null || !workStatus?.openCullPosts.length) return;
    const postingId = workStatus.openCullPosts[0].i;
    const result = getApi().dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.applyCull",
      payload: { characterId: playerCharacterId, postingId }
    });
    const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
    if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
    else if (!result) tip(t("messages.playerCharacterPanel.enableEconomyExtensionApply2"), false, "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleCancelCullApplication = () => {
    if (playerCharacterId === null) return;
    const result = getApi().dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.cancelCullApplication",
      payload: { characterId: playerCharacterId }
    });
    const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
    if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleResignCull = () => {
    if (playerCharacterId === null) return;
    const result = getApi().dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.resignCull",
      payload: { characterId: playerCharacterId }
    });
    const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
    if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleApplyEscort = () => {
    if (playerCharacterId === null || !workStatus?.openEscortPosts.length) return;
    const postingId = workStatus.openEscortPosts[0].i;
    const result = getApi().dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.applyEscort",
      payload: { characterId: playerCharacterId, postingId }
    });
    const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
    if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
    else if (!result) tip(t("messages.playerCharacterPanel.enableEconomyExtensionApply3"), false, "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleCancelEscortApplication = () => {
    if (playerCharacterId === null) return;
    const result = getApi().dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.cancelEscortApplication",
      payload: { characterId: playerCharacterId }
    });
    const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
    if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleResignEscort = () => {
    if (playerCharacterId === null) return;
    const result = getApi().dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.resignEscort",
      payload: { characterId: playerCharacterId }
    });
    const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
    if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleApplyResearch = () => {
    if (playerCharacterId === null || workStatus?.burgId == null) return;
    if (researchRole === "teach") {
      const result = getApi().dispatchExtensionCommand({
        extensionId: ECONOMY_EXTENSION_ID,
        name: "jobs.instruct",
        payload: { characterId: playerCharacterId, burgId: workStatus.burgId, technologyIds: teachIds }
      });
      const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
      if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
      usePlayerCharacterState.getState().bumpRefreshToken();
      return;
    }
    if (researchRole === "copy") {
      const result = getApi().dispatchExtensionCommand({
        extensionId: ECONOMY_EXTENSION_ID,
        name: "jobs.copyNotes",
        payload: { characterId: playerCharacterId, burgId: workStatus.burgId, technologyId: teachIds[0] }
      });
      const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
      if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
      usePlayerCharacterState.getState().bumpRefreshToken();
      return;
    }
    const result = getApi().dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.applyResearch",
      payload: {
        characterId: playerCharacterId,
        burgId: workStatus.burgId,
        role: researchRole,
        mineOperationId: workStatus.trialMineId ?? undefined
      }
    });
    const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
    if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
    else if (!result) tip(t("messages.playerCharacterPanel.enableEconomyExtensionApply4"), false, "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleFundWorkshop = () => {
    if (playerCharacterId === null || workStatus?.burgId == null) return;
    const result = getApi().dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "patronage.fundWorkshop",
      payload: { characterId: playerCharacterId, burgId: workStatus.burgId }
    });
    const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
    if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleHireResearchers = () => {
    if (playerCharacterId === null || workStatus?.burgId == null) return;
    const result = getApi().dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "patronage.hireResearchers",
      payload: { characterId: playerCharacterId, burgId: workStatus.burgId, count: 1 }
    });
    const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
    if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleFuelTrial = () => {
    if (playerCharacterId === null || workStatus?.trialMineId == null) return;
    const result = getApi().dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "patronage.fuelTrial",
      payload: { characterId: playerCharacterId, mineOperationId: workStatus.trialMineId }
    });
    const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
    if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleCancelResearchApplication = () => {
    if (playerCharacterId === null) return;
    if (workStatus?.instructMission) {
      const result = getApi().dispatchExtensionCommand({
        extensionId: ECONOMY_EXTENSION_ID,
        name: "jobs.cancelInstruct",
        payload: { characterId: playerCharacterId }
      });
      const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
      if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
      usePlayerCharacterState.getState().bumpRefreshToken();
      return;
    }
    const result = getApi().dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.cancelResearchApplication",
      payload: { characterId: playerCharacterId }
    });
    const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
    if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleResignResearch = () => {
    if (playerCharacterId === null) return;
    const result = getApi().dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.resignResearch",
      payload: { characterId: playerCharacterId }
    });
    const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
    if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const pendingLabel =
    pendingTravel && pendingTravel.remainingDays > 0
      ? t("extensions.playerCharacterPanel.status.travelling", { days: pendingTravel.remainingDays })
      : null;

  const workLabel = (() => {
    if (workStatus?.escortContract) {
      const c = workStatus.escortContract;
      const days = Math.ceil(c.missionDaysRemaining);
      return t("extensions.playerCharacterPanel.status.escort", { label: c.label, days });
    }
    if (workStatus?.escortPendingApp) {
      return t("extensions.playerCharacterPanel.status.applyingEscort", {
        days: Math.ceil(workStatus.escortPendingApp.daysRemaining)
      });
    }
    if (workStatus?.cullContract) {
      const c = workStatus.cullContract;
      const days = Math.ceil(c.missionDaysRemaining);
      return t("extensions.playerCharacterPanel.status.hunt", { label: c.target.label, days });
    }
    if (workStatus?.cullPendingApp) {
      return t("extensions.playerCharacterPanel.status.applyingHunt", {
        days: Math.ceil(workStatus.cullPendingApp.daysRemaining)
      });
    }
    if (workStatus?.onInjuryCooldown) {
      return t("extensions.playerCharacterPanel.status.recovering", { days: workStatus.cooldownDaysLeft });
    }
    if (workStatus?.researchSeat) {
      const role =
        workStatus.researchSeat.role === "workshopResearcher"
          ? t("extensions.playerCharacterPanel.status.roles.workshopResearcher")
          : workStatus.researchSeat.role === "mineLaborer"
            ? t("extensions.playerCharacterPanel.status.roles.mineLaborer")
            : workStatus.researchSeat.role;
      return t("extensions.playerCharacterPanel.status.seatAtBurg", { role, burg: workStatus.researchSeat.burgId });
    }
    if (workStatus?.researchPendingApp) {
      const role =
        workStatus.researchPendingApp.role === "workshopResearcher"
          ? t("extensions.playerCharacterPanel.status.openings.workshop")
          : workStatus.researchPendingApp.role === "mineLaborer"
            ? t("extensions.playerCharacterPanel.status.openings.mineLabor")
            : workStatus.researchPendingApp.role;
      return t("extensions.playerCharacterPanel.status.applyingRole", {
        role,
        days: Math.ceil(workStatus.researchPendingApp.daysRemaining)
      });
    }
    if (workStatus?.seat) {
      return t("extensions.playerCharacterPanel.status.seatAtBurg", {
        role: workStatus.seat.role,
        burg: workStatus.seat.burgId
      });
    }
    if (workStatus?.pendingApp) {
      return t("extensions.playerCharacterPanel.status.applyingConstruction", {
        role: workStatus.pendingApp.role,
        days: Math.ceil(workStatus.pendingApp.daysRemaining)
      });
    }
    const parts: string[] = [];
    if (workStatus?.posting && workStatus.posting.openSeats > 0) {
      parts.push(
        t("extensions.playerCharacterPanel.status.openings.construction", { count: workStatus.posting.openSeats })
      );
    }
    if (workStatus?.openCullPosts?.length) {
      parts.push(t("extensions.playerCharacterPanel.status.openings.hunt", { count: workStatus.openCullPosts.length }));
    }
    if (workStatus?.openEscortPosts?.length) {
      parts.push(
        t("extensions.playerCharacterPanel.status.openings.escort", { count: workStatus.openEscortPosts.length })
      );
    }
    if (workStatus?.hasWorkshop) parts.push(t("extensions.playerCharacterPanel.status.openings.workshop"));
    if (workStatus?.hasMine) parts.push(t("extensions.playerCharacterPanel.status.openings.mineLabor"));
    if (parts.length) return t("extensions.playerCharacterPanel.status.jobsHere", { jobs: parts.join(" · ") });
    return t("extensions.playerCharacterPanel.status.noJobs");
  })();

  const workTip = (() => {
    if (workStatus?.escortContract) {
      const c = workStatus.escortContract;
      return t("extensions.playerCharacterPanel.status.onEscort", { label: c.label, fee: c.fee });
    }
    if (workStatus?.cullContract) {
      const c = workStatus.cullContract;
      const pestNote =
        c.target.kind === "pest" || c.target.kind === "biomePredator"
          ? ` ${t("extensions.playerCharacterPanel.pestHuntTip")}`
          : "";
      return t("extensions.playerCharacterPanel.status.onMission", {
        label: c.target.label,
        bounty: c.bounty,
        note: pestNote
      });
    }
    if (workStatus?.openEscortPosts?.length) {
      const labels = workStatus.openEscortPosts
        .slice(0, 3)
        .map(p =>
          t("extensions.playerCharacterPanel.status.escortPost", {
            label: p.label,
            fee: p.fee,
            marketRate: p.marketRate
          })
        )
        .join("; ");
      return labels;
    }
    if (workStatus?.openCullPosts?.length) {
      const labels = workStatus.openCullPosts
        .slice(0, 3)
        .map(p => {
          const kind =
            p.target.kind === "pest" || p.target.kind === "biomePredator"
              ? t("extensions.playerCharacterPanel.status.huntKinds.pest")
              : p.macroCellId != null
                ? t("extensions.playerCharacterPanel.status.huntKinds.royalHunt")
                : t("extensions.playerCharacterPanel.status.huntKinds.cull");
          return t("extensions.playerCharacterPanel.status.huntPost", {
            label: p.target.label,
            kind,
            bounty: p.bounty
          });
        })
        .join("; ");
      const hasPest = workStatus.openCullPosts.some(p => p.target.kind === "pest" || p.target.kind === "biomePredator");
      return `${labels}${hasPest ? ` — ${t("extensions.playerCharacterPanel.pestHuntTip")}` : ""}`;
    }
    return workLabel;
  })();

  const canApplyConstruction =
    Boolean(summary?.location) &&
    !pendingTravel &&
    !hasConstructionCommitment &&
    !hasCullCommitment &&
    !hasEscortCommitment &&
    !hasResearchCommitment &&
    !workStatus?.onInjuryCooldown &&
    (workStatus?.posting?.openSeats ?? 0) > 0;

  const canApplyCull =
    Boolean(summary?.location) &&
    !pendingTravel &&
    !hasConstructionCommitment &&
    !hasCullCommitment &&
    !hasEscortCommitment &&
    !hasResearchCommitment &&
    !workStatus?.onInjuryCooldown &&
    (workStatus?.openCullPosts?.length ?? 0) > 0;

  const canApplyEscort =
    Boolean(summary?.location) &&
    !pendingTravel &&
    !hasConstructionCommitment &&
    !hasCullCommitment &&
    !hasEscortCommitment &&
    !hasResearchCommitment &&
    !workStatus?.onInjuryCooldown &&
    (workStatus?.openEscortPosts?.length ?? 0) > 0;

  const selectedResearchOpen =
    researchRole === "workshopResearcher"
      ? Boolean(workStatus?.hasWorkshop)
      : researchRole === "mineLaborer"
        ? Boolean(workStatus?.hasMine)
        : researchRole === "trialMachinist"
          ? Boolean(workStatus?.hasTrial)
          : researchRole === "teach"
            ? teachIds.length > 0
            : teachIds.length === 1;
  const canApplyResearch =
    Boolean(summary?.location) &&
    !pendingTravel &&
    !hasConstructionCommitment &&
    !hasCullCommitment &&
    !hasEscortCommitment &&
    !hasResearchCommitment &&
    !workStatus?.onInjuryCooldown &&
    selectedResearchOpen;

  const canResignConstruction = Boolean(workStatus?.seat);
  const canCancelApplication = Boolean(workStatus?.pendingApp);
  const canCancelCullApplication = Boolean(workStatus?.cullPendingApp);
  const canResignCull = Boolean(workStatus?.cullContract);
  const canCancelEscortApplication = Boolean(workStatus?.escortPendingApp);
  const canResignEscort = Boolean(workStatus?.escortContract);
  const canCancelResearchApplication = Boolean(workStatus?.researchPendingApp || workStatus?.instructMission);
  const canResignResearch = Boolean(workStatus?.researchSeat);

  const researchStatusLabel = (() => {
    if (workStatus?.instructMission) {
      return t(
        workStatus.instructMission.kind === "teach"
          ? "extensions.playerCharacterPanel.status.teaching"
          : "extensions.playerCharacterPanel.status.copyingNotes",
        {
          days: Math.ceil(workStatus.instructMission.daysRemaining)
        }
      );
    }
    if (workStatus?.researchSeat) {
      const role =
        workStatus.researchSeat.role === "workshopResearcher"
          ? t("extensions.playerCharacterPanel.status.roles.workshopResearcher")
          : workStatus.researchSeat.role === "mineLaborer"
            ? t("extensions.playerCharacterPanel.status.roles.mineLaborer")
            : workStatus.researchSeat.role === "trialMachinist"
              ? t("extensions.playerCharacterPanel.status.roles.trialMachinist")
              : workStatus.researchSeat.role;
      return t("extensions.playerCharacterPanel.status.seatAtBurg", { role, burg: workStatus.researchSeat.burgId });
    }
    if (workStatus?.researchPendingApp) {
      const role =
        workStatus.researchPendingApp.role === "workshopResearcher"
          ? t("extensions.playerCharacterPanel.status.openings.workshop")
          : workStatus.researchPendingApp.role === "mineLaborer"
            ? t("extensions.playerCharacterPanel.status.openings.mineLabor")
            : workStatus.researchPendingApp.role === "trialMachinist"
              ? t("extensions.playerCharacterPanel.status.openings.trial")
              : workStatus.researchPendingApp.role;
      return t("extensions.playerCharacterPanel.status.applyingRole", {
        role,
        days: Math.ceil(workStatus.researchPendingApp.daysRemaining)
      });
    }
    if (workStatus?.hasWorkshop || workStatus?.hasMine || workStatus?.hasTrial) {
      const parts: string[] = [];
      if (workStatus.hasWorkshop) parts.push(t("extensions.playerCharacterPanel.status.openings.workshop"));
      if (workStatus.hasMine) parts.push(t("extensions.playerCharacterPanel.status.openings.mineLabor"));
      if (workStatus.hasTrial) parts.push(t("extensions.playerCharacterPanel.status.openings.trial"));
      return t("extensions.playerCharacterPanel.status.available", { jobs: parts.join(" · ") });
    }
    return t("extensions.playerCharacterPanel.status.noResearch");
  })();
  const canTrade = Boolean(summary?.location) && !pendingTravel && getApi().isExtensionEnabled(ECONOMY_EXTENSION_ID);

  const handleCancelApplication = () => {
    if (playerCharacterId === null) return;
    const result = getApi().dispatchExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.cancelConstructionApplication",
      payload: { characterId: playerCharacterId }
    });
    const outcome = result?.result as { ok?: boolean; message?: string; text?: SimulationMessage } | undefined;
    if (outcome?.message) tip(translateActionResult(outcome), false, outcome.ok ? "success" : "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleTrade = () => {
    if (playerCharacterId === null) return;
    openCharacterMarket(playerCharacterId);
  };

  const handleOutfitter = () => {
    if (playerCharacterId === null) return;
    openOutfitter(playerCharacterId);
  };

  const handleApplyPrepTemplate = (templateId: PrepTemplateId) => {
    if (playerCharacterId === null) return;
    const { pack } = getWorldContext();
    const character = pack.characters?.find(c => c.i === playerCharacterId);
    if (!character || character.dead) {
      tip(t("messages.playerCharacterPanel.cannotKitCharacter"), false, "error");
      return;
    }

    try {
      const result = getApi().dispatchExtensionCommand({
        extensionId: CHARACTERS_EXTENSION_ID,
        name: "applyPrepTemplate",
        payload: { characterId: playerCharacterId, templateId }
      });
      if (!result) {
        tip(t("messages.playerCharacterPanel.enableCharactersExtensionApply"), false, "error");
        return;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      tip(message, false, "error");
      return;
    }

    if (getApi().isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
      applyPrepTemplateSkills(character, templateId);
    }

    const def = PREP_TEMPLATES.find(t => t.id === templateId);
    tip(t("messages.playerCharacterPanel.appliedPrepKit", { value: def?.label ?? templateId }), false, "success");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleDrawHousehold = () => {
    if (playerCharacterId === null || !summary) return;
    const { pack } = getWorldContext();
    const state = pack.states?.[summary.stateId];
    if (!state?.i) {
      tip(t("messages.playerCharacterPanel.noStateLedgerCharacter"), false, "error");
      return;
    }
    const result = drawHouseholdPurseToPersonal(state, playerCharacterId, HOUSEHOLD_DRAW_ACTION_CAP);
    if (result.ok)
      tip(t("messages.playerCharacterPanel.drewHouseholdPurse", { paid: formatPrice(result.paid) }), false, "success");
    else
      tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldDrawHouseholdFunds"), false, "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleSeizePublic = () => {
    if (playerCharacterId === null || !summary) return;
    const { pack } = getWorldContext();
    const state = pack.states?.[summary.stateId];
    if (!state?.i) {
      tip(t("messages.playerCharacterPanel.noStateLedgerCharacter"), false, "error");
      return;
    }
    const result = seizePublicTreasuryToPersonal(state, playerCharacterId, PUBLIC_SEIZE_ACTION_CAP);
    if (result.ok)
      tip(
        t("messages.playerCharacterPanel.seizedPublicTreasury", { paid: formatPrice(result.paid) }),
        false,
        "success"
      );
    else tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldSeizePublicFunds"), false, "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleSpendDomain = () => {
    if (playerCharacterId === null) return;
    const result = spendDomainTreasury(playerCharacterId, DOMAIN_SPEND_ACTION_CAP);
    if (result.ok)
      tip(t("messages.playerCharacterPanel.spentDomainTreasury", { paid: formatPrice(result.paid) }), false, "success");
    else tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldSpendDomainFunds"), false, "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleRemitDomain = () => {
    if (playerCharacterId === null) return;
    const result = remitDomainToStateTreasury(playerCharacterId, DOMAIN_REMIT_ACTION_CAP);
    if (result.ok)
      tip(
        t("messages.playerCharacterPanel.remittedDomainStateTreasury", { paid: formatPrice(result.paid) }),
        false,
        "success"
      );
    else tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldRemitDomainFunds"), false, "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleToggleWarFooting = () => {
    if (playerCharacterId === null || !summary) return;
    const { pack } = getWorldContext();
    const state = pack.states?.[summary.stateId];
    if (!state?.i) {
      tip(t("messages.playerCharacterPanel.noStateLedgerCharacter"), false, "error");
      return;
    }
    const result = toggleWarFootingForRuler(state, playerCharacterId);
    if (result.ok) {
      tip(
        result.warFooting
          ? t("messages.playerCharacterPanel.warFootingEnabledNext")
          : t("messages.playerCharacterPanel.warFootingDisabled"),
        false,
        "success"
      );
    } else {
      tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldChangeWarFooting"), false, "error");
    }
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleCycleDomainPolicy = () => {
    if (playerCharacterId === null) return;
    const result = cycleDomainPolicyForLord(playerCharacterId);
    if (result.ok && result.policy) {
      tip(
        t("messages.playerCharacterPanel.domainPolicySet", {
          policy: t(`extensions.playerCharacterPanel.domainPolicies.${result.policy}`)
        }),
        false,
        "success"
      );
    } else {
      tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldChangeDomainPolicy"), false, "error");
    }
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleDomainLevy = (direction: 1 | -1) => {
    if (playerCharacterId === null) return;
    const result = adjustDomainLevyForLord(playerCharacterId, direction);
    if (result.ok && result.levyRate != null) {
      tip(t("messages.playerCharacterPanel.domainLevySet", { levyRate: result.levyRate }), false, "success");
    } else {
      tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldChangeDomainLevy"), false, "error");
    }
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleIssueDebt = () => {
    if (playerCharacterId === null || !summary) return;
    const { pack } = getWorldContext();
    const state = pack.states?.[summary.stateId];
    if (!state?.i) {
      tip(t("messages.playerCharacterPanel.noStateLedgerCharacter"), false, "error");
      return;
    }
    const result = issuePublicDebtForRuler(state, playerCharacterId);
    if (result.ok)
      tip(
        t("messages.playerCharacterPanel.issuedPublicDebtInto", { paid: formatPrice(result.paid) }),
        false,
        "success"
      );
    else tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldIssueDebt"), false, "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleRepayDebt = () => {
    if (playerCharacterId === null || !summary) return;
    const { pack } = getWorldContext();
    const state = pack.states?.[summary.stateId];
    if (!state?.i) {
      tip(t("messages.playerCharacterPanel.noStateLedgerCharacter"), false, "error");
      return;
    }
    const result = repayPublicDebtForRuler(state, playerCharacterId);
    if (result.ok)
      tip(t("messages.playerCharacterPanel.repaidPublicDebt", { paid: formatPrice(result.paid) }), false, "success");
    else tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldRepayDebt"), false, "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleNegotiateRate = (direction: 1 | -1) => {
    if (playerCharacterId === null || !summary) return;
    const { pack } = getWorldContext();
    const state = pack.states?.[summary.stateId];
    if (!state?.i) {
      tip(t("messages.playerCharacterPanel.noStateLedgerCharacter"), false, "error");
      return;
    }
    const result = negotiateDebtRateForRuler(state, playerCharacterId, direction);
    if (result.ok && result.rate != null) {
      tip(
        direction < 0
          ? t("messages.playerCharacterPanel.negotiatedCheaperCreditCycle", { value: (result.rate * 100).toFixed(2) })
          : t("messages.playerCharacterPanel.acceptedHarsherTermsCycle", { value: (result.rate * 100).toFixed(2) }),
        false,
        "success"
      );
    } else {
      tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldRenegotiate"), false, "error");
    }
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleOpenDebtNegotiation = () => {
    openDialog("debtNegotiation");
  };

  const handleOpenCouncilLog = () => {
    openDialog("councilSession");
  };

  const handleOpenDomainPoll = () => {
    openDialog("domainPollDetail");
  };

  const handleIssueForeignDebt = () => {
    if (playerCharacterId === null || !summary) return;
    const { pack } = getWorldContext();
    const state = pack.states?.[summary.stateId];
    if (!state?.i) {
      tip(t("messages.playerCharacterPanel.noStateLedgerCharacter"), false, "error");
      return;
    }
    const result = issueForeignDebtForRuler(state, playerCharacterId);
    if (result.ok) {
      tip(
        t("messages.playerCharacterPanel.borrowedFrom", {
          paid: formatPrice(result.paid),
          creditor: result.creditorName || t("messages.playerCharacterPanel.foreignCreditor")
        }),
        false,
        "success"
      );
    } else {
      tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldIssueForeignDebt"), false, "error");
    }
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleCycleWorksTarget = () => {
    if (playerCharacterId === null) return;
    const result = cycleDomainWorksTargetForLord(playerCharacterId);
    if (result.ok && result.target)
      tip(
        t("messages.playerCharacterPanel.domainWorksTarget", {
          target: t(`extensions.playerCharacterPanel.worksTargets.${result.target}`)
        }),
        false,
        "success"
      );
    else
      tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldChangeWorksTarget"), false, "error");
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  const handleFundWorks = () => {
    if (playerCharacterId === null) return;
    const result = fundDomainWorksForLord(playerCharacterId, 5);
    if (result.ok) {
      if (result.completed) {
        tip(
          t("messages.playerCharacterPanel.worksCompletedBuilt", {
            target: result.target
              ? t(`extensions.playerCharacterPanel.worksTargets.${result.target}`)
              : t("messages.playerCharacterPanel.structure")
          }),
          false,
          "success"
        );
      } else {
        tip(
          t("messages.playerCharacterPanel.fundedWorksProgress100", {
            paid: formatPrice(result.paid),
            value: result.progress ?? 0
          }),
          false,
          "success"
        );
      }
    } else {
      tip(translateActionResult(result) || t("messages.playerCharacterPanel.couldFundWorks"), false, "error");
    }
    usePlayerCharacterState.getState().bumpRefreshToken();
  };

  // Seat-domain finances (`domainFiscalPolicy` / `domainLevyRate` / domain works) live in the
  // Domain Governance section so every lord-of-a-seat control sits in one place.
  const domainFiscalControls =
    summary && fiscal && getApi().isExtensionEnabled(ECONOMY_EXTENSION_ID) ? (
      <>
        <button
          type="button"
          className="pcp-action"
          data-tip={
            fiscal.canSpendDomain
              ? t("extensions.playerCharacterPanel.spendUpSpDomain", { cap: DOMAIN_SPEND_ACTION_CAP })
              : t("extensions.playerCharacterPanel.noProvincialDomainSeat")
          }
          disabled={!fiscal.canSpendDomain}
          onClick={handleSpendDomain}
        >
          {t("extensions.playerCharacterPanel.spendDomain")}
        </button>
        <button
          type="button"
          className="pcp-action"
          data-tip={
            fiscal.canRemitDomainToState
              ? t("extensions.playerCharacterPanel.remitUpSpDomain", { cap: DOMAIN_REMIT_ACTION_CAP })
              : t("extensions.playerCharacterPanel.noProvincialDomainSeat")
          }
          disabled={!fiscal.canRemitDomainToState}
          onClick={handleRemitDomain}
        >
          {t("extensions.playerCharacterPanel.remitDomain")}
        </button>
        <button
          type="button"
          className="pcp-action"
          data-tip={
            fiscal.canSetDomainPolicy
              ? t("extensions.playerCharacterPanel.cycleDomainPolicyNow", {
                  value: t(`extensions.playerCharacterPanel.domainPolicies.${fiscal.domainFiscalPolicy ?? "balanced"}`)
                })
              : t("extensions.playerCharacterPanel.noProvincialDomainSeat2")
          }
          disabled={!fiscal.canSetDomainPolicy}
          onClick={handleCycleDomainPolicy}
        >
          {t("extensions.playerCharacterPanel.domain")}{" "}
          {fiscal.domainFiscalPolicy
            ? t(`extensions.playerCharacterPanel.domainPolicies.${fiscal.domainFiscalPolicy}`)
            : "—"}
        </button>
        <button
          type="button"
          className="pcp-action"
          data-tip={
            fiscal.canSetDomainPolicy
              ? t("extensions.playerCharacterPanel.raiseDomainLevyNow", { value: fiscal.domainLevyRate ?? 1 })
              : t("extensions.playerCharacterPanel.noProvincialDomainSeat2")
          }
          disabled={!fiscal.canSetDomainPolicy}
          onClick={() => handleDomainLevy(1)}
        >
          {t("extensions.playerCharacterPanel.levy")}
        </button>
        <button
          type="button"
          className="pcp-action"
          data-tip={
            fiscal.canSetDomainPolicy
              ? t("extensions.playerCharacterPanel.lowerDomainLevyNow", { value: fiscal.domainLevyRate ?? 1 })
              : t("extensions.playerCharacterPanel.noProvincialDomainSeat2")
          }
          disabled={!fiscal.canSetDomainPolicy}
          onClick={() => handleDomainLevy(-1)}
        >
          {t("extensions.playerCharacterPanel.levy2")}
        </button>
        <button
          type="button"
          className="pcp-action"
          data-tip={t("extensions.playerCharacterPanel.openDomainPollDetail")}
          onClick={handleOpenDomainPoll}
        >
          {t("extensions.playerCharacterPanel.domainPoll")}
        </button>
        <button
          type="button"
          className="pcp-action"
          data-tip={
            fiscal.canSetDomainPolicy
              ? t("extensions.playerCharacterPanel.cycleConstructionTargetNow", {
                  value: t(`extensions.playerCharacterPanel.worksTargets.${fiscal.domainWorksTarget ?? "walls"}`)
                })
              : t("extensions.playerCharacterPanel.noProvincialDomainSeat2")
          }
          disabled={!fiscal.canSetDomainPolicy}
          onClick={handleCycleWorksTarget}
        >
          {t("extensions.playerCharacterPanel.works")}{" "}
          {fiscal.domainWorksTarget
            ? t(`extensions.playerCharacterPanel.worksTargets.${fiscal.domainWorksTarget}`)
            : "—"}
        </button>
        <button
          type="button"
          className="pcp-action"
          data-tip={
            fiscal.canFundDomainWorks
              ? t("extensions.playerCharacterPanel.fundDomainWorksL3b", { value: fiscal.domainWorksProgress ?? 0 })
              : t("extensions.playerCharacterPanel.noDomainCashFund")
          }
          disabled={!fiscal.canFundDomainWorks}
          onClick={handleFundWorks}
        >
          {t("extensions.playerCharacterPanel.fundWorks")}
        </button>
      </>
    ) : null;

  return (
    <Dialog
      isOpen
      title={t("extensions.playerCharacterPanel.playerCharacter")}
      showCloseAllDialogsButton={false}
      className="player-character-panel"
    >
      {!summary ? (
        <div className="pcp-empty">{t("extensions.playerCharacterPanel.noRulingCharacterAvailable")}</div>
      ) : (
        <div className="pcp-content">
          <div className="pcp-name-row">
            <h2 className="pcp-name">{summary.name}</h2>
            <button
              type="button"
              className="icon-cw"
              data-tip={t("extensions.playerCharacterPanel.selectDifferentRandomCharacter")}
              aria-label={t("extensions.playerCharacterPanel.selectDifferentRandomCharacter")}
              onClick={handleReroll}
            />
          </div>
          <dl className="pcp-fields">
            <dt>{t("extensions.playerCharacterPanel.personal")}</dt>
            <dd title={t("extensions.playerCharacterPanel.l0PersonalWealthCharacter")}>
              {formatPrice(summary.wealth)}
            </dd>
            <dt>{t("extensions.playerCharacterPanel.publicTreasury")}</dt>
            <dd
              title={
                summary.isLandedRuler
                  ? t("extensions.playerCharacterPanel.l2StateTreasuryInstitutional")
                  : t("extensions.playerCharacterPanel.l2StateTreasuryCharacter")
              }
            >
              {formatPrice(summary.publicTreasury)}
            </dd>
            <dt>{t("extensions.playerCharacterPanel.householdPurse")}</dt>
            <dd
              title={
                summary.isLandedRuler
                  ? t("extensions.playerCharacterPanel.l1CrownHouseholdPurse")
                  : t("extensions.playerCharacterPanel.l1CrownHouseholdPurse2")
              }
            >
              {formatPrice(summary.householdPurse)}
            </dd>
            {summary.domainTreasury !== null ? (
              <>
                <dt>{t("extensions.playerCharacterPanel.domainTreasury")}</dt>
                <dd title={t("extensions.playerCharacterPanel.l3bBurgTreasuryLord")}>
                  {formatPrice(summary.domainTreasury)}
                </dd>
              </>
            ) : null}
            {fiscal ? (
              <>
                <dt>{t("extensions.playerCharacterPanel.spendable")}</dt>
                <dd
                  title={[
                    t("extensions.playerCharacterPanel.status.spendPersonal", {
                      amount: formatPrice(fiscal.spendableBreakdown.personal)
                    }),
                    t("extensions.playerCharacterPanel.status.spendHousehold", {
                      amount: formatPrice(fiscal.spendableBreakdown.household)
                    }),
                    t("extensions.playerCharacterPanel.status.spendPublic", {
                      amount: formatPrice(fiscal.spendableBreakdown.public)
                    }),
                    t("extensions.playerCharacterPanel.status.spendDomain", {
                      amount: formatPrice(fiscal.spendableBreakdown.domain)
                    }),
                    ...fiscal.notes
                  ].join(" · ")}
                >
                  {formatPrice(fiscal.spendableAsRuler)}
                  <span className="dim" style={{ marginLeft: "0.35em", fontSize: "0.9em" }}>
                    ({getStateFormLabel(fiscal.form)})
                  </span>
                </dd>
              </>
            ) : null}
            <dt>{t("extensions.playerCharacterPanel.location")}</dt>
            <dd
              className="pcp-location"
              title={summary.location?.label ?? t("extensions.playerCharacterPanel.unknown")}
            >
              {summary.location ? (
                <>
                  <span
                    data-tip={t("extensions.playerCharacterPanel.clickZoomIntoView")}
                    className="icon-dot-circled pointer"
                    onClick={handleZoomToLocation}
                  />
                  <span className="pcp-location-label">{summary.location.label}</span>
                </>
              ) : (
                t("extensions.playerCharacterPanel.unknown")
              )}
            </dd>
            {pendingLabel ? (
              <>
                <dt>{t("extensions.playerCharacterPanel.travel")}</dt>
                <dd title={pendingLabel}>{pendingLabel}</dd>
              </>
            ) : null}
            <dt>{t("extensions.playerCharacterPanel.title")}</dt>
            <dd title={summary.title}>{summary.title}</dd>
            <dt>{t("extensions.playerCharacterPanel.state")}</dt>
            <dd title={summary.stateName}>{summary.stateName}</dd>
            <dt>{t("extensions.playerCharacterPanel.organization")}</dt>
            <dd title={summary.organization}>{summary.organization}</dd>
            <dt>{t("extensions.playerCharacterPanel.work")}</dt>
            <dd title={workTip}>{workLabel}</dd>
            {readiness ? (
              <>
                <dt>{t("extensions.playerCharacterPanel.readiness")}</dt>
                <dd
                  title={[readiness.summaryLine, ...readiness.readinessTips].join("\n")}
                  data-tip={[readiness.summaryLine, ...readiness.readinessTips].join(" · ")}
                >
                  {readiness.summaryLine}
                </dd>
              </>
            ) : null}
          </dl>
        </div>
      )}

      {/* Information / inspection — not world actions. */}
      <div
        className="pcp-actions"
        role="toolbar"
        aria-label={t("extensions.playerCharacterPanel.playerCharacterInformation")}
      >
        <button
          type="button"
          className="pcp-action"
          data-tip={t("extensions.playerCharacterPanel.openCharacterDetails")}
          disabled={!summary}
          onClick={handleOpenDetails}
        >
          {t("extensions.playerCharacterPanel.characterDetails")}
        </button>
        <button
          type="button"
          className="pcp-action"
          data-tip={t("extensions.playerCharacterPanel.openLoadoutTabEquip")}
          disabled={!summary}
          onClick={handlePrepare}
        >
          {t("extensions.playerCharacterPanel.prepare")}
        </button>
        <select
          className="pcp-action"
          aria-label={t("extensions.playerCharacterPanel.applyAdventurerPrepTemplate")}
          data-tip={t("extensions.playerCharacterPanel.rearrangeCharacterSKit")}
          disabled={!summary}
          defaultValue=""
          onChange={event => {
            const id = event.target.value as PrepTemplateId | "";
            event.target.value = "";
            if (id) handleApplyPrepTemplate(id);
          }}
        >
          <option value="" disabled>
            {t("extensions.playerCharacterPanel.prepKit")}
          </option>
          {PREP_TEMPLATES.map(t => (
            <option key={t.id} value={t.id} title={t.description}>
              {t.label}
            </option>
          ))}
        </select>
      </div>

      {/* Multi-ledger PR-4: first form-gated spend hooks */}
      {summary && fiscal && getApi().isExtensionEnabled(ECONOMY_EXTENSION_ID) ? (
        <div
          className="pcp-actions pcp-actions-fiscal"
          role="toolbar"
          aria-label={t("extensions.playerCharacterPanel.fiscalAuthorityActions")}
        >
          <button
            type="button"
            className="pcp-action"
            data-tip={
              fiscal.canDrawHouseholdToPersonal
                ? t("extensions.playerCharacterPanel.drawUpSpCrown", { cap: HOUSEHOLD_DRAW_ACTION_CAP })
                : fiscal.notes.join(" ")
            }
            disabled={!fiscal.canDrawHouseholdToPersonal || fiscal.householdPurse <= 0 || !summary.isLandedRuler}
            onClick={handleDrawHousehold}
          >
            {t("extensions.playerCharacterPanel.drawHousehold")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={
              fiscal.canSpendPublicDirectly
                ? t("extensions.playerCharacterPanel.seizeUpSpPublic", { cap: PUBLIC_SEIZE_ACTION_CAP })
                : t("extensions.playerCharacterPanel.thisPolityDoesNot")
            }
            disabled={!fiscal.canSpendPublicDirectly || fiscal.publicTreasury <= 0 || !summary.isLandedRuler}
            onClick={handleSeizePublic}
          >
            {t("extensions.playerCharacterPanel.seizePublic")}
          </button>
          <button
            type="button"
            className={`pcp-action${fiscal.warFooting ? " pcp-action-active" : ""}`}
            data-tip={
              fiscal.canToggleWarFooting
                ? fiscal.warFooting
                  ? t("extensions.playerCharacterPanel.disableWarFootingRestore")
                  : t("extensions.playerCharacterPanel.enableWarFootingReweights")
                : t("extensions.playerCharacterPanel.onlyLivingRulerMay")
            }
            disabled={!fiscal.canToggleWarFooting}
            aria-pressed={fiscal.warFooting}
            onClick={handleToggleWarFooting}
          >
            {fiscal.warFooting
              ? t("extensions.playerCharacterPanel.warFooting")
              : t("extensions.playerCharacterPanel.warFooting2")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={
              fiscal.canIssuePublicDebt
                ? t("extensions.playerCharacterPanel.borrowCreditPoolInto", {
                    price: formatPrice(fiscal.creditPoolBalance),
                    support: fiscal.councilSupport
                  })
                : t("extensions.playerCharacterPanel.cannotIssueDebtNeed")
            }
            disabled={!fiscal.canIssuePublicDebt}
            onClick={handleIssueDebt}
          >
            {t("extensions.playerCharacterPanel.issueDebt")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={
              fiscal.canRepayPublicDebt
                ? t("extensions.playerCharacterPanel.repayPublicDebtL2", { price: formatPrice(fiscal.publicDebt) })
                : t("extensions.playerCharacterPanel.noDebtRepayEmpty")
            }
            disabled={!fiscal.canRepayPublicDebt}
            onClick={handleRepayDebt}
          >
            {t("extensions.playerCharacterPanel.repayDebt")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={
              fiscal.canNegotiateDebtRate
                ? t("extensions.playerCharacterPanel.pressCheaperCreditCosts", {
                    lender: fiscal.primaryMoneylenderName
                  })
                : fiscal.debtInDefault
                  ? t("extensions.playerCharacterPanel.cannotRenegotiateWhileDefault")
                  : t("extensions.playerCharacterPanel.onlyLivingRulerMay2")
            }
            disabled={!fiscal.canNegotiateDebtRate}
            onClick={() => handleNegotiateRate(-1)}
          >
            {t("extensions.playerCharacterPanel.rate")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={
              fiscal.canNegotiateDebtRate
                ? t("extensions.playerCharacterPanel.acceptHarsherCreditTerms")
                : t("extensions.playerCharacterPanel.onlyLivingRulerMay2")
            }
            disabled={!fiscal.canNegotiateDebtRate}
            onClick={() => handleNegotiateRate(1)}
          >
            {t("extensions.playerCharacterPanel.rate2")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={
              fiscal.canNegotiateDebtRate || fiscal.publicDebt > 0 || fiscal.creditPoolBalance > 0
                ? t("extensions.playerCharacterPanel.openDebtNegotiation", { lender: fiscal.primaryMoneylenderName })
                : t("extensions.playerCharacterPanel.openDebtNegotiationDialog")
            }
            onClick={handleOpenDebtNegotiation}
          >
            {t("extensions.playerCharacterPanel.terms")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={
              fiscal.canIssueForeignDebt
                ? t("extensions.playerCharacterPanel.borrowAllyFriendlyForeign", {
                    price: formatPrice(fiscal.foreignDebt)
                  })
                : t("extensions.playerCharacterPanel.cannotIssueForeignDebt")
            }
            disabled={!fiscal.canIssueForeignDebt}
            onClick={handleIssueForeignDebt}
          >
            {t("extensions.playerCharacterPanel.foreignDebt")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={
              fiscal.councilSessionNumber
                ? t("extensions.playerCharacterPanel.openCouncilLogSessions", { count: fiscal.councilSessionNumber })
                : t("extensions.playerCharacterPanel.openCouncilLog")
            }
            onClick={handleOpenCouncilLog}
          >
            {t("extensions.playerCharacterPanel.councilLog")}
          </button>
        </div>
      ) : null}

      {summary && playerCharacterId !== null ? (
        <DomainGovernanceSection
          playerCharacterId={playerCharacterId}
          refreshToken={refreshToken}
          fiscalControls={domainFiscalControls}
        />
      ) : null}

      {/* World actions (travel, future diplomacy / military). SVG map mode only for Move. */}
      {showMoveAction ? (
        <div
          className="pcp-actions pcp-actions-world"
          role="toolbar"
          aria-label={t("extensions.playerCharacterPanel.playerCharacterActions")}
        >
          <button
            type="button"
            className={`pcp-action${isMoveMode ? " pcp-action-active" : ""}`}
            data-tip={
              isMoveMode
                ? t("extensions.playerCharacterPanel.cancelDestinationSelection")
                : pendingTravel
                  ? t("extensions.playerCharacterPanel.travelAlreadyProgress")
                  : workStatus?.cullContract
                    ? t("extensions.playerCharacterPanel.cannotTravelWhileActive")
                    : t("extensions.playerCharacterPanel.selectDestinationBurgMap")
            }
            disabled={!canMove && !isMoveMode}
            aria-pressed={isMoveMode}
            onClick={handleToggleMove}
          >
            {isMoveMode ? t("extensions.playerCharacterPanel.cancelMove") : t("extensions.playerCharacterPanel.move")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.buySellGoodsAvailable")}
            disabled={!canTrade}
            onClick={handleTrade}
          >
            {t("extensions.playerCharacterPanel.trade")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.buySinglePiecesRecorded")}
            disabled={!canTrade}
            onClick={handleOutfitter}
          >
            {t("extensions.playerCharacterPanel.outfitter")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.applyConstructionJobBurg")}
            disabled={!canApplyConstruction}
            onClick={handleApplyConstruction}
          >
            {t("extensions.playerCharacterPanel.applyConstruction")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.withdrawPendingConstructionApplication")}
            disabled={!canCancelApplication}
            onClick={handleCancelApplication}
          >
            {t("extensions.playerCharacterPanel.cancelApplication")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.leaveConstructionWorkBurg")}
            disabled={!canResignConstruction}
            onClick={handleResignConstruction}
          >
            {t("extensions.playerCharacterPanel.resignConstruction")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={
              workStatus?.openCullPosts?.[0]
                ? t("extensions.playerCharacterPanel.applyTopHuntPest", {
                    days: CULL_PLAYER_HIRE_LAG_DAYS,
                    pestNote:
                      workStatus.openCullPosts[0].target.kind === "pest" ||
                      workStatus.openCullPosts[0].target.kind === "biomePredator"
                        ? ` ${t("extensions.playerCharacterPanel.pestHuntTip")}`
                        : "",
                    advisory: huntUndergearedAdvisory ? ` ${huntUndergearedAdvisory}` : ""
                  })
                : t("extensions.playerCharacterPanel.applyHuntPestControl")
            }
            disabled={!canApplyCull}
            onClick={handleApplyCull}
          >
            {t("extensions.playerCharacterPanel.applyHunt")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.withdrawPendingHuntApplication")}
            disabled={!canCancelCullApplication}
            onClick={handleCancelCullApplication}
          >
            {t("extensions.playerCharacterPanel.cancelHuntApp")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.resignActiveHuntMission")}
            disabled={!canResignCull}
            onClick={handleResignCull}
          >
            {t("extensions.playerCharacterPanel.resignHunt")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={
              workStatus?.openEscortPosts?.[0]
                ? t("extensions.playerCharacterPanel.applyTopEscortContract", {
                    days: ESCORT_PLAYER_HIRE_LAG_DAYS,
                    fee: workStatus.openEscortPosts[0].fee,
                    marketRate: workStatus.openEscortPosts[0].marketRate
                  })
                : t("extensions.playerCharacterPanel.applyEscortJobBurg")
            }
            disabled={!canApplyEscort}
            onClick={handleApplyEscort}
          >
            {t("extensions.playerCharacterPanel.applyEscort")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.withdrawPendingEscortApplication")}
            disabled={!canCancelEscortApplication}
            onClick={handleCancelEscortApplication}
          >
            {t("extensions.playerCharacterPanel.cancelEscortApp")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.resignActiveEscortMission")}
            disabled={!canResignEscort}
            onClick={handleResignEscort}
          >
            {t("extensions.playerCharacterPanel.resignEscort")}
          </button>
        </div>
      ) : (
        <div
          className="pcp-actions pcp-actions-world"
          role="toolbar"
          aria-label={t("extensions.playerCharacterPanel.playerCharacterWork")}
        >
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.buySellGoodsAvailable")}
            disabled={!canTrade}
            onClick={handleTrade}
          >
            {t("extensions.playerCharacterPanel.trade")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.buySinglePiecesRecorded")}
            disabled={!canTrade}
            onClick={handleOutfitter}
          >
            {t("extensions.playerCharacterPanel.outfitter")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.applyConstructionJobBurg")}
            disabled={!canApplyConstruction}
            onClick={handleApplyConstruction}
          >
            {t("extensions.playerCharacterPanel.applyConstruction")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.withdrawPendingConstructionApplication")}
            disabled={!canCancelApplication}
            onClick={handleCancelApplication}
          >
            {t("extensions.playerCharacterPanel.cancelApplication")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.leaveConstructionWorkBurg")}
            disabled={!canResignConstruction}
            onClick={handleResignConstruction}
          >
            {t("extensions.playerCharacterPanel.resignConstruction")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={
              workStatus?.openCullPosts?.[0]
                ? t("extensions.playerCharacterPanel.applyTopHuntPest", {
                    days: CULL_PLAYER_HIRE_LAG_DAYS,
                    pestNote:
                      workStatus.openCullPosts[0].target.kind === "pest" ||
                      workStatus.openCullPosts[0].target.kind === "biomePredator"
                        ? ` ${t("extensions.playerCharacterPanel.pestHuntTip")}`
                        : "",
                    advisory: huntUndergearedAdvisory ? ` ${huntUndergearedAdvisory}` : ""
                  })
                : t("extensions.playerCharacterPanel.applyHuntPestControl")
            }
            disabled={!canApplyCull}
            onClick={handleApplyCull}
          >
            {t("extensions.playerCharacterPanel.applyHunt")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.withdrawPendingHuntApplication")}
            disabled={!canCancelCullApplication}
            onClick={handleCancelCullApplication}
          >
            {t("extensions.playerCharacterPanel.cancelHuntApp")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.resignActiveHuntMission")}
            disabled={!canResignCull}
            onClick={handleResignCull}
          >
            {t("extensions.playerCharacterPanel.resignHunt")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={
              workStatus?.openEscortPosts?.[0]
                ? t("extensions.playerCharacterPanel.applyTopEscortContract", {
                    days: ESCORT_PLAYER_HIRE_LAG_DAYS,
                    fee: workStatus.openEscortPosts[0].fee,
                    marketRate: workStatus.openEscortPosts[0].marketRate
                  })
                : t("extensions.playerCharacterPanel.applyEscortJobBurg")
            }
            disabled={!canApplyEscort}
            onClick={handleApplyEscort}
          >
            {t("extensions.playerCharacterPanel.applyEscort")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.withdrawPendingEscortApplication")}
            disabled={!canCancelEscortApplication}
            onClick={handleCancelEscortApplication}
          >
            {t("extensions.playerCharacterPanel.cancelEscortApp")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.resignActiveEscortMission")}
            disabled={!canResignEscort}
            onClick={handleResignEscort}
          >
            {t("extensions.playerCharacterPanel.resignEscort")}
          </button>
        </div>
      )}

      {summary && getApi().isExtensionEnabled(ECONOMY_EXTENSION_ID) ? (
        <div
          className="pcp-actions pcp-actions-research"
          role="toolbar"
          aria-label={t("extensions.playerCharacterPanel.researchWork")}
        >
          <span className="pcp-research-status" title={researchStatusLabel}>
            {t("extensions.playerCharacterPanel.research")} {researchStatusLabel}
          </span>
          <select
            className="pcp-action"
            aria-label={t("extensions.playerCharacterPanel.researchJobRole")}
            data-tip={t("extensions.playerCharacterPanel.chooseWorkshopResearchEngineering")}
            value={researchRole}
            disabled={hasResearchCommitment}
            onChange={event => setResearchRole(event.target.value as ResearchAction)}
          >
            <option value="workshopResearcher">{t("extensions.playerCharacterPanel.workshop")}</option>
            <option value="mineLaborer">{t("extensions.playerCharacterPanel.mineLabor")}</option>
            <option value="trialMachinist">{t("extensions.playerCharacterPanel.trial")}</option>
            <option value="teach">{t("extensions.playerCharacterPanel.teach")}</option>
            <option value="copy">{t("extensions.playerCharacterPanel.copyNotes")}</option>
          </select>
          {researchRole === "teach" || researchRole === "copy" ? (
            <input
              className="pcp-action"
              aria-label={t("extensions.playerCharacterPanel.technologyIds")}
              data-tip={t("extensions.playerCharacterPanel.commaSeparatedTechnologyIds")}
              value={teachIds.join(",")}
              onChange={event => {
                const ids = event.target.value
                  .split(/[\s,]+/)
                  .map(id => id.trim())
                  .filter(Boolean);
                setTeachIds(ids.slice(0, researchRole === "copy" ? 1 : 3));
              }}
              // i18n-ignore: technology ids are typed as written
              placeholder={researchRole === "copy" ? "technologyId" : "id,id,id"}
            />
          ) : null}
          <button
            type="button"
            className="pcp-action"
            data-tip={
              researchRole === "workshopResearcher"
                ? t("extensions.playerCharacterPanel.applyWorkshopResearcherHere", {
                    days: RESEARCH_PLAYER_HIRE_LAG_DAYS
                  })
                : t("extensions.playerCharacterPanel.applyMineLaborHere", { days: RESEARCH_PLAYER_HIRE_LAG_DAYS })
            }
            disabled={!canApplyResearch}
            onClick={handleApplyResearch}
          >
            {t("common.apply")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.withdrawPendingResearchApplication")}
            disabled={!canCancelResearchApplication}
            onClick={handleCancelResearchApplication}
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.leaveResearchMineLabor")}
            disabled={!canResignResearch}
            onClick={handleResignResearch}
          >
            {t("extensions.playerCharacterPanel.resign")}
          </button>
        </div>
      ) : null}

      {summary && getApi().isExtensionEnabled(ECONOMY_EXTENSION_ID) ? (
        <div
          className="pcp-actions pcp-actions-patronage"
          role="toolbar"
          aria-label={t("extensions.playerCharacterPanel.researchPatronage")}
        >
          <span className="pcp-research-status">{t("extensions.playerCharacterPanel.patronage")}</span>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.pay16GoldToward")}
            disabled={!summary.location || pendingTravel != null}
            onClick={handleFundWorkshop}
          >
            {t("extensions.playerCharacterPanel.fund")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={t("extensions.playerCharacterPanel.hireOneExtraWorkshop")}
            disabled={!workStatus?.hasWorkshop || pendingTravel != null}
            onClick={handleHireResearchers}
          >
            {t("extensions.playerCharacterPanel.hire")}
          </button>
          <button
            type="button"
            className="pcp-action"
            data-tip={
              workStatus?.hasTrial
                ? t("extensions.playerCharacterPanel.reserveCoalToolsIron")
                : t("extensions.playerCharacterPanel.requiresSteamPumpTrial")
            }
            disabled={!workStatus?.hasTrial || pendingTravel != null}
            onClick={handleFuelTrial}
          >
            {t("extensions.playerCharacterPanel.fuel")}
          </button>
        </div>
      ) : null}
    </Dialog>
  );
};
