/**
 * 3D technology tree (docs/plan/technology-tree-and-erroneous-knowledge.md §3).
 * Every technology, time pinned to x, domains around it; colored by the chosen State's stages,
 * filterable by domain and era, with a side panel for gates and unlocks.
 */

import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { worldContext } from "../../context/worldContext";
import {
  getActiveTechnologyDefinitions,
  TECHNOLOGY_DEFINITION_BY_ID,
  TECHNOLOGY_DEFINITIONS
} from "../../generators/technologyDefinitions";
import {
  currentTechnologyWorldGates,
  explainTechnologyGate,
  getTechnologyAdoptionShare,
  getTechnologyProgressEntries,
  getTechnologyStage
} from "../../generators/technologyProgress";
import {
  isTechnologyStageAtLeast,
  TECHNOLOGY_DOMAINS,
  TECHNOLOGY_STAGES,
  type TechnologyEraBand,
  type TechnologyStage
} from "../../generators/technologyTypes";
import { listTechnologyUnlocks, type TechnologyUnlock } from "../../generators/technologyUnlocks";
import { useDialogState } from "../../store/dialogState";
import { useTechnologyTreeState } from "../../store/technologyTreeState";
import { practiceShare } from "../../utils/medicalDoctrinePolicy";
import { stageTint, TECHNOLOGY_DOMAIN_COLORS } from "../technologyTree/domainColors";
import { buildTechnologyGraph } from "../technologyTree/layout/technologyGraph";
import type { TechTree3dView } from "../technologyTree/techTree3dView";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

const DIALOG_ID = "technologyTree";
const ERA_OPTIONS: readonly TechnologyEraBand[] = [0, 1, 2, 3, 4, 5, 6, 7, 8];
/** State id 0 (neutrals) never has stages, so it stands for "domain colors only". */
const NO_STATE = 0;
const SHOWN_STAGES: readonly TechnologyStage[] = ["locked", "known", "demonstrated", "adopted"];

const localStyle = `
  .technology-tree { display: flex; gap: 8px; width: min(1040px, 78vw); height: min(720px, 72vh); }
  .technology-tree__canvas { position: relative; flex: 1 1 auto; min-width: 0; border-radius: 4px; overflow: hidden; background: #0f1420; }
  .technology-tree__mount { position: absolute; inset: 0; }
  .technology-tree__status { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #c8d0dc; }
  .technology-tree__panel { flex: 0 0 240px; overflow-y: auto; font-size: 12px; }
  .technology-tree__panel h4 { margin: 0 0 4px; }
  .technology-tree__field { display: flex; flex-direction: column; gap: 2px; margin-bottom: 6px; }
  .technology-tree__panel ul { margin: 2px 0 8px; padding-left: 14px; }
  .technology-tree__panel button.link { border: none; background: none; padding: 0; color: inherit; text-decoration: underline; cursor: pointer; text-align: left; }
  .technology-tree__met { opacity: 0.55; }
  .technology-tree__legend { display: grid; grid-template-columns: auto 1fr; gap: 2px 6px; align-items: center; margin-top: 8px; }
  .technology-tree__swatch { width: 10px; height: 10px; border-radius: 50%; }
  @media (max-width: 700px) { .technology-tree { flex-direction: column; } .technology-tree__panel { flex-basis: auto; } }
`;

interface StateOption {
  id: number;
  name: string;
}

