import { useVirtualizer } from "@tanstack/react-virtual";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { zoomTo } from "@/actions";
import { simulationContext } from "@/context/simulationContext";
import { worldContext } from "@/context/worldContext";
import { openChronicleFile } from "@/controllers/chronicleImport";
import { clearHistoryArrows, drawHistoryArrows, highlightHistoryArrow } from "@/controllers/diplomacy-history-renderer";
import { dialogStore } from "@/store/dialogState";
import { diplomacyHistoryDialogStore, useDiplomacyHistoryDialogState } from "@/store/diplomacyHistoryDialogState";
import { warDetailsDialogStore } from "@/store/warDetailsDialogState";
import type { ChronicleEvent, WarDetails } from "@/types/models";
import { Dialog } from "./Dialog";

const DIALOG_ID = "diplomacyHistory";

// A chronicle group is `[name, event, event, ...]` — the first entry is always the plain-text
// group name (war/skirmish/siege), the rest are ChronicleEvent objects. Header rows must never
// consume a number in the "#" column: that column is meant to match the numbers the map draws
// next to the city-to-city arrows, and drawHistoryArrows() only numbers actual events.
type HistoryRow =
  | { kind: "header"; groupIdx: number; entryIdx: number; text: string }
  | { kind: "event"; groupIdx: number; entryIdx: number; event: ChronicleEvent; number: number };

