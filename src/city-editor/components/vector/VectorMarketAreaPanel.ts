import { placementCatalog } from "@/buildings/placementModels";
import { MARKET_HALL_IDS } from "@/city-editor/generators/designatedMarket";
import {
  addVectorMarketArea,
  isVectorMarketArea,
  removeVectorMarketArea,
  setVectorMarketAreaActivity,
  type VectorMarketAreaDraft,
  vectorHallFrontCenter,
  vectorMarketRectangle
} from "@/city-editor/generators/vector/editing/marketAreas";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";

const text = (key: string) => editorText(`cityEditor.vector.markets.${key}` as EditorMessageKey);
const meshText = (key: string) => editorText(`cityEditor.messages.${key}` as EditorMessageKey);

/**
 * Market areas of the meshless editor (P9k-2), as the mesh editor's market-area controls: a rectangle designated as
 * a street market, a market before a market hall or a freeform market, laid with the mesh editor's stalls; and the
 * market day of every market opened or closed.
 */
export function createVectorMarketAreaPanel(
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
  box.dataset.vectorMarkets = "";
  summary.textContent = meshText("marketAreas");
  box.append(summary);
  parent.append(box);
  const body = document.createElement("div");
  body.style.cssText = "display:flex;flex-direction:column;gap:6px";
  box.append(body);
  const labelled = <T extends HTMLElement>(title: string, control: T, field: string) => {
    const label = document.createElement("label");
    control.dataset.marketField = field;
    label.append(title, control);
    body.append(label);
    return control;
  };
  const number = (key: string, value: number, min: number, max: number) => {
    const input = document.createElement("input");
    input.type = "number";
    input.value = String(value);
    input.min = String(min);
    input.max = String(max);
    input.step = "1";
    return labelled(meshText(key), input, key);
  };
  const button = (title: string, action: string, run: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = title;
    b.dataset.marketAction = action;
    body.append(b);
    scope.listen(b, "click", () => {
      try {
        run();
      } catch (error) {
        const code = error instanceof Error ? error.message : String(error),
          key = `cityEditor.vector.markets.errors.${code}` as EditorMessageKey,
          message = editorText(key);
        status.textContent = `${text("failed")} ${message === key ? code : message}`;
      }
    });
    return b;
  };
  const setting = labelled(meshText("marketAreaSetting"), document.createElement("select"), "setting");
  for (const value of ["street", "hall-front", "freeform"] as const)
    setting.add(new Option(meshText(`marketSetting_${value}`), value));
  const x = number("marketCenterX", 0, -100000, 100000),
    y = number("marketCenterY", 0, -100000, 100000),
    width = number("marketWidth", 40, 12, 120),
    depth = number("marketDepth", 30, 12, 120),
    angle = number("marketAngle", 0, -360, 360);
  const hall = labelled(meshText("marketHall"), document.createElement("select"), "hall");
  const draft = (): VectorMarketAreaDraft => ({
    setting: setting.value as VectorMarketAreaDraft["setting"],
    center: [Number(x.value), Number(y.value)],
    widthMeters: Number(width.value),
    depthMeters: Number(depth.value),
    rotationDegrees: Number(angle.value),
    ...(hall.value ? { hallId: hall.value } : {})
  });
  // The area outlined on the map while the section is open.
  const clearPreview = () => map.querySelector("[data-market-area-preview]")?.remove();
  const preview = () => {
    clearPreview();
    const svg = map.querySelector("svg"),
      outline = box.open ? vectorMarketRectangle(draft()) : null;
    if (!svg || !outline) return;
    const path = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
    path.setAttribute("data-market-area-preview", "");
    path.setAttribute("points", outline.map(p => `${p[0]},${-p[1]}`).join(" "));
    path.setAttribute("fill", "rgba(175,125,55,0.15)");
    path.setAttribute("stroke", "#9a713e");
    path.setAttribute("stroke-dasharray", "3 2");
    path.setAttribute("vector-effect", "non-scaling-stroke");
    path.setAttribute("pointer-events", "none");
    svg.append(path);
  };
  scope.own(clearPreview);
  scope.listen(box, "toggle", preview);
  scope.listen(body, "input", preview);
  scope.listen(body, "change", preview);
  // The next map click sets the area's centre.
  let picking = false;
  button(text("pick"), "pick", () => {
    picking = true;
    map.style.cursor = "crosshair";
    status.textContent = text("picking");
  });
  scope.listen(
    map,
    "pointerdown",
    event => {
      if (!picking || event.button !== 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      picking = false;
      map.style.cursor = "";
      const matrix = map.querySelector("svg")?.getScreenCTM?.();
      if (!matrix) return;
      const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      x.value = String(Math.round(p.x * 10) / 10);
      y.value = String(Math.round(-p.y * 10) / 10);
      status.textContent = "";
      preview();
    },
    { capture: true }
  );
  // The mesh editor's "use selection" on a hall: the area before its front, facing as it does.
  button(text("beforeHall"), "beforeHall", () => {
    const placed = hall.value ? vectorHallFrontCenter(peek(), hall.value, Number(depth.value)) : undefined;
    if (!placed) throw Error("market-area-hall");
    setting.value = "hall-front";
    x.value = String(Math.round(placed.center[0] * 10) / 10);
    y.value = String(Math.round(placed.center[1] * 10) / 10);
    angle.value = String(Math.round(placed.rotationDegrees));
    preview();
  });
  button(meshText("marketPopulateArea"), "populate", () => {
    const { document: next, featureId, stalls } = addVectorMarketArea(read(), draft()),
      message = editorText("cityEditor.messages.marketPopulated", { value0: stalls });
    commit(next, message);
    status.textContent = message;
    saved.value = featureId;
    remove.disabled = false;
  });
  const saved = labelled(meshText("marketSavedArea"), document.createElement("select"), "saved");
  for (const activity of ["closed", "market-day"] as const)
    button(meshText(activity === "closed" ? "marketClose" : "marketOpen"), activity, () => {
      if (!saved.value) return;
      commit(
        setVectorMarketAreaActivity(read(), saved.value, activity),
        meshText(activity === "closed" ? "marketClose" : "marketOpen")
      );
      status.textContent = "";
    });
  const remove = button(text("remove"), "remove", () => {
    commit(removeVectorMarketArea(read(), saved.value), text("remove"));
    status.textContent = "";
  });
  scope.listen(saved, "change", () => {
    remove.disabled = !isVectorMarketArea(saved.value);
  });
  const hint = document.createElement("p");
  hint.textContent = text("hint");
  body.append(hint, status);
  const fill = (select: HTMLSelectElement, options: [string, string][]) => {
    const previous = select.value;
    select.replaceChildren(...options.map(([value, name]) => new Option(name, value)));
    if (options.some(([value]) => value === previous)) select.value = previous;
  };
  const names = new Map(placementCatalog().map(item => [item.id, item.name]));
  const round = (n: number) => Math.round(n);
  return {
    refresh() {
      const doc = peek();
      fill(hall, [
        ["", meshText("marketChooseHall")],
        ...Object.values(doc.placements)
          .filter(p => MARKET_HALL_IDS.includes(p.modelId))
          .map((p): [string, string] => [
            p.id,
            `${names.get(p.modelId) ?? p.modelId} (${p.position.map(round).join(", ")})`
          ])
      ]);
      fill(
        saved,
        Object.values(doc.environment?.features ?? {})
          .filter(f => f.kind === "market")
          .map((f): [string, string] => [
            f.id,
            `${isVectorMarketArea(f.id) ? text("designated") : text("generated")} · ${text(f.settings.activity)} (${f.id})`
          ])
      );
      remove.disabled = !isVectorMarketArea(saved.value);
      preview();
    }
  };
}
