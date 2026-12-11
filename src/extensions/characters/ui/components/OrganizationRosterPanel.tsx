import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getCharacters, getViewApi, getWorldContext } from "@/extensions/characters/charactersContext";
import { describeCharacterFinance, previewZeroCashCorrection } from "@/extensions/characters/financialLifecycle";
import { resolveRaceAgeProfile } from "@/extensions/characters/raceAge";
import { CHURCH_PROFILE_NOTE } from "@/extensions/characters/roster/institutions";
import { summarizeRoster } from "@/extensions/characters/roster/model";
import {
  BULK_NOBILITY_TIER_STEP_CAP,
  type CountryGovernanceSummary,
  getNobilityRosterBridge,
  type NobilityTierSummaryRow
} from "@/extensions/characters/roster/nobilityBridge";
import { resolveRegionRosterContext } from "@/extensions/characters/roster/regionScope";
import { clockYear, readRoster } from "@/extensions/characters/roster/runtime";
import type { PersonSlot, RosterSelection } from "@/extensions/characters/roster/types";
import { useCharactersUiState } from "@/extensions/characters/ui/charactersUiState";
import { groupOrganizations, organizationPath } from "@/extensions/characters/ui/organizationRosterNavigation";
import { getRosterRoleLabel } from "@/extensions/characters/utils/characterLabels";
import {
  getRosterErrorLabel,
  getRosterOrganizationLabel,
  getRosterReasonLabel
} from "@/extensions/characters/utils/rosterLabels";
import { formatPrice } from "@/extensions/hostUtils";
import { getStateFormLabel, getStateFormNameLabel } from "@/i18n/generatedNames";
import { RosterPresetPanel } from "./RosterPresetPanel";

