import type React from "react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePlayerCharacterState } from "@/extensions/characters/store/playerCharacterState";
import { tip } from "@/extensions/hostServices";
import { formatPrice } from "@/extensions/hostUtils";
import {
  DOMAIN_GOVERNANCE_EXECUTE_COMMAND,
  DOMAIN_GOVERNANCE_UPRISING_COMMAND,
  DOMAIN_WAR_FEUD_COMMAND,
  DOMAIN_WAR_FOREIGN_COMMAND
} from "@/extensions/nobility/holdings/domainCommands";
import {
  findAdjacentWarTargets,
  type LordForeignWarResult,
  previewLordWarAction,
  type StartDomainFeudResult
} from "@/extensions/nobility/holdings/domainFeuds";
import {
  type GovernanceActionOptions,
  type GovernanceActionResult,
  type GovernanceLaborMode,
  MILL_MULTURE_PRESETS,
  previewGovernanceAction
} from "@/extensions/nobility/holdings/governanceActions";
import type { UprisingResolutionResult } from "@/extensions/nobility/holdings/governanceRebellion";
import {
  createDefaultHoldingGovernanceState,
  FOREST_ACCESS_POLICIES,
  type ForestAccessPolicy,
  GOVERNANCE_ACTION_IDS,
  type GovernanceActionId,
  JUSTICE_POLICIES,
  type JusticePolicy
} from "@/extensions/nobility/holdings/governanceTypes";
import { getApi, getDomainFeuds, getHoldingGovernance, getHoldingsLedger } from "@/extensions/nobility/nobilityContext";
import type { DomainFeudMode, LordWarMode } from "@/extensions/nobility/types";

const NOBILITY_EXTENSION_ID = "nobility";

interface DomainGovernanceSectionProps {
  playerCharacterId: number;
  refreshToken: number;
  /** Seat-domain fiscal controls (`domainFiscalPolicy` / `domainLevyRate`), owned by the panel. */
  fiscalControls?: React.ReactNode;
}

const RENT_DELTA_STEPS = [-0.08, -0.04, 0, 0.04, 0.08, 0.12] as const;