function listStates(): StateOption[] {
  return (worldContext.pack?.states ?? [])
    .filter(state => state?.i && !state.removed)
    .map(state => ({ id: state.i, name: state.name || `State ${state.i}` }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The State with the most technology stages reached — the most interesting default to look at. */
function mostAdvancedState(states: readonly StateOption[]): number | null {
  let best: { id: number; score: number } | null = null;
  for (const state of states) {
    let score = 0;
    for (const def of TECHNOLOGY_DEFINITIONS) score += SHOWN_STAGES.indexOf(cap(getTechnologyStage(def.id, state.id)));
    if (!best || score > best.score) best = { id: state.id, score };
  }
  return best?.id ?? null;
}

const cap = (stage: TechnologyStage): TechnologyStage => (stage === "diffused" ? "adopted" : stage);

export const TechnologyTreeDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has(DIALOG_ID));
  const stateId = useTechnologyTreeState(state => state.stateId);
  const setStateId = useTechnologyTreeState(state => state.setStateId);
  const requestedFocusId = useTechnologyTreeState(state => state.requestedFocusId);
  const consumeFocus = useTechnologyTreeState(state => state.consumeFocus);
  const canvasRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<TechTree3dView | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [domainFilter, setDomainFilter] = useState<string>("");
  const [eraFilter, setEraFilter] = useState<TechnologyEraBand | null>(null);
  const [revision, setRevision] = useState(0);

  const graph = useMemo(() => buildTechnologyGraph(TECHNOLOGY_DEFINITIONS), []);
  const labelOf = (id: string) =>
    t(`dialogs.technology.catalog.${id}`, { defaultValue: TECHNOLOGY_DEFINITION_BY_ID.get(id)?.label ?? id });

  // Stages change as the simulation advances; re-read them while the dialog is open.
  useEffect(() => {
    if (!isOpen) return;
    const onAdvanced = () => setRevision(value => value + 1);
    document.addEventListener("fmg:time-advanced", onAdvanced);
    document.addEventListener("fmg:simulation-updated", onAdvanced);
    return () => {
      document.removeEventListener("fmg:time-advanced", onAdvanced);
      document.removeEventListener("fmg:simulation-updated", onAdvanced);
    };
  }, [isOpen]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision re-reads the world's States after the simulation advances.
  const states = useMemo(() => (isOpen ? listStates() : []), [isOpen, revision]);

  // Keep the chosen State valid for this map; default to the most advanced one.
  useEffect(() => {
    if (!isOpen) return;
    if (stateId === NO_STATE || (stateId !== null && states.some(state => state.id === stateId))) return;
    setStateId(mostAdvancedState(states));
  }, [isOpen, stateId, states, setStateId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: worldGates follow the map; revision tracks map/simulation changes.
  const inactive = useMemo(() => {
    const active = new Set(getActiveTechnologyDefinitions(currentTechnologyWorldGates()).map(def => def.id));
    return new Set(TECHNOLOGY_DEFINITIONS.filter(def => !active.has(def.id)).map(def => def.id));
  }, [isOpen, revision]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision re-reads stages after the simulation advances.
  const stages = useMemo(() => {
    if (stateId === null || stateId === NO_STATE) return null;
    return new Map(TECHNOLOGY_DEFINITIONS.map(def => [def.id, getTechnologyStage(def.id, stateId)]));
  }, [stateId, revision]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision re-reads abandonment after the simulation advances.
  const abandonment = useMemo(() => {
    if (stateId === null || stateId === NO_STATE) return null;
    return new Map(
      getTechnologyProgressEntries()
        .filter(entry => entry.ownerId === stateId && entry.abandonment)
        .map(entry => [entry.technologyId, entry.abandonment ?? 0])
    );
  }, [stateId, revision]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: unlocks follow the map's military units and Goods catalogue.
  const unlocksByTechnology = useMemo(() => {
    const byId = new Map<string, TechnologyUnlock[]>();
    for (const unlock of listTechnologyUnlocks(worldContext.options?.military ?? [])) {
      const list = byId.get(unlock.technologyId) ?? [];
      list.push(unlock);
      byId.set(unlock.technologyId, list);
    }
    return byId;
  }, [isOpen, revision]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: labels follow the language when the dialog reopens; rebuilding the WebGL view on every render would be wasteful.
  useEffect(() => {
    if (!isOpen) return;
    const container = canvasRef.current;
    if (!container) return;
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    setStatus("loading");

    import("../technologyTree/techTree3dView")
      .then(({ createTechTree3dView }) => {
        if (cancelled) return;
        const view = createTechTree3dView(container, {
          graph,
          domainOrder: TECHNOLOGY_DOMAINS,
          domainColors: TECHNOLOGY_DOMAIN_COLORS,
          labelOf,
          eraLabelOf: era => t(`dialogs.technology.eras.${era}`),
          onSelect: setSelectedId
        });
        viewRef.current = view;
        view.resize(container.clientWidth, container.clientHeight);
        observer = new ResizeObserver(() => view.resize(container.clientWidth, container.clientHeight));
        observer.observe(container);
        setStatus("ready");
      })
      .catch(error => {
        console.error("Technology tree failed to start", error);
        if (!cancelled) setStatus("error");
      });

    return () => {
      cancelled = true;
      observer?.disconnect();
      viewRef.current?.dispose();
      viewRef.current = null;
      setSelectedId(null);
    };
  }, [isOpen, graph]);

  useEffect(() => {
    if (status !== "ready") return;
    viewRef.current?.setAppearance({
      stageOf: stages ? id => stages.get(id) ?? "locked" : undefined,
      abandonmentOf: abandonment ? id => abandonment.get(id) ?? 0 : undefined,
      matches:
        domainFilter || eraFilter !== null
          ? id => {
              const def = TECHNOLOGY_DEFINITION_BY_ID.get(id);
              return (!domainFilter || def?.domain === domainFilter) && (eraFilter === null || def?.era === eraFilter);
            }
          : undefined
    });
  }, [status, stages, abandonment, domainFilter, eraFilter]);

  useEffect(() => {
    if (status !== "ready" || !requestedFocusId) return;
    viewRef.current?.focus(requestedFocusId);
    consumeFocus();
  }, [status, requestedFocusId, consumeFocus]);

  const selected = selectedId ? TECHNOLOGY_DEFINITION_BY_ID.get(selectedId) : undefined;
  const successors = useMemo(
    () => (selectedId ? TECHNOLOGY_DEFINITIONS.filter(d => d.prerequisites.includes(selectedId)).map(d => d.id) : []),
    [selectedId]
  );
  const supersedes = selectedId
    ? TECHNOLOGY_DEFINITIONS.filter(d => d.supersededBy?.some(gate => gate.id === selectedId)).map(d => d.id)
    : [];
  const selectedStage = selectedId && stages ? (stages.get(selectedId) ?? "locked") : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision re-reads the gate after the simulation advances.
  const gateLines = useMemo(() => {
    if (!selectedId || stateId === null || !selectedStage || selectedStage === "diffused") return [];
    if (inactive.has(selectedId)) return [];
    // Only the stages still ahead: lines read "unmet <stage> …".
    const ahead = new Set(TECHNOLOGY_STAGES.slice(TECHNOLOGY_STAGES.indexOf(selectedStage) + 1));
    return explainTechnologyGate(stateId, selectedId).filter(line => {
      const [prefix, stage] = line.split(" ");
      return prefix === "unmet" && ahead.has(stage as TechnologyStage);
    });
  }, [selectedId, stateId, selectedStage, inactive, revision]);

  const pickOptions = TECHNOLOGY_DEFINITIONS.map(d => ({ id: d.id, label: labelOf(d.id) })).sort((a, b) =>
    a.label.localeCompare(b.label)
  );

  if (!isOpen) return null;

  const techList = (ids: readonly string[]) =>
    ids.length ? (
      <ul>
        {ids.map(id => (
          <li key={id}>
            <button type="button" className="link" onClick={() => viewRef.current?.focus(id)}>
              {labelOf(id)}
            </button>
            {stages ? ` (${t(`dialogs.technology.stages.${stages.get(id) ?? "locked"}`)})` : null}
          </li>
        ))}
      </ul>
    ) : (
      <p>{t("dialogs.technologyTree.none")}</p>
    );

  const unlockList = (unlocks: readonly TechnologyUnlock[]) => (
    <ul>
      {unlocks.map(unlock => {
        const met = selectedStage !== null && isTechnologyStageAtLeast(selectedStage, unlock.minimum);
        return (
          <li
            key={`${unlock.kind}:${unlock.label}:${unlock.minimum}`}
            className={met ? "technology-tree__met" : undefined}
          >
            {unlock.icon ? `${unlock.icon} ` : ""}
            {unlock.label} —{" "}
            {t("dialogs.technologyTree.from", { stage: t(`dialogs.technology.stages.${unlock.minimum}`) })}
            {met ? ` ✓` : ""}
          </li>
        );
      })}
    </ul>
  );

  const selectedUnlocks = selectedId ? (unlocksByTechnology.get(selectedId) ?? []) : [];
  const militaryUnlocks = selectedUnlocks.filter(unlock => unlock.kind === "militaryUnit");
  const goodUnlocks = selectedUnlocks.filter(unlock => unlock.kind === "good");

  return (
    <Dialog isOpen={isOpen} title={t("dialogs.titles.technologyTree")} onClose={() => closeDialog(DIALOG_ID)}>
      <style>{localStyle}</style>
      <div className="technology-tree">
        <div className="technology-tree__canvas">
          {/* 3d-force-graph owns this node's children; React must not render into it. */}
          <div className="technology-tree__mount" ref={canvasRef} />
          {status !== "ready" && (
            <div className="technology-tree__status">
              {status === "loading" ? t("dialogs.technologyTree.loading") : t("dialogs.technologyTree.failed")}
            </div>
          )}
        </div>
        <div className="technology-tree__panel">
          <label className="technology-tree__field">
            {t("dialogs.technologyTree.state")}
            <select
              id="technologyTreeState"
              value={stateId ? stateId : ""}
              onChange={event => setStateId(event.target.value ? Number(event.target.value) : NO_STATE)}
            >
              <option value="">{t("dialogs.technologyTree.noState")}</option>
              {states.map(state => (
                <option key={state.id} value={state.id}>
                  {state.name}
                </option>
              ))}
            </select>
          </label>
          <label className="technology-tree__field">
            {t("dialogs.technologyTree.domain")}
            <select
              id="technologyTreeDomain"
              value={domainFilter}
              onChange={event => setDomainFilter(event.target.value)}
            >
              <option value="">{t("dialogs.technologyTree.anyDomain")}</option>
              {TECHNOLOGY_DOMAINS.map(domain => (
                <option key={domain} value={domain}>
                  {t(`dialogs.technologyTree.domains.${domain}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="technology-tree__field">
            {t("dialogs.technologyTree.era")}
            <select
              id="technologyTreeEra"
              value={eraFilter ?? ""}
              onChange={event =>
                setEraFilter(event.target.value === "" ? null : (Number(event.target.value) as TechnologyEraBand))
              }
            >
              <option value="">{t("dialogs.technologyTree.anyEra")}</option>
              {ERA_OPTIONS.map(era => (
                <option key={era} value={era}>
                  {t(`dialogs.technology.eras.${era}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="technology-tree__field">
            {t("dialogs.technologyTree.pick")}
            <select
              id="technologyTreePick"
              value={selectedId ?? ""}
              disabled={status !== "ready"}
              onChange={event => viewRef.current?.focus(event.target.value || null)}
            >
              <option value="">{t("dialogs.technologyTree.all")}</option>
              {pickOptions.map(option => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          {selected ? (
            <div id="technologyTreeDetails">
              <h4>{labelOf(selected.id)}</h4>
              <p id="technologyTreeEffect">
                {t(`dialogs.technologyTree.effects.${selected.id}`, { defaultValue: "" })}
              </p>
              <p>
                {t("dialogs.technologyTree.era")}: {t(`dialogs.technology.eras.${selected.era}`)}
                <br />
                {t("dialogs.technologyTree.domain")}: {t(`dialogs.technologyTree.domains.${selected.domain}`)}
                {selectedStage ? (
                  <>
                    <br />
                    {t("dialogs.technologyTree.stage")}: {t(`dialogs.technology.stages.${selectedStage}`)}
                  </>
                ) : null}
              </p>
              {inactive.has(selected.id) ? <p>{t("dialogs.technologyTree.inactive")}</p> : null}
              {selected.validity && selected.validity !== "sound" ? (
                <p id="technologyTreeValidity">
                  {t(`dialogs.technologyTree.validity.${selected.validity}`)}
                  {selectedStage && stateId ? (
                    <>
                      <br />
                      {t("dialogs.technologyTree.practice", {
                        share: Math.round(
                          practiceShare(
                            getTechnologyAdoptionShare({ id: selected.id, minimum: "adopted" }, stateId),
                            abandonment?.get(selected.id)
                          ) * 100
                        )
                      })}
                    </>
                  ) : null}
                </p>
              ) : null}
              {selected.supersededBy?.length ? (
                <>
                  <strong>{t("dialogs.technologyTree.supersededBy")}</strong>
                  {techList(selected.supersededBy.map(gate => gate.id))}
                </>
              ) : null}
              {supersedes.length ? (
                <>
                  <strong>{t("dialogs.technologyTree.supersedes")}</strong>
                  {techList(supersedes)}
                </>
              ) : null}
              {gateLines.length ? (
                <>
                  <strong>{t("dialogs.technologyTree.unmet")}</strong>
                  <ul id="technologyTreeGate">
                    {gateLines.map(line => (
                      <li key={line}>{line.slice("unmet ".length)}</li>
                    ))}
                  </ul>
                </>
              ) : null}
              {militaryUnlocks.length ? (
                <>
                  <strong>{t("dialogs.technologyTree.militaryUnits")}</strong>
                  {unlockList(militaryUnlocks)}
                </>
              ) : null}
              {goodUnlocks.length ? (
                <>
                  <strong>{t("dialogs.technologyTree.goods")}</strong>
                  {unlockList(goodUnlocks)}
                </>
              ) : null}
              <strong>{t("dialogs.technologyTree.prerequisites")}</strong>
              {techList(selected.prerequisites)}
              <strong>{t("dialogs.technologyTree.successors")}</strong>
              {techList(successors)}
            </div>
          ) : (
            <p>{t("dialogs.technologyTree.hint")}</p>
          )}
          <div className="technology-tree__legend">
            {TECHNOLOGY_DOMAINS.map(domain => (
              <span key={domain} style={{ display: "contents" }}>
                <span className="technology-tree__swatch" style={{ background: TECHNOLOGY_DOMAIN_COLORS[domain] }} />
                <span>{t(`dialogs.technologyTree.domains.${domain}`)}</span>
              </span>
            ))}
          </div>
          {stages ? (
            <div className="technology-tree__legend">
              {SHOWN_STAGES.map(stage => (
                <span key={stage} style={{ display: "contents" }}>
                  <span
                    className="technology-tree__swatch"
                    style={{ background: stageTint(TECHNOLOGY_DOMAIN_COLORS.metallurgy, stage) }}
                  />
                  <span>{t(`dialogs.technology.stages.${stage}`)}</span>
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
};
