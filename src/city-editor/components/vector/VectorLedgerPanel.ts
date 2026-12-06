import {
  addVectorLedgerRiver,
  addVectorLedgerZone,
  removeVectorLedgerRiver,
  removeVectorLedgerZone,
  vectorLedgerAvailable,
  vectorLedgerEntries
} from "@/city-editor/generators/vector/editing/ledger";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { LandZone } from "@/city-editor/types/freeformCity";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";

const text = (key: string) => editorText(`cityEditor.vector.ledger.${key}` as EditorMessageKey);
const meshText = (key: string) => editorText(`cityEditor.messages.${key}` as EditorMessageKey);

/**
 * The Freeform ledger of the meshless editor (P9k-3), as the mesh editor's ledger tool: rivers and park, farm and
 * forest zones drawn by clicking on the map onto hand-graded ground, listed and removed.
 */
export function createVectorLedgerPanel(
  scope: EditorLifetime,
  parent: HTMLElement,
  map: HTMLElement,
  read: () => VectorCityDocument,
  commit: (doc: VectorCityDocument, label: string) => void,
  /** Read-only current document; never mutated. */
  peek: () => Readonly<VectorCityDocument> = read
) {
  const box = document.createElement("details"),
    summary = document.createElement("summary"),
    status = document.createElement("output");
  box.dataset.vectorLedger = "";
  summary.textContent = text("title");
  box.append(summary);
  parent.append(box);
  const body = document.createElement("div");
  body.style.cssText = "display:flex;flex-direction:column;gap:6px";
  box.append(body);
  const labelled = <T extends HTMLElement>(title: string, control: T, field: string) => {
    const label = document.createElement("label");
    control.dataset.ledgerField = field;
    label.append(title, control);
    body.append(label);
    return { control, label };
  };
  const fail = (error: unknown) => {
    const code = error instanceof Error ? error.message : String(error),
      key = `cityEditor.vector.ledger.errors.${code}` as EditorMessageKey,
      message = editorText(key);
    status.textContent = `${text("failed")} ${message === key ? code : message}`;
  };
  const button = (title: string, action: string, run: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = title;
    b.dataset.ledgerAction = action;
    body.append(b);
    scope.listen(b, "click", () => {
      try {
        run();
      } catch (error) {
        fail(error);
      }
    });
    return b;
  };
  const tool = labelled(text("tool"), document.createElement("select"), "tool").control;
  tool.add(new Option(text("river"), "river"));
  tool.add(new Option(text("zone"), "zone"));
  const widthInput = document.createElement("input");
  widthInput.type = "number";
  widthInput.min = "1";
  widthInput.max = "80";
  widthInput.step = "0.5";
  widthInput.value = "8";
  const width = labelled(meshText("freeRiverWidth"), widthInput, "width");
  const kind = labelled(meshText("zoneKind"), document.createElement("select"), "kind");
  for (const [value, key] of [
    ["park", "zonePark"],
    ["farm", "zoneFarm"],
    ["forest", "zoneForest"]
  ] as const)
    kind.control.add(new Option(meshText(key), value));
  const syncTool = () => {
    width.label.hidden = tool.value !== "river";
    kind.label.hidden = tool.value !== "zone";
    hint.textContent = text(tool.value === "river" ? "riverHint" : "zoneHint");
  };
  // Points are drafted on the map; nothing enters the document until the drawing is finished.
  let drawing = false,
    points: Point[] = [];
  const clearDraft = () => {
    drawing = false;
    points = [];
    map.style.cursor = "";
    map.querySelector("[data-ledger-draft]")?.remove();
  };
  scope.own(clearDraft);
  const drawDraft = () => {
    const svg = map.querySelector("svg");
    if (!svg) return;
    let line = svg.querySelector("[data-ledger-draft]");
    if (!line) {
      line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      line.setAttribute("data-ledger-draft", "");
      line.setAttribute("fill", "none");
      line.setAttribute("stroke", tool.value === "river" ? "#3c7fb0" : "#5b8a3c");
      line.setAttribute("stroke-width", "1.5");
      line.setAttribute("vector-effect", "non-scaling-stroke");
      line.setAttribute("pointer-events", "none");
      svg.append(line);
    }
    const shown = tool.value === "zone" && points.length > 2 ? [...points, points[0]] : points;
    line.setAttribute("points", shown.map(p => `${p[0]},${-p[1]}`).join(" "));
  };
  scope.listen(tool, "change", () => {
    clearDraft();
    syncTool();
  });
  button(text("draw"), "draw", () => {
    if (!vectorLedgerAvailable(peek())) throw Error("ledger-ground");
    clearDraft();
    drawing = true;
    map.style.cursor = "crosshair";
    status.textContent = text("drawing");
  });
  scope.listen(
    map,
    "pointerdown",
    event => {
      if (!drawing || event.button !== 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (points.length >= 512) return;
      const matrix = map.querySelector("svg")?.getScreenCTM?.();
      if (!matrix) return;
      const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      points.push([Math.round(p.x * 100) / 100, Math.round(-p.y * 100) / 100]);
      drawDraft();
      status.textContent = `${text("drawing")} ${points.length}`;
    },
    { capture: true }
  );
  button(text("finish"), "finish", () => {
    if (!drawing) return;
    const drawn = [...points];
    clearDraft();
    if (tool.value === "river") {
      const { document: next } = addVectorLedgerRiver(read(), drawn, Number(widthInput.value));
      commit(next, text("river"));
    } else {
      const { document: next } = addVectorLedgerZone(read(), kind.control.value as LandZone["kind"], drawn);
      commit(next, text("zone"));
    }
    status.textContent = text("ready");
  });
  button(text("cancel"), "cancel", () => {
    clearDraft();
    status.textContent = "";
  });
  const entries = labelled(text("entries"), document.createElement("select"), "entries").control;
  const remove = button(text("remove"), "remove", () => {
    const [type, id] = entries.value.split("\n");
    if (!id) return;
    commit(type === "river" ? removeVectorLedgerRiver(read(), id) : removeVectorLedgerZone(read(), id), text("remove"));
    status.textContent = "";
  });
  const hint = document.createElement("p");
  body.append(hint, status);
  syncTool();
  return {
    refresh() {
      const doc = peek(),
        available = vectorLedgerAvailable(doc);
      box.dataset.ledgerAvailable = String(available);
      const { rivers, zones } = vectorLedgerEntries(doc),
        previous = entries.value;
      entries.replaceChildren(
        ...rivers.map((id, i) => new Option(`${text("river")} ${i + 1} (${id})`, `river\n${id}`)),
        ...zones.map(
          (z, i) =>
            new Option(
              `${meshText(z.kind === "park" ? "zonePark" : z.kind === "farm" ? "zoneFarm" : "zoneForest")} ${i + 1} (${z.id})`,
              `zone\n${z.id}`
            )
        )
      );
      if (Array.from(entries.options).some(o => o.value === previous)) entries.value = previous;
      remove.disabled = !entries.value;
      if (!available) status.textContent = text("errors.ledger-ground");
      else if (status.textContent === text("errors.ledger-ground")) status.textContent = "";
    }
  };
}
