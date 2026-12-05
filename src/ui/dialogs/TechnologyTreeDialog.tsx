/**
 * 3D technology tree (docs/plan/technology-tree-and-erroneous-knowledge.md §3).
 * Phase 0b prototype: every technology, colored by domain, time pinned to x; click to focus.
 */

import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { TECHNOLOGY_DEFINITION_BY_ID, TECHNOLOGY_DEFINITIONS } from "../../generators/technologyDefinitions";
import { TECHNOLOGY_DOMAINS } from "../../generators/technologyTypes";
import { useDialogState } from "../../store/dialogState";
import { TECHNOLOGY_DOMAIN_COLORS } from "../technologyTree/domainColors";
import { buildTechnologyGraph } from "../technologyTree/layout/technologyGraph";
import type { TechTree3dView } from "../technologyTree/techTree3dView";
import { Dialog } from "./Dialog";
import { closeDialog } from "./dialogService";

const DIALOG_ID = "technologyTree";

const localStyle = `
  .technology-tree { display: flex; gap: 8px; width: min(1040px, 78vw); height: min(720px, 72vh); }
  .technology-tree__canvas { position: relative; flex: 1 1 auto; min-width: 0; border-radius: 4px; overflow: hidden; background: #0f1420; }
  .technology-tree__mount { position: absolute; inset: 0; }
  .technology-tree__status { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #c8d0dc; }
  .technology-tree__panel { flex: 0 0 240px; overflow-y: auto; font-size: 12px; }
  .technology-tree__panel h4 { margin: 0 0 4px; }
  .technology-tree__pick { display: flex; flex-direction: column; gap: 2px; margin-bottom: 8px; }
  .technology-tree__panel ul { margin: 2px 0 8px; padding-left: 14px; }
  .technology-tree__panel button.link { border: none; background: none; padding: 0; color: inherit; text-decoration: underline; cursor: pointer; text-align: left; }
  .technology-tree__legend { display: grid; grid-template-columns: auto 1fr; gap: 2px 6px; align-items: center; margin-top: 8px; }
  .technology-tree__swatch { width: 10px; height: 10px; border-radius: 50%; }
  @media (max-width: 700px) { .technology-tree { flex-direction: column; } .technology-tree__panel { flex-basis: auto; } }
`;

export const TechnologyTreeDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDialogState(state => state.openDialogs.has(DIALOG_ID));
  const canvasRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<TechTree3dView | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const graph = useMemo(() => buildTechnologyGraph(TECHNOLOGY_DEFINITIONS), []);
  const labelOf = (id: string) =>
    t(`dialogs.technology.catalog.${id}`, { defaultValue: TECHNOLOGY_DEFINITION_BY_ID.get(id)?.label ?? id });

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

  const selected = selectedId ? TECHNOLOGY_DEFINITION_BY_ID.get(selectedId) : undefined;
  const successors = useMemo(
    () => (selectedId ? TECHNOLOGY_DEFINITIONS.filter(d => d.prerequisites.includes(selectedId)).map(d => d.id) : []),
    [selectedId]
  );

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
          </li>
        ))}
      </ul>
    ) : (
      <p>{t("dialogs.technologyTree.none")}</p>
    );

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
          <label className="technology-tree__pick">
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
            <>
              <h4>{labelOf(selected.id)}</h4>
              <p>
                {t("dialogs.technologyTree.era")}: {t(`dialogs.technology.eras.${selected.era}`)}
                <br />
                {t("dialogs.technologyTree.domain")}: {t(`dialogs.technologyTree.domains.${selected.domain}`)}
              </p>
              <strong>{t("dialogs.technologyTree.prerequisites")}</strong>
              {techList(selected.prerequisites)}
              <strong>{t("dialogs.technologyTree.successors")}</strong>
              {techList(successors)}
            </>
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
        </div>
      </div>
    </Dialog>
  );
};