export const DomainGovernanceSection: React.FC<DomainGovernanceSectionProps> = ({
  playerCharacterId,
  refreshToken,
  fiscalControls
}) => {
  const { t } = useTranslation();
  const [selectedHoldingId, setSelectedHoldingId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<"governance" | "war" | "fiscal">("governance");
  const [actionId, setActionId] = useState<GovernanceActionId>("build_levee");
  const [laborMode, setLaborMode] = useState<GovernanceLaborMode>("paid");
  const [requestCoHolder, setRequestCoHolder] = useState<boolean>(true);
  const [granaryMode, setGranaryMode] = useState<"stockpile" | "release">("stockpile");
  const [autonomyCharter, setAutonomyCharter] = useState<boolean>(false);
  const [millMulture, setMillMulture] = useState<number>(MILL_MULTURE_PRESETS.customary);
  const [rentDelta, setRentDelta] = useState<number>(0);
  const [remission, setRemission] = useState<boolean>(false);
  const [burdenCorvee, setBurdenCorvee] = useState<0 | 1 | 2 | 3 | 4>(2);
  const [forestPolicy, setForestPolicy] = useState<ForestAccessPolicy>("customary");
  const [justicePolicy, setJusticePolicy] = useState<JusticePolicy>("standard");

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshToken triggers live ledger re-read
  const holdings = useMemo(() => {
    return getHoldingsLedger().filter(
      h => h.retiredYear === undefined && h.holderKind !== "crown" && h.holderCharacterId === playerCharacterId
    );
  }, [playerCharacterId, refreshToken]);

  const activeHolding = useMemo(() => {
    if (!holdings.length) return null;
    if (selectedHoldingId !== null) {
      const match = holdings.find(h => h.id === selectedHoldingId);
      if (match) return match;
    }
    return holdings[0];
  }, [holdings, selectedHoldingId]);

  const actionOptions = useMemo<GovernanceActionOptions>(
    () => ({
      laborMode,
      requestCoHolderContribution: requestCoHolder,
      granaryMode,
      autonomyCharter,
      millMultureOverride: millMulture,
      customaryRentDelta: rentDelta,
      remission,
      burdenCorvee,
      forestAccessPolicy: forestPolicy,
      justicePolicy
    }),
    [
      laborMode,
      requestCoHolder,
      granaryMode,
      autonomyCharter,
      millMulture,
      rentDelta,
      remission,
      burdenCorvee,
      forestPolicy,
      justicePolicy
    ]
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshToken forces live governance state re-read
  const gov = useMemo(() => {
    if (!activeHolding) return null;
    // Read only: rendering must not create the holding's governance record.
    return getHoldingGovernance(activeHolding.id) ?? createDefaultHoldingGovernanceState(activeHolding.id);
  }, [activeHolding, refreshToken]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshToken forces live preview re-read
  const preview = useMemo(() => {
    if (!activeHolding) return null;
    return previewGovernanceAction(activeHolding.id, actionId, actionOptions);
  }, [activeHolding, actionId, actionOptions, refreshToken]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshToken forces live adjacency/feud re-read
  const warTargets = useMemo(() => {
    if (!activeHolding) return { foreign: [], domestic: [] };
    return findAdjacentWarTargets(activeHolding.id);
  }, [activeHolding, refreshToken]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshToken forces live feud re-read
  const activeFeuds = useMemo(() => {
    if (!activeHolding) return [];
    return getDomainFeuds().filter(
      f =>
        f.resolvedYear === undefined &&
        (f.attackerHoldingId === activeHolding.id || f.defenderHoldingId === activeHolding.id)
    );
  }, [activeHolding, refreshToken]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshToken forces live legality re-read
  const foreignLegality = useMemo(() => {
    if (!activeHolding) return null;
    return {
      formal: previewLordWarAction(activeHolding.id, "declare_foreign_war"),
      raid: previewLordWarAction(activeHolding.id, "launch_border_raid"),
      invasion: previewLordWarAction(activeHolding.id, "launch_undeclared_invasion")
    };
  }, [activeHolding, refreshToken]);

  if (!activeHolding || !gov) {
    // A province lord without a feudal holding still manages the seat's finances here.
    if (!fiscalControls) return null;
    return (
      <section className="pcp-domain-governance" aria-label={t("extensions.domainGovernance.title")}>
        <div className="pcp-dg-header">
          <strong>{t("extensions.domainGovernance.fiscalTab")}</strong>
        </div>
        <div className="pcp-actions pcp-actions-fiscal" role="toolbar">
          {fiscalControls}
        </div>
      </section>
    );
  }

  /**
   * Runs a domain command through the extension command seam, like the panel's other actions, so
   * the change is committed, saved and redrawn. Returns null when the command was refused.
   */
  const dispatchDomain = <T,>(name: string, payload: Record<string, unknown>): T | null => {
    try {
      const commit = getApi().dispatchExtensionCommand({
        extensionId: NOBILITY_EXTENSION_ID,
        name,
        payload: { characterId: playerCharacterId, holdingId: activeHolding.id, ...payload }
      });
      return (commit?.result as T | undefined) ?? null;
    } catch (error) {
      tip(
        t("extensions.domainGovernance.blocked", { reason: error instanceof Error ? error.message : String(error) }),
        false,
        "error"
      );
      return null;
    } finally {
      usePlayerCharacterState.getState().bumpRefreshToken();
    }
  };

  const handleExecute = () => {
    const result = dispatchDomain<GovernanceActionResult>(DOMAIN_GOVERNANCE_EXECUTE_COMMAND, {
      actionId,
      options: actionOptions
    });
    if (!result) return;
    if (result.ok) {
      tip(
        t("extensions.domainGovernance.executed", {
          action: t(`extensions.domainGovernance.actions.${actionId}`),
          spent: formatPrice(result.spent)
        }),
        false,
        "success"
      );
    } else {
      tip(
        t("extensions.domainGovernance.blocked", {
          reason: preview?.reason ? t(`extensions.domainGovernance.reasons.${preview.reason}`) : result.message
        }),
        false,
        "error"
      );
    }
  };

  const handleSuppressUprising = () => {
    const result = dispatchDomain<UprisingResolutionResult>(DOMAIN_GOVERNANCE_UPRISING_COMMAND, {
      route: "suppress"
    });
    if (!result) return;
    if (result.ok) {
      tip(t("extensions.domainGovernance.uprisingSuppressed"), false, "success");
    } else {
      tip(result.message, false, "error");
    }
  };

  const handleConcedeUprising = () => {
    const result = dispatchDomain<UprisingResolutionResult>(DOMAIN_GOVERNANCE_UPRISING_COMMAND, {
      route: "concede"
    });
    if (!result) return;
    if (result.ok) {
      tip(
        t("extensions.domainGovernance.uprisingConceded", {
          reparations: formatPrice(result.reparationsPaid ?? 0)
        }),
        false,
        "success"
      );
    } else {
      tip(result.message, false, "error");
    }
  };

  const handleForeignWar = (targetStateId: number, mode: LordWarMode, targetHoldingId?: number) => {
    const result = dispatchDomain<LordForeignWarResult>(DOMAIN_WAR_FOREIGN_COMMAND, {
      targetStateId,
      mode,
      targetHoldingId
    });
    if (!result) return;
    if (result.ok) {
      tip(
        t("extensions.domainGovernance.war.foreignStarted", {
          mode: t(`extensions.domainGovernance.war.modes.${mode}`),
          notice: result.noticeDays
        }),
        false,
        result.institutionalViolation ? "warn" : "success"
      );
    } else {
      tip(t("extensions.domainGovernance.blocked", { reason: result.reason ?? "" }), false, "error");
    }
  };

  const handleDomesticFeud = (targetHoldingId: number, mode: DomainFeudMode) => {
    const result = dispatchDomain<StartDomainFeudResult>(DOMAIN_WAR_FEUD_COMMAND, { targetHoldingId, mode });
    if (!result) return;
    if (result.ok) {
      tip(
        t("extensions.domainGovernance.war.feudStarted", {
          mode: t(`extensions.domainGovernance.war.modes.${mode}`),
          notice: result.feud?.noticeRemainingDays ?? 0
        }),
        false,
        result.feud?.legalStatus === "violation" ? "warn" : "success"
      );
    } else {
      tip(t("extensions.domainGovernance.blocked", { reason: result.reason ?? "" }), false, "error");
    }
  };

  const formatDelta = (value: number) => (value > 0 ? `+${value}` : `${value}`);

  return (
    <section className="pcp-domain-governance" aria-label={t("extensions.domainGovernance.title")}>
      <div className="pcp-dg-header">
        <strong>{t("extensions.domainGovernance.title")}</strong>
        {holdings.length > 1 ? (
          <select
            className="pcp-dg-select"
            aria-label={t("extensions.domainGovernance.selectHolding")}
            value={activeHolding.id}
            onChange={event => setSelectedHoldingId(Number(event.target.value))}
          >
            {holdings.map(h => (
              <option key={h.id} value={h.id}>
                {h.seatName || `#${h.id}`}
              </option>
            ))}
          </select>
        ) : (
          <span className="pcp-dg-seat">{activeHolding.seatName || `#${activeHolding.id}`}</span>
        )}
      </div>

      <div className="pcp-dg-controls">
        <button
          type="button"
          className={`pcp-action${activeTab === "governance" ? " pcp-action-active" : ""}`}
          onClick={() => setActiveTab("governance")}
        >
          {t("extensions.domainGovernance.title")}
        </button>
        <button
          type="button"
          className={`pcp-action${activeTab === "war" ? " pcp-action-active" : ""}`}
          onClick={() => setActiveTab("war")}
        >
          {t("extensions.domainGovernance.war.tabTitle")}
        </button>
        {fiscalControls ? (
          <button
            type="button"
            className={`pcp-action${activeTab === "fiscal" ? " pcp-action-active" : ""}`}
            onClick={() => setActiveTab("fiscal")}
          >
            {t("extensions.domainGovernance.fiscalTab")}
          </button>
        ) : null}
      </div>

      {activeTab === "fiscal" && fiscalControls ? (
        <div className="pcp-actions pcp-actions-fiscal" role="toolbar">
          {fiscalControls}
        </div>
      ) : activeTab === "war" ? (
        <div className="pcp-dg-projects">
          {warTargets.foreign.length > 0 ? (
            <>
              <strong>{t("extensions.domainGovernance.war.foreignNeighbors")}</strong>
              {warTargets.foreign.map(target => (
                <div key={target.stateId} className="pcp-dg-project-row">
                  <span>
                    {target.stateName} ({target.relation})
                  </span>
                  <div className="pcp-dg-controls">
                    <button
                      type="button"
                      className="pcp-action"
                      title={
                        foreignLegality?.formal?.legality.institutionalViolation
                          ? t("extensions.domainGovernance.war.violationWarning")
                          : undefined
                      }
                      onClick={() => handleForeignWar(target.stateId, "formal", target.counterpartHoldingIds[0])}
                    >
                      {t("extensions.domainGovernance.war.modes.formal")}
                      {foreignLegality?.formal?.legality.noticeDays
                        ? ` (${foreignLegality.formal.legality.noticeDays}d)`
                        : ""}
                    </button>
                    <button
                      type="button"
                      className="pcp-action"
                      onClick={() => handleForeignWar(target.stateId, "border_raid", target.counterpartHoldingIds[0])}
                    >
                      {t("extensions.domainGovernance.war.modes.border_raid")}
                    </button>
                    <button
                      type="button"
                      className="pcp-action"
                      title={t("extensions.domainGovernance.war.violationWarning")}
                      onClick={() =>
                        handleForeignWar(target.stateId, "undeclared_invasion", target.counterpartHoldingIds[0])
                      }
                    >
                      {t("extensions.domainGovernance.war.modes.undeclared_invasion")}
                    </button>
                  </div>
                </div>
              ))}
            </>
          ) : null}

          {warTargets.domestic.length > 0 ? (
            <>
              <strong>{t("extensions.domainGovernance.war.domesticNeighbors")}</strong>
              {warTargets.domestic.map(target => {
                const feudLegality = previewLordWarAction(activeHolding.id, "declare_domestic_feud", {
                  targetHoldingId: target.holdingId
                });
                return (
                  <div key={target.holdingId} className="pcp-dg-project-row">
                    <span>
                      {target.seatName}
                      {target.isOutlawed ? ` [${t("extensions.domainGovernance.war.outlawedBadge")}]` : ""}
                    </span>
                    <div className="pcp-dg-controls">
                      <button
                        type="button"
                        className="pcp-action"
                        title={
                          feudLegality?.legality.institutionalViolation
                            ? t("extensions.domainGovernance.war.violationWarning")
                            : undefined
                        }
                        onClick={() => handleDomesticFeud(target.holdingId, "formal_feud")}
                      >
                        {t("extensions.domainGovernance.war.modes.formal_feud")}
                        {feudLegality?.legality.noticeDays ? ` (${feudLegality.legality.noticeDays}d)` : ""}
                      </button>
                      <button
                        type="button"
                        className="pcp-action"
                        title={t("extensions.domainGovernance.war.violationWarning")}
                        onClick={() => handleDomesticFeud(target.holdingId, "undeclared_raid")}
                      >
                        {t("extensions.domainGovernance.war.modes.undeclared_raid")}
                      </button>
                    </div>
                  </div>
                );
              })}
            </>
          ) : null}

          {warTargets.foreign.length === 0 && warTargets.domestic.length === 0 ? (
            <span className="pcp-dg-reason">{t("extensions.domainGovernance.war.noTargets")}</span>
          ) : null}

          {activeFeuds.length > 0 ? (
            <>
              <strong>{t("extensions.domainGovernance.war.activeFeuds")}</strong>
              {activeFeuds.map(feud => (
                <div key={feud.id} className="pcp-dg-project-row">
                  <span>
                    #{feud.attackerHoldingId} → #{feud.defenderHoldingId}
                  </span>
                  <span>
                    {t("extensions.domainGovernance.war.feudStatus", {
                      score: Math.round(feud.warScore),
                      notice: feud.noticeRemainingDays
                    })}
                  </span>
                </div>
              ))}
            </>
          ) : null}
        </div>
      ) : (
        <>
          <div className="pcp-dg-metrics">
            <span>
              {t("extensions.domainGovernance.opinion")}: <strong>{Math.round(gov.opinion)}</strong>
            </span>
            <span>
              {t("extensions.domainGovernance.trust")}: <strong>{Math.round(gov.customaryTrust)}</strong>
            </span>
            <span>
              {t("extensions.domainGovernance.unrest")}: <strong>{Math.round(gov.unrest)}</strong>
            </span>
            <span>
              {t("extensions.domainGovernance.stage")}:{" "}
              <strong>{t(`extensions.domainGovernance.stages.${gov.rebellionStage}`)}</strong>
            </span>
            <span>
              {t("extensions.domainGovernance.granary")}: <strong>{gov.granaryReserveWains}</strong>
            </span>
          </div>

          {gov.rebellionStage === "uprising" ? (
            <div className="pcp-dg-footer">
              <button type="button" className="pcp-action" onClick={handleSuppressUprising}>
                {t("extensions.domainGovernance.suppressUprising")}
              </button>
              <button type="button" className="pcp-action" onClick={handleConcedeUprising}>
                {t("extensions.domainGovernance.concedeUprising")}
              </button>
            </div>
          ) : null}

          {gov.activeProjects.length > 0 ? (
            <div className="pcp-dg-projects">
              {gov.activeProjects.map(project => (
                <div key={project.id} className="pcp-dg-project-row">
                  <span>{t(`extensions.domainGovernance.actions.${project.actionId}`)}</span>
                  <span>{t("extensions.domainGovernance.monthsRemaining", { count: project.remainingMonths })}</span>
                </div>
              ))}
            </div>
          ) : null}

          <div className="pcp-dg-controls">
            <select
              className="pcp-dg-select"
              aria-label={t("extensions.domainGovernance.selectAction")}
              value={actionId}
              onChange={event => setActionId(event.target.value as GovernanceActionId)}
            >
              {GOVERNANCE_ACTION_IDS.map(id => (
                <option key={id} value={id}>
                  {t(`extensions.domainGovernance.actions.${id}`)}
                </option>
              ))}
            </select>

            {preview?.supportsLaborMode ? (
              <select
                className="pcp-dg-select"
                aria-label={t("extensions.domainGovernance.laborMode")}
                value={laborMode}
                onChange={event => setLaborMode(event.target.value as GovernanceLaborMode)}
              >
                <option value="paid">{t("extensions.domainGovernance.laborPaid")}</option>
                <option value="corvee">{t("extensions.domainGovernance.laborCorvee")}</option>
              </select>
            ) : null}

            {actionId === "granary_relief" ? (
              <select
                className="pcp-dg-select"
                value={granaryMode}
                onChange={event => setGranaryMode(event.target.value as "stockpile" | "release")}
              >
                <option value="stockpile">{t("extensions.domainGovernance.granaryStockpile")}</option>
                <option value="release">{t("extensions.domainGovernance.granaryRelease")}</option>
              </select>
            ) : null}

            {actionId === "grant_market_charter" ? (
              <label className="pcp-dg-check">
                <input
                  type="checkbox"
                  checked={autonomyCharter}
                  onChange={event => setAutonomyCharter(event.target.checked)}
                />
                {t("extensions.domainGovernance.autonomyCharter")}
              </label>
            ) : null}

            {actionId === "set_banality_mill" ? (
              <select
                className="pcp-dg-select"
                value={millMulture}
                onChange={event => setMillMulture(Number(event.target.value))}
              >
                <option value={MILL_MULTURE_PRESETS.lenient}>{t("extensions.domainGovernance.millLenient")}</option>
                <option value={MILL_MULTURE_PRESETS.customary}>{t("extensions.domainGovernance.millCustomary")}</option>
                <option value={MILL_MULTURE_PRESETS.heavy}>{t("extensions.domainGovernance.millHeavy")}</option>
              </select>
            ) : null}

            {actionId === "set_rent_and_remission" ? (
              <>
                <label className="pcp-dg-check">
                  <input type="checkbox" checked={remission} onChange={event => setRemission(event.target.checked)} />
                  {t("extensions.domainGovernance.famineRemission")}
                </label>
                {!remission ? (
                  <select
                    className="pcp-dg-select"
                    value={rentDelta}
                    onChange={event => setRentDelta(Number(event.target.value))}
                  >
                    {RENT_DELTA_STEPS.map(step => (
                      <option key={step} value={step}>
                        {step >= 0 ? `+${Math.round(step * 100)}%` : `${Math.round(step * 100)}%`}
                      </option>
                    ))}
                  </select>
                ) : null}
              </>
            ) : null}

            {actionId === "set_corvee_commutation" ? (
              <select
                className="pcp-dg-select"
                value={burdenCorvee}
                onChange={event => setBurdenCorvee(Number(event.target.value) as 0 | 1 | 2 | 3 | 4)}
              >
                {([0, 1, 2, 3, 4] as const).map(level => (
                  <option key={level} value={level}>
                    {t(`extensions.domainGovernance.corveeLevels.${level}`)}
                  </option>
                ))}
              </select>
            ) : null}

            {actionId === "set_forest_policy" ? (
              <select
                className="pcp-dg-select"
                value={forestPolicy}
                onChange={event => setForestPolicy(event.target.value as ForestAccessPolicy)}
              >
                {FOREST_ACCESS_POLICIES.map(policy => (
                  <option key={policy} value={policy}>
                    {t(`extensions.domainGovernance.forestPolicies.${policy}`)}
                  </option>
                ))}
              </select>
            ) : null}

            {actionId === "set_manorial_justice" ? (
              <select
                className="pcp-dg-select"
                value={justicePolicy}
                onChange={event => setJusticePolicy(event.target.value as JusticePolicy)}
              >
                {JUSTICE_POLICIES.map(policy => (
                  <option key={policy} value={policy}>
                    {t(`extensions.domainGovernance.justicePolicies.${policy}`)}
                  </option>
                ))}
              </select>
            ) : null}

            {preview && preview.coHolderCount > 0 ? (
              <label className="pcp-dg-check">
                <input
                  type="checkbox"
                  checked={requestCoHolder}
                  onChange={event => setRequestCoHolder(event.target.checked)}
                />
                {t("extensions.domainGovernance.requestCoHolder", { count: preview.coHolderCount })}
              </label>
            ) : null}
          </div>

          {preview ? (
            <div className="pcp-dg-preview">
              <span>
                {t("extensions.domainGovernance.cost")}: {formatPrice(preview.estimatedCost)}
              </span>
              <span>
                {t("extensions.domainGovernance.duration")}:{" "}
                {preview.durationMonths > 0
                  ? t("extensions.domainGovernance.monthsRemaining", { count: preview.durationMonths })
                  : t("extensions.domainGovernance.instant")}
              </span>
              <span>
                {t("extensions.domainGovernance.sentimentForecast", {
                  opinion: formatDelta(preview.opinionDelta),
                  trust: formatDelta(preview.trustDelta),
                  unrest: formatDelta(preview.unrestDelta)
                })}
              </span>
            </div>
          ) : null}

          <div className="pcp-dg-footer">
            <button
              type="button"
              className="pcp-action"
              disabled={!preview?.canExecute}
              title={preview?.reason ? t(`extensions.domainGovernance.reasons.${preview.reason}`) : undefined}
              onClick={handleExecute}
            >
              {t("extensions.domainGovernance.execute")}
            </button>
            {preview && !preview.canExecute && preview.reason ? (
              <span className="pcp-dg-reason">{t(`extensions.domainGovernance.reasons.${preview.reason}`)}</span>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
};