export const DiplomacyHistoryDialog: React.FC = () => {
  const { t } = useTranslation();
  const isOpen = useDiplomacyHistoryDialogState(s => s.isOpen);
  const chronicle = useDiplomacyHistoryDialogState(s => s.chronicle);
  // Live calendar year — not Options generation year (P2-10).
  const [currentYear, setCurrentYear] = useState(() => simulationContext.currentYear);
  const [currentEra, setCurrentEra] = useState(() => simulationContext.era);
  useEffect(() => {
    const onSimulationUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ currentYear?: number; era?: string }>).detail;
      if (typeof detail?.currentYear === "number") setCurrentYear(detail.currentYear);
      if (typeof detail?.era === "string") setCurrentEra(detail.era);
    };
    document.addEventListener("fmg:simulation-updated", onSimulationUpdated);
    return () => document.removeEventListener("fmg:simulation-updated", onSimulationUpdated);
  }, []);
  // Empty string / missing words must not call toUpperCase on undefined (pre-clock init).
  const currentEraShort =
    currentEra
      ?.split(/\s+/)
      .filter(Boolean)
      .map(w => w[0]?.toUpperCase() ?? "")
      .join("") || "E";
  const containerRef = useRef<HTMLDivElement>(null);
  const parentRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const close = () => diplomacyHistoryDialogStore.getState().close();
  const { onSave, onClear, onChange } = diplomacyHistoryDialogStore.getState();

  // Flatten the chronicle (groups of [name, event, event, ...]) into a single row list, numbering
  // only the event rows. This is both what the virtualizer indexes and the single source of truth
  // for the "#" column, so the table row numbers stay aligned with drawHistoryArrows()'s numbering.
  const rows = useMemo(() => {
    if (!isOpen) return [];
    const result: HistoryRow[] = [];
    let eventNumber = 0;
    chronicle.forEach((group, groupIdx) => {
      group.forEach((line: string | ChronicleEvent, entryIdx: number) => {
        if (typeof line === "object") {
          eventNumber += 1;
          result.push({ kind: "event", groupIdx, entryIdx, event: line, number: eventNumber });
        } else if (entryIdx === 0) {
          result.push({ kind: "header", groupIdx, entryIdx, text: line });
        } else {
          // If a non-header line became a string in legacy/modified data, recover it as an event
          eventNumber += 1;
          const prevEvent = group.find((item): item is ChronicleEvent => typeof item === "object");
          const recoveredEvent: ChronicleEvent = {
            id: `recovered-${groupIdx}-${entryIdx}`,
            yearsAgo: prevEvent?.yearsAgo ?? 1,
            from: prevEvent?.from ?? 0,
            to: prevEvent?.to ?? 0,
            action: "diplomatic action",
            rawText: line,
            warId: prevEvent?.warId
          };
          result.push({ kind: "event", groupIdx, entryIdx, event: recoveredEvent, number: eventNumber });
        }
      });
    });
    return result;
  }, [chronicle, isOpen]);

  const validEvents = useMemo(
    () => rows.filter((row): row is Extract<HistoryRow, { kind: "event" }> => row.kind === "event").map(r => r.event),
    [rows]
  );

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 32,
    overscan: 10
  });

  const virtualItems = rowVirtualizer.getVirtualItems();
  const paddingTop = virtualItems.length > 0 ? virtualItems[0].start : 0;
  const paddingBottom =
    virtualItems.length > 0 ? rowVirtualizer.getTotalSize() - virtualItems[virtualItems.length - 1].end : 0;

  useEffect(() => {
    if (isOpen) {
      drawHistoryArrows(validEvents);
    } else {
      clearHistoryArrows();
    }
    return () => clearHistoryArrows();
  }, [isOpen, validEvents]);

  useEffect(() => {
    if (!isOpen) return;
    dialogStore.getState().openDialog(DIALOG_ID, { onClose: () => diplomacyHistoryDialogStore.getState().close() });
    return () => {
      dialogStore.getState().closeDialog(DIALOG_ID);
    };
  }, [isOpen]);

  // Builds the exported text straight from the chronicle data rather than the DOM: with
  // virtualization only the visible rows are ever mounted, so reading containerRef.innerText
  // would silently drop every row currently scrolled out of view.
  const buildHistoryText = () => {
    const states = worldContext.pack?.states;
    const lines = rows.map(row => {
      if (row.kind === "header") return `\t-\t-\t-\t${row.text}`;
      const { event, number } = row;
      const year = `${(currentYear ?? 100) - event.yearsAgo} ${currentEraShort}`;
      const from = states?.[event.from]?.name || event.from;
      const to = states?.[event.to]?.name || event.to;
      return `${number}\t${year}\t${from}\t${to}\t${event.rawText}`;
    });
    return ["#\tEra & Year\tFrom\tTo\tAction", ...lines].join("\n");
  };

  const findWarDetails = (row: HistoryRow): WarDetails | undefined => {
    const states = worldContext.pack?.states;
    if (!Array.isArray(states)) return undefined;

    let targetWarId = row.kind === "event" ? row.event.warId : undefined;
    if (!targetWarId) {
      const group = chronicle[row.groupIdx];
      if (group) {
        const foundEvent = group.find((item): item is ChronicleEvent => typeof item === "object" && !!item.warId);
        if (foundEvent) targetWarId = foundEvent.warId;
      }
    }

    if (targetWarId) {
      for (const s of states) {
        if (!s?.i || s.removed || !s.campaigns) continue;
        const c = s.campaigns.find(camp => camp.details?.id === targetWarId);
        if (c?.details) return c.details;
      }
    }

    const warName =
      row.kind === "header"
        ? row.text
        : typeof chronicle[row.groupIdx]?.[0] === "string"
          ? (chronicle[row.groupIdx][0] as string)
          : undefined;
    if (warName) {
      for (const s of states) {
        if (!s?.i || s.removed || !s.campaigns) continue;
        const c = s.campaigns.find(camp => camp.name === warName && camp.details);
        if (c?.details) return c.details;
      }
    }
    return undefined;
  };

  const save = () => {
    // Empty chronicle is a contentEditable. innerText keeps the visible line breaks; textContent keeps the zero-width spacer.
    // biome-ignore lint/performance/useDomNodeTextContent: rendered text of the editable placeholder, not the virtualized table
    const text = chronicle.length === 0 ? (containerRef.current?.innerText ?? "") : buildHistoryText();
    onSave(text.replace(/\n/g, "\r\n"));
    close();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (file) void openChronicleFile(file);
  };

  const clear = () => {
    onClear();
    close();
  };

  if (!isOpen) return null;

  return (
    <Dialog
      isOpen={isOpen}
      title={t("dialogs.titles.diplomacyHistory")}
      onClose={close}
      buttons={[
        { label: t("dialogs.diplomacyHistory.import"), onClick: () => fileInputRef.current?.click() },
        { label: t("common.save"), onClick: save },
        { label: t("common.clear"), onClick: clear },
        { label: t("common.close"), onClick: close }
      ]}
    >
      <input
        ref={fileInputRef}
        id="chronicleToImport"
        type="file"
        accept=".geojson,.json,application/json"
        className="d-none"
        onChange={handleFileChange}
      />
      <div autoCorrect="off" spellCheck={false}>
        {chronicle.length === 0 ? (
          <div ref={containerRef}>
            <div
              contentEditable
              suppressContentEditableWarning
              data-id="0-0"
              onBlur={e => onChange(0, 0, e.currentTarget.textContent ?? "")}
            >
              {t("dialogs.diplomacyHistory.noHistoricalRecords")}
            </div>
            {"​"}
          </div>
        ) : (
          <div ref={parentRef} style={{ maxHeight: "50vh", overflow: "auto" }}>
            <table className="fmg-table">
              <thead>
                <tr>
                  <th className="numeric">#</th>
                  <th>{t("dialogs.diplomacyHistory.eraYear")}</th>
                  <th>{t("dialogs.diplomacyHistory.from")}</th>
                  <th>To</th>
                  <th>{t("dialogs.diplomacyHistory.action")}</th>
                </tr>
              </thead>
              <tbody>
                {paddingTop > 0 && (
                  <tr>
                    <td colSpan={5} style={{ height: `${paddingTop}px`, padding: 0, border: "none" }} />
                  </tr>
                )}
                {virtualItems.map(virtualRow => {
                  const row = rows[virtualRow.index];
                  const isEvent = row.kind === "event";
                  const rawText = isEvent ? row.event.rawText : row.text;
                  const warDetails = findWarDetails(row);

                  const textCell = (
                    <div
                      contentEditable
                      suppressContentEditableWarning
                      data-id={`${row.groupIdx}-${row.entryIdx}`}
                      style={!isEvent ? { fontWeight: "bold" } : undefined}
                      onBlur={e => onChange(row.groupIdx, row.entryIdx, e.currentTarget.textContent ?? "")}
                    >
                      {rawText}
                    </div>
                  );

                  return (
                    <tr
                      key={`${row.groupIdx}-${row.entryIdx}`}
                      ref={rowVirtualizer.measureElement}
                      data-index={virtualRow.index}
                      onMouseEnter={() => isEvent && highlightHistoryArrow(row.event.id, row.event.from, row.event.to)}
                      onMouseLeave={() => isEvent && highlightHistoryArrow("")}
                    >
                      <td className="numeric">{isEvent ? row.number : ""}</td>
                      <td>{isEvent ? `${(currentYear ?? 100) - row.event.yearsAgo} ${currentEraShort}` : "-"}</td>
                      <td>{isEvent ? worldContext.pack?.states?.[row.event.from]?.name || row.event.from : "-"}</td>
                      <td>{isEvent ? worldContext.pack?.states?.[row.event.to]?.name || row.event.to : "-"}</td>
                      <td>
                        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                          <div style={{ flex: 1 }}>{textCell}</div>
                          {!isEvent && warDetails && (
                            <button
                              type="button"
                              title={t("dialogs.diplomacyHistory.viewWarDetailsCoalition")}
                              style={{
                                padding: "2px 8px",
                                fontSize: "0.78em",
                                cursor: "pointer",
                                background: "#3182ce",
                                color: "#ffffff",
                                border: "none",
                                borderRadius: "4px",
                                whiteSpace: "nowrap",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px"
                              }}
                              onClick={() => warDetailsDialogStore.getState().open(warDetails)}
                            >
                              {t("dialogs.diplomacyHistory.details")}
                            </button>
                          )}
                          {isEvent && warDetails && (
                            <span
                              title={t("dialogs.diplomacyHistory.viewWarDetails")}
                              style={{ cursor: "pointer", opacity: 0.8, fontSize: "0.9em" }}
                              onClick={() => warDetailsDialogStore.getState().open(warDetails)}
                            >
                              ⚔️
                            </span>
                          )}
                          {isEvent && row.event.toBurg !== undefined && (
                            <span
                              className="icon-search"
                              title={
                                worldContext.pack?.burgs?.[row.event.toBurg]
                                  ? t("dialogs.diplomacyHistory.zoomTargetCity", {
                                      name: worldContext.pack.burgs[row.event.toBurg].name
                                    })
                                  : t("dialogs.diplomacyHistory.zoomCity")
                              }
                              style={{ cursor: "pointer" }}
                              onClick={() => {
                                const burg = worldContext.pack?.burgs?.[row.event.toBurg!];
                                if (burg) zoomTo(burg.x, burg.y, 8, 1000);
                              }}
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {paddingBottom > 0 && (
                  <tr>
                    <td colSpan={5} style={{ height: `${paddingBottom}px`, padding: 0, border: "none" }} />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="info-line">{t("dialogs.diplomacyHistory.typeEditPressEnter")}</div>
    </Dialog>
  );
};
