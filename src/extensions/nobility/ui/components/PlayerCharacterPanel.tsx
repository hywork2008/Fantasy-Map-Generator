import type React from "react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePlayerCharacterState } from "@/extensions/characters/store/playerCharacterState";
import { buildCharacterReadiness } from "@/extensions/economy/generators/characterReadiness";
import { getFiscalAuthorityView } from "@/extensions/economy/generators/fiscalAuthority";
import { targetDifficulty } from "@/extensions/economy/generators/threatCullCombat";
import { Dialog } from "@/extensions/hostUi";
import { buildPlayerCharacterSummary } from "@/extensions/nobility/controllers/playerCharacter";
import { getWorldContext } from "@/extensions/nobility/nobilityContext";
import { DomainGovernanceSection } from "./DomainGovernanceSection";
import { DomainFiscalControls } from "./playerCharacterPanel/DomainFiscalControls";
import { isEconomyEnabled } from "./playerCharacterPanel/economyCommand";
import { InformationToolbar } from "./playerCharacterPanel/InformationToolbar";
import { PatronageToolbar } from "./playerCharacterPanel/PatronageToolbar";
import type { ResearchAction } from "./playerCharacterPanel/ResearchToolbar";
import { ResearchToolbar } from "./playerCharacterPanel/ResearchToolbar";
import { StateFiscalToolbar } from "./playerCharacterPanel/StateFiscalToolbar";
import { SummaryFields } from "./playerCharacterPanel/SummaryFields";
import { usePanelRefresh } from "./playerCharacterPanel/usePanelRefresh";
import { WorldToolbar } from "./playerCharacterPanel/WorldToolbar";
import { isTiedUp, readWorkStatus } from "./playerCharacterPanel/workStatus";
import "./playerCharacterPanel.css";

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
  const pendingTravel = usePlayerCharacterState(state => state.pendingTravel);
  // Kept here: the research toolbar goes away while there is no character to show.
  const [researchRole, setResearchRole] = useState<ResearchAction>("workshopResearcher");
  const [technologyIds, setTechnologyIds] = useState<string[]>([]);
  usePanelRefresh(playerCharacterId);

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

  const burgId = summary?.location?.burgId;
  // refreshToken also refreshes job board / hire state read from economy slices.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see comment above
  const workStatus = useMemo(
    () => (playerCharacterId === null ? null : readWorkStatus(playerCharacterId, burgId)),
    [playerCharacterId, refreshToken, burgId]
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshToken / loadout events recompute readiness
  const readiness = useMemo(() => {
    if (playerCharacterId === null) return null;
    const { pack } = getWorldContext();
    const character = pack.characters?.find(c => c.i === playerCharacterId);
    if (!character) return null;
    const compareTarget = workStatus?.openCullPosts?.[0]?.target ?? workStatus?.cullContract?.target ?? null;
    return buildCharacterReadiness(character, { compareTarget });
  }, [playerCharacterId, refreshToken, workStatus?.openCullPosts, workStatus?.cullContract?.target]);

  const huntAdvisory = useMemo(() => {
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

  const pendingLabel =
    pendingTravel && pendingTravel.remainingDays > 0
      ? t("extensions.playerCharacterPanel.status.travelling", { days: pendingTravel.remainingDays })
      : null;

  const isInTown = Boolean(summary?.location);
  const economyEnabled = isEconomyEnabled();
  const isFree = isInTown && !pendingTravel && !isTiedUp(workStatus);
  const canTrade = isInTown && !pendingTravel && economyEnabled;
  // Panel-only: on active hunt/escort, block Move so the player does not leave mid-mission by accident.
  const canMove = isInTown && !pendingTravel && !workStatus?.cullContract && !workStatus?.escortContract;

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
        <SummaryFields
          summary={summary}
          fiscal={fiscal}
          pendingLabel={pendingLabel}
          workStatus={workStatus}
          readiness={readiness}
        />
      )}

      <InformationToolbar playerCharacterId={playerCharacterId} hasCharacter={Boolean(summary)} />

      {summary && fiscal && economyEnabled ? <StateFiscalToolbar summary={summary} fiscal={fiscal} /> : null}

      {summary ? (
        <DomainGovernanceSection
          playerCharacterId={summary.id}
          refreshToken={refreshToken}
          fiscalControls={
            fiscal && economyEnabled ? <DomainFiscalControls playerCharacterId={summary.id} fiscal={fiscal} /> : null
          }
        />
      ) : null}

      <WorldToolbar
        playerCharacterId={playerCharacterId}
        workStatus={workStatus}
        canTrade={canTrade}
        isFree={isFree}
        huntAdvisory={huntAdvisory}
        canMove={canMove}
      />

      {summary && economyEnabled ? (
        <>
          <ResearchToolbar
            playerCharacterId={summary.id}
            workStatus={workStatus}
            isFree={isFree}
            researchRole={researchRole}
            onRoleChange={setResearchRole}
            technologyIds={technologyIds}
            onTechnologyIdsChange={setTechnologyIds}
          />
          <PatronageToolbar
            playerCharacterId={summary.id}
            workStatus={workStatus}
            isInTown={isInTown}
            isTravelling={pendingTravel != null}
          />
        </>
      ) : null}
    </Dialog>
  );
};