/** Organization and genealogy views share stable slots; rendering never generates a person. */
export function OrganizationRosterPanel() {
  const { t, i18n } = useTranslation();
  const tr = (key: string, values?: Record<string, unknown>) => String(t(`roster.${key}`, values ?? {}));
  // The church's default note is saved in English: show it translated and keep the English unless edited.
  const noteLabel = (note: string) => (note === CHURCH_PROFILE_NOTE ? tr("churchProfileNote") : note);
  const savedNote = (note: string) => (note === tr("churchProfileNote") ? CHURCH_PROFILE_NOTE : note);
  const [revision, refresh] = useState(0);
  const { organizationId, slotId, roleId, includeChildren } = useCharactersUiState(state => state.rosterNavigation);
  const selectionProfile = useCharactersUiState(state => state.presetQuery.profile);
  const presetQuery = useCharactersUiState(state => state.presetQuery);
  const setPresetQuery = useCharactersUiState(state => state.setPresetQuery);
  const regionRosterContext = useCharactersUiState(state => state.regionRosterContext);
  const setRegionRosterContext = useCharactersUiState(state => state.setRegionRosterContext);
  const clearRegionRosterContext = useCharactersUiState(state => state.clearRegionRosterContext);
  const setNavigation = useCharactersUiState(state => state.setRosterNavigation);
  const setOrganizationId = (organizationId?: string) => setNavigation({ organizationId });
  const setSlotId = (slotId?: string) => setNavigation({ slotId });
  const setRoleId = (roleId?: string) => setNavigation({ roleId });
  const setIncludeChildren = (includeChildren: boolean) => setNavigation({ includeChildren });
  const [simulate, setSimulate] = useState(false);
  const [successors, setSuccessors] = useState(false);
  const [error, setError] = useState("");
  const [newName, setNewName] = useState("");
  const [newCount, setNewCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const generationCancelled = useRef(false);
  const [cancelled, cancel] = useState(false);
  const [preview, setPreview] = useState<RosterSelection>();
  const [previewRemaining, setPreviewRemaining] = useState<number>();
  const [correction, setCorrection] = useState<{ count: number; amount: number; token: string }>();
  const [removal, setRemoval] = useState<"detachDetails" | "cancelPerson">();
  const [recipientSlotId, setRecipientSlotId] = useState("");
  const [notes, setNotes] = useState("");
  const [personName, setPersonName] = useState("");
  const [relatedId, setRelatedId] = useState("");
  const [relationKind, setRelationKind] = useState("birth");
  const [tags, setTags] = useState("");
  const [watchAge, setWatchAge] = useState<number>();
  const [burgId, setBurgId] = useState(0);
  const [editor, setEditor] = useState<"FMG" | "RE" | "CE">("FMG");
  const [x, setX] = useState(0),
    [y, setY] = useState(0);
  const rosterFocus = useCharactersUiState(state => state.rosterFocus);
  const command = useCallback((payload: Record<string, unknown>) => {
    try {
      const result = getViewApi().dispatchExtensionCommand({ extensionId: "characters", name: "roster", payload });
      refresh(v => v + 1);
      setError("");
      return result?.result;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return undefined;
    }
  }, []);
  useEffect(() => {
    command({ action: "build" });
    const onChange = () => refresh(v => v + 1);
    document.addEventListener("fmg:roster-changed", onChange);
    document.addEventListener("fmg:roster-stopped", onChange);
    document.addEventListener("fmg:nobility-court-changed", onChange);
    return () => {
      generationCancelled.current = true;
      document.removeEventListener("fmg:roster-changed", onChange);
      document.removeEventListener("fmg:roster-stopped", onChange);
      document.removeEventListener("fmg:nobility-court-changed", onChange);
    };
  }, [command]);
  const roster = readRoster();
  useEffect(() => {
    const s = roster?.slots.find(s => s.id === rosterFocus);
    if (s) {
      useCharactersUiState
        .getState()
        .setRosterNavigation({ slotId: s.id, organizationId: s.organizationId, roleId: undefined });
      useCharactersUiState.getState().clearRosterFocus();
    }
  }, [roster, rosterFocus]);
  const organization = roster?.organizations.find(o => o.id === organizationId);
  const slot = roster?.slots.find(s => s.id === slotId);
  const isStateOrganization = !slot && !!organization && /^state:\d+$/.test(organization.id);
  const bridge = getNobilityRosterBridge();
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision refreshes records mutated in place by simulation commands.
  const nobilityTiers = useMemo(
    () =>
      roster && isStateOrganization && organization
        ? (bridge?.summarizeStateNobilityTiers(roster, organization.stateId) ?? null)
        : null,
    [roster, isStateOrganization, organization, bridge, revision]
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision refreshes records mutated in place by simulation commands.
  useEffect(() => {
    setRemoval(undefined);
    setNotes(noteLabel(slot?.notes ?? organization?.notes ?? ""));
    setPersonName(getCharacters().find(c => c.i === slot?.characterId)?.name ?? "");
    setTags(slot?.tags.join(", ") ?? "");
    setBurgId(slot?.location?.burgId ?? organization?.burgId ?? 0);
    setEditor(slot?.location?.editor ?? "FMG");
    setX(slot?.location?.x ?? 0);
    setY(slot?.location?.y ?? 0);
    setWatchAge(slot?.protection.watchAge ?? (slot ? resolveRaceAgeProfile(slot.raceId).maturity : undefined));
    setSimulate(slot ? slot.mode === "simulation" : (organization?.simulate ?? false));
    setSuccessors(organization?.generateSuccessors ?? false);
  }, [slot, organization, revision]);
  if (!roster) return <p>{tr("loading")}</p>;
  const cash = describeCharacterFinance(slot);
  const selection: RosterSelection = {
    profile: selectionProfile,
    organizationId,
    roleId,
    descendants: includeChildren,
    mode: simulate ? "simulation" : "memo"
  };
  const summary = summarizeRoster(roster, { organizationId, descendants: true });
  const roleLabel = (roleId: string | undefined) => {
    const name = roster.roles.find(r => r.id === roleId)?.name;
    return name ? getRosterRoleLabel(name) : tr("child");
  };
  const label = (s: PersonSlot) =>
    getCharacters().find(c => c.i === s.characterId)?.name ??
    `${roleLabel(s.roleId)} ${s.ordinal !== undefined ? s.ordinal + 1 : ""} (${Math.max(0, Math.floor((s.deathYear ?? clockYear()) - s.birthYear))})`;
  const openSlot = (s: PersonSlot) => {
    setSlotId(s.id);
    setOrganizationId(s.organizationId);
    setRoleId(undefined);
  };
  const generate = async (target: RosterSelection) => {
    setPreview(undefined);
    setPreviewRemaining(undefined);
    setBusy(true);
    cancel(false);
    // One batch per task keeps large organizations interruptible and saves completed slots.
    try {
      let previous = -1;
      for (;;) {
        const before = getCharacters().length;
        if (before === previous) break;
        previous = before;
        const ids = command({
          action: "materialize",
          selection: { ...target, limit: target.slotIds ? undefined : 25 }
        });
        if (!Array.isArray(ids) || ids.length === 0 || target.slotIds) break;
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        if (generationCancelled.current) break;
      }
    } finally {
      setBusy(false);
      generationCancelled.current = false;
    }
  };
  const worldLocale = i18n.resolvedLanguage ?? i18n.language;
  const resolveCountryMeta = (stateId: number): CountryGovernanceSummary => {
    const bridged = bridge?.getCountryGovernanceSummary(stateId);
    if (bridged) return bridged;
    const world = getWorldContext();
    const state = world?.pack?.states?.[stateId];
    const cultureName = state?.culture !== undefined ? world?.pack?.cultures?.[state.culture]?.name : undefined;
    const historicalPeriod = world?.options?.historicalPeriod;
    const isMedievalPeriod =
      historicalPeriod === "earlyMedieval" ||
      historicalPeriod === "highMedieval" ||
      historicalPeriod === "lateMedieval";
    return {
      stateId,
      form: state?.form,
      formName: state?.formName,
      cultureName,
      regime: null,
      historicalPeriod,
      isMedievalPeriod
    };
  };
  const formatCountryForm = (meta: CountryGovernanceSummary): string => {
    const formLabel = getStateFormLabel(meta.form);
    const formNameLabel = getStateFormNameLabel(meta.formName);
    if (formLabel && formNameLabel && formLabel !== formNameLabel)
      return tr("formWithDetail", { form: formLabel, formName: formNameLabel });
    return formLabel || formNameLabel || "—";
  };
  const formatCountryRegime = (meta: CountryGovernanceSummary): string =>
    meta.regime ? tr(`regimes.${meta.regime}`) : meta.isMedievalPeriod ? tr("regimes.none") : tr("regimes.nonMedieval");
  const startTierBulkPreview = (row: NobilityTierSummaryRow) => {
    if (!organization || row.bulkDisabled) return;
    command({ action: "syncHoldings", stateId: organization.stateId });
    const latestRoster = readRoster() ?? roster;
    const latestSummary = getNobilityRosterBridge()?.summarizeStateNobilityTiers(latestRoster, organization.stateId);
    const latestRow = latestSummary?.rows.find(entry => entry.bucket === row.bucket) ?? row;
    const stepRoleIds = latestRow.orderedUnmaterializedRoleIds.slice(0, BULK_NOBILITY_TIER_STEP_CAP);
    if (!stepRoleIds.length) return;
    const remaining = Math.max(0, latestRow.orderedUnmaterializedRoleIds.length - stepRoleIds.length);
    setPreviewRemaining(remaining > 0 ? remaining : undefined);
    setPreview({
      profile: "household-funded-v1",
      organizationId: organization.id,
      roleIds: stepRoleIds,
      descendants: true,
      mode: simulate ? "simulation" : "memo"
    });
  };
  const visibleTierRows = (nobilityTiers?.rows ?? []).filter(row => {
    if (row.bucket === "baron") return true;
    if (row.bucket === "knight")
      return (
        row.total > 0 ||
        (row.knightDetails?.knightFees ?? 0) > 0 ||
        (row.knightDetails?.estimatedGentryHouseholds ?? 0) > 0
      );
    return row.total > 0;
  });
  const formatBorderRelation = (relation: string): string => {
    const known = new Set([
      "Ally",
      "Friendly",
      "Neutral",
      "Suspicion",
      "Rival",
      "Enemy",
      "Suzerain",
      "Vassal",
      "Unknown"
    ]);
    return known.has(relation) ? tr(`regionContext.relations.${relation}`) : relation;
  };
  const resolveRegionTargetLabel = (targetId: string): string => {
    const org = roster.organizations.find(o => o.id === targetId);
    return org ? getRosterOrganizationLabel(org) : targetId;
  };
  const switchRegionTarget = (targetOrgId: string) => {
    command({ action: "syncRegion", organizationId: targetOrgId });
    const latestRoster = readRoster() ?? roster;
    const nextContext = resolveRegionRosterContext(
      latestRoster,
      getWorldContext(),
      getViewApi()?.simulationContext,
      targetOrgId
    );
    setNavigation({ organizationId: targetOrgId, slotId: undefined, roleId: undefined, includeChildren: true });
    setPresetQuery({
      ...presetQuery,
      profile: "household-funded-v1",
      presets: ["organization"],
      organizationId: targetOrgId,
      organizationIds: nextContext.scopedOrganizationIds,
      stateIds: undefined,
      descendants: true,
      depth: "leaders"
    });
    setRegionRosterContext(nextContext);
  };
  const dismissRegionContext = () => {
    clearRegionRosterContext();
    setPresetQuery({ ...presetQuery, organizationIds: undefined });
  };
  return (
    <div style={{ minWidth: 650, maxHeight: "70vh", overflow: "auto", padding: 10 }}>
      {error && (
        <p role="alert" style={{ color: "#b22" }}>
          {getRosterErrorLabel(error)}
        </p>
      )}
      {roster.pending && (
        <div role="alert" style={{ padding: 8, border: "2px solid #b85" }}>
          {tr("stopped")} {label(roster.slots.find(s => s.id === roster.pending!.slotId)!)}:{" "}
          {tr(`stop_${roster.pending.kind}`)} ({roster.pending.year})
          <button
            type="button"
            onClick={() => {
              openSlot(roster.slots.find(s => s.id === roster.pending!.slotId)!);
            }}
          >
            {tr("inspect")}
          </button>
          <button type="button" onClick={() => command({ action: "continue" })}>
            {tr("acknowledge")}
          </button>
          {roster.remainingDays > 0 && (
            <button
              type="button"
              onClick={() => {
                const days = roster.remainingDays;
                command({ action: "continue" });
                if (!readRoster()?.pending)
                  getViewApi().events.dispatchEvent(new CustomEvent("fmg:request-time-advance", { detail: { days } }));
              }}
            >
              {tr("resumeRemaining", { days: roster.remainingDays })}
            </button>
          )}
        </div>
      )}
      <nav aria-label={tr("breadcrumb")} style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        {[{ id: undefined, name: tr("world") }, ...organizationPath(roster.organizations, organizationId)].map(
          (item, index, path) => (
            <span key={item.id ?? "world"} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              {index > 0 && <span aria-hidden="true">›</span>}
              {index === path.length - 1 && !slot ? (
                <strong aria-current="page">{item.id ? getRosterOrganizationLabel(item) : item.name}</strong>
              ) : (
                <button
                  type="button"
                  onClick={() => setNavigation({ organizationId: item.id, slotId: undefined, roleId: undefined })}
                >
                  {item.id ? getRosterOrganizationLabel(item) : item.name}
                </button>
              )}
            </span>
          )
        )}
        {slot && (
          <>
            <span aria-hidden="true">›</span>
            <strong aria-current="page">{label(slot)}</strong>
          </>
        )}
        <button type="button" onClick={() => command({ action: "build" })}>
          {tr("refresh")}
        </button>
      </nav>
      <p>{tr("summary", summary)}</p>
      {cash && (
        <p>
          {tr("cashSummary", {
            total: formatPrice(cash.total),
            abstract: formatPrice(cash.abstract),
            estates: formatPrice(cash.estates)
          })}
          {slot && cash.balance !== undefined && ` · ${tr("personalCash", { amount: formatPrice(cash.balance) })}`}
        </p>
      )}
      {cash && (
        <details>
          <summary>{tr("cashPolicyTitle")}</summary>
          <p>{tr("cashPolicy")}</p>
        </details>
      )}
      {cash && (
        <details>
          <summary>{tr("legacyCashCorrection")}</summary>
          <p>{tr("legacyCashCorrectionHelp")}</p>
          <button type="button" onClick={() => setCorrection(previewZeroCashCorrection())}>
            {tr("previewCashCorrection")}
          </button>
          {correction && (
            <div>
              <p>{tr("cashCorrectionCounts", { count: correction.count, amount: formatPrice(correction.amount) })}</p>
              <button
                type="button"
                disabled={!correction.count}
                onClick={() => {
                  command({ action: "correctLegacyCash", token: correction.token });
                  setCorrection(undefined);
                }}
              >
                {tr("confirmCashCorrection")}
              </button>
            </div>
          )}
        </details>
      )}
      {regionRosterContext && (
        <section
          aria-label={tr("regionContext.title")}
          style={{ border: "1px solid #88a", padding: 8, margin: "8px 0", background: "rgba(120, 140, 180, 0.08)" }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <strong>
              {tr("regionContext.title")}: {regionRosterContext.territoryName}
            </strong>
            <button type="button" onClick={dismissRegionContext}>
              {tr("regionContext.close")}
            </button>
          </div>
          <p style={{ margin: "4px 0" }}>
            {tr("regionContext.scopeCounts", {
              burgs: regionRosterContext.burgCount,
              regiments: regionRosterContext.regimentCount,
              total: regionRosterContext.scopedOrganizationIds.length
            })}
          </p>
          {regionRosterContext.borderNeighborStates.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 4 }}>
              <span>{tr("regionContext.landBorder")}:</span>
              {regionRosterContext.borderNeighborStates.map(neighbor => (
                <span
                  key={neighbor.stateId}
                  style={{ display: "inline-flex", alignItems: "center", flexWrap: "wrap", gap: 4 }}
                >
                  <span>
                    {tr("regionContext.neighborLabel", {
                      name: neighbor.name,
                      relation: formatBorderRelation(neighbor.relation)
                    })}
                  </span>
                  {neighbor.counterpartOrgIds.map(counterpartId => (
                    <button key={counterpartId} type="button" onClick={() => switchRegionTarget(counterpartId)}>
                      {tr("regionContext.switchCounterpart", { name: resolveRegionTargetLabel(counterpartId) })}
                    </button>
                  ))}
                </span>
              ))}
            </div>
          )}
          {regionRosterContext.coHolderHoldingIds.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 4 }}>
              <span>{tr("regionContext.coHolders")}:</span>
              {regionRosterContext.coHolderHoldingIds.map(coId => (
                <button key={coId} type="button" onClick={() => switchRegionTarget(coId)}>
                  {resolveRegionTargetLabel(coId)}
                </button>
              ))}
            </div>
          )}
        </section>
      )}
      <RosterPresetPanel roster={roster} organizationId={organizationId} command={command} />
      {!slot &&
        organization?.polity &&
        roster.organizations.some(
          o => o.religiousKind === "church" && o.activityStateIds?.includes(organization.stateId)
        ) && (
          <section aria-label={tr("crossBorderOrganizations")}>
            <h4>{tr("crossBorderOrganizations")}</h4>
            <ul>
              {roster.organizations
                .filter(
                  o => !o.archived && o.religiousKind === "church" && o.activityStateIds?.includes(organization.stateId)
                )
                .map(o => (
                  <li key={o.id}>
                    <button
                      type="button"
                      onClick={() => setNavigation({ organizationId: o.id, slotId: undefined, roleId: undefined })}
                    >
                      {getRosterOrganizationLabel(o)}
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        )}
      {!slot && (
        <>
          {groupOrganizations(roster.organizations, organizationId, i18n.resolvedLanguage ?? i18n.language).map(
            group => (
              <section key={group.kind} aria-label={tr(group.kind)}>
                <h4>{tr(group.kind)}</h4>
                {group.kind === "countries" ? (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{tr("countryColumn")}</th>
                        <th>{tr("formColumn")}</th>
                        <th>{tr("cultureColumn")}</th>
                        <th>{tr("regimeColumn")}</th>
                        <th>{tr("seatsColumn")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.organizations.map(o => {
                        const meta = resolveCountryMeta(o.stateId);
                        return (
                          <tr key={o.id}>
                            <td>
                              <button
                                type="button"
                                onClick={() =>
                                  setNavigation({ organizationId: o.id, slotId: undefined, roleId: undefined })
                                }
                              >
                                {getRosterOrganizationLabel(o)}
                              </button>
                            </td>
                            <td>
                              <span>{formatCountryForm(meta)}</span>
                            </td>
                            <td>
                              <span>{meta.cultureName || "—"}</span>
                            </td>
                            <td>
                              <span>{formatCountryRegime(meta)}</span>
                            </td>
                            <td>
                              {tr("summary", summarizeRoster(roster, { organizationId: o.id, descendants: true }))}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : (
                  <ul>
                    {group.organizations.map(o => (
                      <li key={o.id}>
                        <button
                          type="button"
                          onClick={() => setNavigation({ organizationId: o.id, slotId: undefined, roleId: undefined })}
                        >
                          {getRosterOrganizationLabel(o)}
                        </button>
                        {` — ${tr("summary", summarizeRoster(roster, { organizationId: o.id, descendants: true }))}`}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )
          )}
          {nobilityTiers?.hasHierarchy && visibleTierRows.length > 0 && (
            <section aria-label={tr("nobilityTiers.title")}>
              <h4>{tr("nobilityTiers.title")}</h4>
              <table className="table">
                <thead>
                  <tr>
                    <th>{tr("nobilityTiers.tierColumn")}</th>
                    <th>{tr("nobilityTiers.countColumn")}</th>
                    <th>{tr("nobilityTiers.actionColumn")}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleTierRows.map(row => (
                    <tr key={row.bucket}>
                      <td>{tr(`nobilityTiers.buckets.${row.bucket}`)}</td>
                      <td>
                        {row.bucket === "knight" && row.knightDetails
                          ? tr("nobilityTiers.knightSummary", {
                              individual: row.knightDetails.individualSeats.toLocaleString(worldLocale),
                              knightFees: row.knightDetails.knightFees.toLocaleString(worldLocale),
                              gentry: row.knightDetails.estimatedGentryHouseholds.toLocaleString(worldLocale)
                            })
                          : tr("nobilityTiers.tierSummary", {
                              total: row.total.toLocaleString(worldLocale),
                              materialized: row.materialized.toLocaleString(worldLocale),
                              unmaterialized: row.unmaterialized.toLocaleString(worldLocale)
                            })}
                      </td>
                      <td>
                        {row.bulkDisabled ? (
                          <>
                            <button type="button" disabled title={tr("nobilityTiers.bulkDisabledTip")}>
                              {tr("nobilityTiers.bulkCreateDisabled")}
                            </button>{" "}
                            <span>{tr("nobilityTiers.bulkDisabledNote")}</span>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={busy || row.unmaterialized === 0}
                            onClick={() => startTierBulkPreview(row)}
                          >
                            {row.unmaterialized === 0
                              ? tr("nobilityTiers.allDetailed")
                              : row.unmaterialized > BULK_NOBILITY_TIER_STEP_CAP
                                ? tr("nobilityTiers.bulkCreateStep", {
                                    step: BULK_NOBILITY_TIER_STEP_CAP,
                                    remaining: row.unmaterialized - BULK_NOBILITY_TIER_STEP_CAP
                                  })
                                : tr("nobilityTiers.bulkCreateAll")}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          <table className="table">
            <thead>
              <tr>
                <th>{tr("role")}</th>
                <th>{tr("required")}</th>
                <th>{tr("generated")}</th>
                <th>{tr("actions")}</th>
              </tr>
            </thead>
            <tbody>
              {roster.roles
                .filter(r => r.organizationId === organizationId)
                .map(r => (
                  <tr key={r.id}>
                    <td>
                      <label>
                        <input type="radio" checked={roleId === r.id} onChange={() => setRoleId(r.id)} />
                        {getRosterRoleLabel(r.name)}
                      </label>
                    </td>
                    <td title={getRosterReasonLabel(r.reason)}>{r.count}</td>
                    <td>
                      {
                        roster.slots.filter(
                          s => s.roleId === r.id && s.characterId !== undefined && s.deathYear === undefined
                        ).length
                      }
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() =>
                          command({ action: "slots", selection: { roleId: r.id, organizationId, limit: 50 } })
                        }
                      >
                        {tr("browseSlots")}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setPreviewRemaining(undefined);
                          setPreview({ ...selection, roleId: r.id });
                        }}
                      >
                        {tr("generateRole")}
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          <p>
            <button type="button" onClick={() => setRoleId(undefined)}>
              {tr("allRoles")}
            </button>
            <label>
              <input type="checkbox" checked={includeChildren} onChange={e => setIncludeChildren(e.target.checked)} />
              {tr("includeSuborganizations")}
            </label>
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setPreviewRemaining(undefined);
              setPreview(selection);
            }}
          >
            {tr("generateOrganization")}
          </button>
          <label>
            <input type="checkbox" checked={simulate} onChange={e => setSimulate(e.target.checked)} />
            {tr("simulate")}
          </label>
          <label>
            <input type="checkbox" checked={successors} onChange={e => setSuccessors(e.target.checked)} />
            {tr("successors")}
          </label>
          <button type="button" onClick={() => command({ action: "scope", selection, simulate, successors })}>
            {tr("applyScope")}
          </button>
          <ul>
            {roster.slots
              .filter(s => s.organizationId === organizationId && (!roleId || s.roleId === roleId))
              .slice(0, 200)
              .map(s => (
                <li key={s.id}>
                  <button type="button" onClick={() => openSlot(s)}>
                    {label(s)}
                  </button>{" "}
                  {s.deathYear !== undefined ? tr("deceased") : s.characterId ? tr("generated") : tr("undetailed")}
                </li>
              ))}
          </ul>
          <div>
            <input aria-label={tr("name")} value={newName} onChange={e => setNewName(e.target.value)} />
            <button
              type="button"
              onClick={() => command({ action: "organization", parentId: organizationId, name: newName })}
            >
              {tr("addOrganization")}
            </button>
            {organization && (
              <>
                <input
                  aria-label={tr("required")}
                  type="number"
                  min={1}
                  value={newCount}
                  onChange={e => setNewCount(+e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => command({ action: "role", organizationId, name: newName, count: newCount })}
                >
                  {tr("addRole")}
                </button>
              </>
            )}
          </div>
        </>
      )}
      {slot && (
        <>
          <p>
            {tr("born")} {slot.birthYear} / {slot.mode === "memo" ? tr("memo") : tr("simulate")} /{" "}
            {slot.deathYear !== undefined ? `${tr("deceased")} ${slot.deathYear}` : tr("living")}
          </p>
          <button type="button" onClick={() => setSlotId(undefined)}>
            {tr("organization")}
          </button>
          <button
            type="button"
            disabled={
              busy ||
              slot.characterId !== undefined ||
              slot.cancelledBirth ||
              slot.removedFromWorld ||
              slot.birthYear > clockYear()
            }
            onClick={() => {
              setPreviewRemaining(undefined);
              setPreview({ slotIds: [slot.id], mode: slot.mode });
            }}
          >
            {tr("generatePerson")}
          </button>
          {slot.characterId !== undefined && (
            <button
              type="button"
              onClick={() => {
                useCharactersUiState.getState().openCharacterDetails(slot.characterId!);
                getViewApi().openDialog("characterDetails");
              }}
            >
              {tr("characterSheet")}
            </button>
          )}
          {slot.characterId !== undefined && (
            <button type="button" onClick={() => setRemoval("detachDetails")}>
              {tr("detachDetails")}
            </button>
          )}
          {!slot.removedFromWorld && (
            <button type="button" onClick={() => setRemoval("cancelPerson")}>
              {tr("cancelPerson")}
            </button>
          )}
          {removal && (
            <div role="alert" style={{ border: "1px solid #a66", padding: 8 }}>
              <p>
                {tr(removal === "detachDetails" ? "detachCashHelp" : "cancelCashHelp", {
                  amount: cash?.balance ?? getCharacters().find(c => c.i === slot.characterId)?.wealth ?? 0
                })}
              </p>
              {removal === "cancelPerson" && (
                <label>
                  {tr("cashRecipient")}{" "}
                  <select value={recipientSlotId} onChange={e => setRecipientSlotId(e.target.value)}>
                    <option value="">{tr("originalHousehold")}</option>
                    {roster.slots
                      .filter(s => s.id !== slot.id && !s.removedFromWorld && s.deathYear === undefined)
                      .map(s => (
                        <option key={s.id} value={s.id}>
                          {label(s)}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <button
                type="button"
                onClick={() => {
                  command({ action: removal, slotId: slot.id, recipientSlotId: recipientSlotId || undefined });
                  setRemoval(undefined);
                }}
              >
                {tr("confirmRemoval")}
              </button>
              <button type="button" onClick={() => setRemoval(undefined)}>
                {tr("cancelRemoval")}
              </button>
            </div>
          )}
          <label>
            <input type="checkbox" checked={simulate} onChange={e => setSimulate(e.target.checked)} />
            {tr("simulate")}
          </label>
          <button
            type="button"
            onClick={() => command({ action: "scope", selection: { slotIds: [slot.id] }, simulate, successors: false })}
          >
            {tr("applyScope")}
          </button>
          {slot.characterId !== undefined && (
            <div>
              <input
                aria-label={tr("personName")}
                value={personName}
                disabled={slot.protection.fields.includes("name")}
                onChange={e => setPersonName(e.target.value)}
              />
              <button type="button" onClick={() => command({ action: "rename", slotId, name: personName })}>
                {tr("saveName")}
              </button>
            </div>
          )}
          <h4>{tr("family")}</h4>
          <ul>
            {roster.links
              .filter(l => l.kind === "spouse" && (l.fromId === slot.id || l.toId === slot.id))
              .map(l => {
                const partner = roster.slots.find(s => s.id === (l.fromId === slot.id ? l.toId : l.fromId))!;
                return (
                  <li key={partner.id}>
                    {tr("partner")}{" "}
                    <button type="button" onClick={() => openSlot(partner)}>
                      {label(partner)}
                    </button>
                  </li>
                );
              })}
          </ul>
          <div>
            <select aria-label={tr("relatedPerson")} value={relatedId} onChange={e => setRelatedId(e.target.value)}>
              <option value="">{tr("relatedPerson")}</option>
              {roster.slots
                .filter(s => s.id !== slot.id)
                .map(s => (
                  <option key={s.id} value={s.id}>
                    {label(s)}
                  </option>
                ))}
            </select>
            <select
              aria-label={tr("relationKind")}
              value={relationKind}
              onChange={e => setRelationKind(e.target.value)}
            >
              <option value="birth">{tr("birthChild")}</option>
              <option value="adoption">{tr("adoptedChild")}</option>
              <option value="spouse">{tr("partner")}</option>
            </select>
            <button
              type="button"
              onClick={() =>
                command(
                  relationKind === "spouse"
                    ? { action: "spouse", slotId, partnerId: relatedId }
                    : { action: "family", slotId, childId: relatedId, kind: relationKind }
                )
              }
            >
              {tr("addRelation")}
            </button>
          </div>
          <ul>
            {roster.family
              .filter(f => f.childId === slot.id)
              .map(f => (
                <li key={f.parentId}>
                  {tr("parentPerson")}{" "}
                  <button type="button" onClick={() => openSlot(roster.slots.find(s => s.id === f.parentId)!)}>
                    {label(roster.slots.find(s => s.id === f.parentId)!)}
                  </button>
                </li>
              ))}
          </ul>
          <button type="button" onClick={() => command({ action: "children", slotId })}>
            {tr("listChildren")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              command({ action: "children", slotId });
              setPreviewRemaining(undefined);
              setPreview({
                slotIds: roster.family.filter(f => f.parentId === slot.id).map(f => f.childId),
                mode: slot.mode
              });
            }}
          >
            {tr("generateChildren")}
          </button>
          <ul>
            {roster.family
              .filter(f => f.parentId === slot.id)
              .map(f => {
                const child = roster.slots.find(s => s.id === f.childId)!;
                return (
                  <li key={child.id}>
                    <button type="button" onClick={() => openSlot(child)}>
                      {label(child)}
                    </button>{" "}
                    {child.cancelledBirth
                      ? tr("cancelledBirth")
                      : child.birthYear > clockYear()
                        ? tr("unborn")
                        : child.deathYear !== undefined
                          ? tr("deceased")
                          : ""}
                  </li>
                );
              })}
          </ul>
          <h4>{tr("protection")}</h4>
          <p>{tr("protectionHelp")}</p>
          <label>
            {tr("observeAge")}{" "}
            <input
              type="number"
              min={0}
              value={watchAge ?? ""}
              onChange={e => setWatchAge(e.target.value === "" ? undefined : +e.target.value)}
            />
          </label>
          <button
            type="button"
            onClick={() => command({ action: "watch", slotId, age: watchAge, track: "branch", death: true })}
          >
            {tr("watchChild")}
          </button>
          <select
            aria-label={tr("lineage")}
            value={slot.protection.track}
            onChange={e => command({ action: "watch", slotId, track: e.target.value, death: false })}
          >
            <option value="none">{tr("noTracking")}</option>
            <option value="branch">{tr("branch")}</option>
            <option value="all">{tr("allDescendants")}</option>
            <option value="heir">{tr("heir")}</option>
          </select>
          <button type="button" onClick={() => command({ action: "clearWatch", slotId })}>
            {tr("clearWatch")}
          </button>
          <div>
            {["name", "looks", "location", "family", "notes", "birthYear", "familyRelations", "organizationId"].map(
              field => (
                <label key={field} style={{ marginRight: 8 }}>
                  <input
                    type="checkbox"
                    checked={slot.protection.fields.includes(field)}
                    onChange={e =>
                      command({
                        action: "lock",
                        slotId,
                        fields: e.target.checked
                          ? [...slot.protection.fields, field]
                          : slot.protection.fields.filter(f => f !== field)
                      })
                    }
                  />
                  🔒 {tr(`field_${field}`)}
                </label>
              )
            )}
          </div>
          <div>
            <label>
              {tr("location")}{" "}
              <select
                value={burgId}
                disabled={slot.protection.fields.includes("location")}
                onChange={e => setBurgId(+e.target.value)}
              >
                <option value={0}>{tr("unplaced")}</option>
                {getWorldContext()
                  .pack.burgs.filter(b => b?.i && !b.removed)
                  .map(b => (
                    <option key={b.i} value={b.i}>
                      {b.name}
                    </option>
                  ))}
              </select>
            </label>
            <select aria-label={tr("map")} value={editor} onChange={e => setEditor(e.target.value as typeof editor)}>
              <option>FMG</option>
              <option>RE</option>
              <option>CE</option>
            </select>
            <input aria-label="X" type="number" value={x} onChange={e => setX(+e.target.value)} />
            <input aria-label="Y" type="number" value={y} onChange={e => setY(+e.target.value)} />
            <button type="button" onClick={() => command({ action: "location", slotId, burgId, editor, x, y })}>
              {tr("saveLocation")}
            </button>
          </div>
        </>
      )}
      {(organization || slot) && (
        <div>
          <label>
            {tr("notes")}
            <textarea
              value={notes}
              disabled={slot?.protection.fields.includes("notes")}
              onChange={e => setNotes(e.target.value)}
            />
          </label>
          {slot && (
            <label>
              {tr("tags")}
              <input value={tags} onChange={e => setTags(e.target.value)} />
            </label>
          )}
          <button
            type="button"
            onClick={() =>
              command({
                action: "notes",
                slotId,
                organizationId,
                notes: savedNote(notes),
                tags: slot
                  ? tags
                      .split(",")
                      .map(t => t.trim())
                      .filter(Boolean)
                  : undefined
              })
            }
          >
            {tr("saveNotes")}
          </button>
        </div>
      )}
      {preview && (
        <div style={{ border: "1px solid", padding: 8 }}>
          <p>
            {tr("preview", {
              count: preview.slotIds
                ? preview.slotIds.filter(id => {
                    const s = roster.slots.find(s => s.id === id);
                    return s && s.characterId === undefined && s.birthYear <= clockYear();
                  }).length
                : summarizeRoster(roster, preview).unmaterialized
            })}{" "}
            / {preview.mode === "simulation" ? tr("simulate") : tr("memo")}
            {previewRemaining ? ` · ${tr("nobilityTiers.previewRemaining", { remaining: previewRemaining })}` : ""}
          </p>
          <button type="button" onClick={() => void generate(preview)}>
            {tr("generate")}
          </button>
          <button
            type="button"
            onClick={() => {
              setPreview(undefined);
              setPreviewRemaining(undefined);
            }}
          >
            {tr("cancel")}
          </button>
        </div>
      )}
      {busy && (
        <button
          type="button"
          onClick={() => {
            generationCancelled.current = true;
            cancel(true);
          }}
        >
          {cancelled ? tr("stopping") : tr("cancelGeneration")}
        </button>
      )}
    </div>
  );
}
