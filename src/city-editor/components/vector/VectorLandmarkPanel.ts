import {
  addVectorLandmarkAsset,
  moveVectorLandmark,
  placeVectorLandmark,
  removeVectorLandmark
} from "@/city-editor/generators/vector/editing/landmarks";
import {
  landmarkAssetKey,
  vectorLandmarkAsset,
  vectorLandmarkAssets
} from "@/city-editor/generators/vector/placedLandmarks";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { LandmarkAsset } from "@/city-editor/types/document";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";

const text = (key: string) => editorText(`cityEditor.vector.landmarks.${key}` as EditorMessageKey);
const meshText = (key: string) => editorText(`cityEditor.messages.${key}` as EditorMessageKey);

/**
 * The landmark tool of the meshless editor (P9k-3), as the mesh editor's: a bundled schematic study (Pantheon, San
 * Vitale, Chartres) or a loaded landmark asset placed on free land with its way in from a road, moved, turned or
 * removed.
 */
export function createVectorLandmarkPanel(
  scope: EditorLifetime,
  parent: HTMLElement,
  map: HTMLElement,
  read: () => VectorCityDocument,
  commit: (doc: VectorCityDocument, label: string) => void,
  /** Read-only current document; never mutated. */
  peek: () => Readonly<VectorCityDocument> = read,
  onStartPicking?: () => void
) {
  const box = document.createElement("details"),
    summary = document.createElement("summary"),
    status = document.createElement("output");
  box.dataset.vectorLandmarks = "";
  summary.textContent = text("title");
  box.append(summary);
  parent.append(box);
  const body = document.createElement("div");
  body.style.cssText = "display:flex;flex-direction:column;gap:6px";
  box.append(body);
  const labelled = <T extends HTMLElement>(title: string, control: T, field: string) => {
    const label = document.createElement("label");
    control.dataset.landmarkField = field;
    label.append(title, control);
    body.append(label);
    return control;
  };
  const fail = (error: unknown) => {
    const code = error instanceof Error ? error.message : String(error),
      key = `cityEditor.vector.landmarks.errors.${code}` as EditorMessageKey,
      message = editorText(key);
    status.textContent = `${text("failed")} ${message === key ? code : message}`;
  };
  const button = (title: string, action: string, run: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = title;
    b.dataset.landmarkAction = action;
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
  const number = (title: string, field: string, value: number) => {
    const input = document.createElement("input");
    input.type = "number";
    input.step = "any";
    input.value = String(value);
    return labelled(title, input, field);
  };
  const asset = labelled(meshText("historicLandmarkAsset"), document.createElement("select"), "asset");
  const file = document.createElement("input");
  file.type = "file";
  file.accept = ".json,application/json";
  labelled(meshText("importAReviewedLandmarkAssetJSON"), file, "file");
  scope.listen(file, "change", async () => {
    const ticket = scope.ticket("landmark-asset"),
      f = file.files?.[0];
    file.value = "";
    if (!f) return;
    try {
      if (f.size > 1024 * 1024) throw Error("landmark-asset");
      let loaded: LandmarkAsset;
      try {
        loaded = JSON.parse(await f.text()) as LandmarkAsset;
      } catch {
        throw Error("landmark-asset");
      }
      if (!ticket()) return;
      commit(addVectorLandmarkAsset(read(), loaded), editorText("cityEditor.messages.import", { value0: loaded.name }));
      asset.value = landmarkAssetKey(loaded);
      status.textContent = text("loaded");
    } catch (error) {
      if (ticket()) fail(error);
    }
  });
  const x = number(text("east"), "east", 0),
    y = number(text("north"), "north", 0),
    rotation = number(meshText("landmarkRotationInDegrees"), "rotation", 0);
  let picking = false;
  const stop = () => {
    if (!picking) return;
    picking = false;
    map.style.cursor = "";
    status.textContent = "";
  };
  button(text("pick"), "pick", () => {
    onStartPicking?.();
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
    },
    { capture: true }
  );
  const transform = () => ({
    position: [Number(x.value), Number(y.value)] as [number, number],
    rotationDegrees: Number(rotation.value)
  });
  button(meshText("placeHistoricLandmark"), "place", () => {
    const chosen = vectorLandmarkAsset(peek(), asset.value);
    if (!chosen) throw Error("landmark-asset");
    const { document: next, placementId } = placeVectorLandmark(read(), chosen, transform());
    commit(next, editorText("cityEditor.messages.placeCityEditorPage", { value0: chosen.name }));
    placed.value = placementId;
    status.textContent = text("ready");
  });
  const placed = labelled(text("placed"), document.createElement("select"), "placed");
  scope.listen(placed, "change", () => {
    const doc = peek(),
      instance = doc.environment?.placedLandmarks?.instances[placed.value],
      p = doc.placements[placed.value];
    if (!instance || !p) return;
    x.value = String(Math.round(p.position[0] * 10) / 10);
    y.value = String(Math.round(p.position[1] * 10) / 10);
    rotation.value = String(Math.round(((instance.rotation * 180) / Math.PI) * 10) / 10);
  });
  const update = button(meshText("updateLandmark"), "update", () => {
    if (!placed.value) return;
    commit(moveVectorLandmark(read(), placed.value, transform()), meshText("updateLandmark"));
    status.textContent = text("ready");
  });
  const remove = button(meshText("deleteLandmark"), "remove", () => {
    if (!placed.value) return;
    commit(removeVectorLandmark(read(), placed.value), meshText("deleteLandmark"));
    status.textContent = "";
  });
  const hint = document.createElement("p");
  hint.textContent = text("hint");
  body.append(hint, status);
  const fill = (select: HTMLSelectElement, options: [string, string][]) => {
    const previous = select.value;
    select.replaceChildren(...options.map(([value, name]) => new Option(name, value)));
    if (options.some(([value]) => value === previous)) select.value = previous;
  };
  return {
    refresh() {
      const doc = peek();
      fill(
        asset,
        vectorLandmarkAssets(doc).map((a): [string, string] => [landmarkAssetKey(a), a.name])
      );
      const placedLandmarks = doc.environment?.placedLandmarks;
      fill(
        placed,
        Object.values(placedLandmarks?.instances ?? {}).map((instance): [string, string] => {
          const name =
            placedLandmarks!.assets.find(a => a.id === instance.assetId && a.revision === instance.assetRevision)
              ?.name ?? instance.assetId;
          return [instance.placementId, `${name} (${instance.placementId})`];
        })
      );
      update.disabled = remove.disabled = !placed.value;
    },
    stop
  };
}
