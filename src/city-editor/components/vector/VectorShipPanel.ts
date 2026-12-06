import { addVectorShip, removeVectorShip, setVectorShip } from "@/city-editor/generators/vector/editing/ships";
import { SHIP_SPECS } from "@/city-editor/renderers/shipSpecifications";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { ShipDisplayState, ShipType } from "@/city-editor/types/ships";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";

const text = (key: string) => editorText(`cityEditor.vector.ships.${key}` as EditorMessageKey);

/**
 * Ships of the meshless editor's harbour (P9k-2), as the mesh editor's ship tool and inspector: a ship is moved,
 * turned, resized, restyled (sails and gun ports) or removed, and a new one placed on the harbour's water.
 */
export function createVectorShipPanel(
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
    body = document.createElement("div"),
    status = document.createElement("output");
  box.dataset.vectorShips = "";
  summary.textContent = text("title");
  body.style.cssText = "display:flex;flex-direction:column;gap:6px";
  box.append(summary, body);
  parent.append(box);
  const labelled = <T extends HTMLElement>(key: string, control: T) => {
    const label = document.createElement("label");
    control.dataset.shipField = key;
    label.append(text(key), control);
    body.append(label);
    return control;
  };
  const number = (key: string, value: number, step: string) => {
    const input = document.createElement("input");
    input.type = "number";
    input.step = step;
    input.value = String(value);
    return labelled(key, input);
  };
  const options = (select: HTMLSelectElement, values: [string, string][]) => {
    const previous = select.value;
    select.replaceChildren(...values.map(([value, name]) => new Option(name, value)));
    if (values.some(([value]) => value === previous)) select.value = previous;
  };
  const list = labelled("ship", document.createElement("select"));
  const type = labelled("type", document.createElement("select"));
  options(
    type,
    (Object.keys(SHIP_SPECS) as ShipType[]).map(t => [t, SHIP_SPECS[t].label])
  );
  const x = number("east", 0, "0.1"),
    y = number("north", 0, "0.1"),
    length = number("length", SHIP_SPECS.small.defaultSizeMeters, "0.1"),
    angle = number("angle", 0, "1");
  const sails = labelled("sails", document.createElement("select")),
    gunports = labelled("gunports", document.createElement("select"));
  options(sails, [
    ["set", text("sailsSet")],
    ["furled", text("sailsFurled")]
  ]);
  options(gunports, [
    ["closed", text("gunportsClosed")],
    ["open", text("gunportsOpen")]
  ]);
  const state = (): ShipDisplayState => ({
    sails: sails.value as ShipDisplayState["sails"],
    gunports: gunports.value as ShipDisplayState["gunports"]
  });
  const button = (key: string, run: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text(key);
    b.dataset.shipAction = key;
    body.append(b);
    scope.listen(b, "click", () => {
      try {
        run();
      } catch (error) {
        const code = error instanceof Error ? error.message : String(error),
          errorKey = `cityEditor.vector.ships.errors.${code}` as EditorMessageKey,
          message = editorText(errorKey);
        status.textContent = `${text("failed")} ${message === errorKey ? code : message}`;
      }
    });
    return b;
  };
  /** A ship's values as the fields show them. */
  const shown = (ship: { point: [number, number]; length: number; rotation: number }) => ({
    east: String(Math.round(ship.point[0] * 10) / 10),
    north: String(Math.round(ship.point[1] * 10) / 10),
    length: String(Math.round(ship.length * 10) / 10),
    angle: String(Math.round((ship.rotation * 180) / Math.PI))
  });
  /** The selected ship's values in the fields. */
  const show = () => {
    const ship = peek().environment?.harbor?.ships.find(s => s.id === list.value);
    if (!ship) return;
    const values = shown(ship);
    type.value = ship.type;
    x.value = values.east;
    y.value = values.north;
    length.value = values.length;
    angle.value = values.angle;
    sails.value = ship.state.sails;
    gunports.value = ship.state.gunports;
  };
  scope.listen(list, "change", show);
  scope.listen(type, "change", () => {
    if (!peek().environment?.harbor?.ships.some(s => s.id === list.value && s.type === type.value))
      length.value = String(SHIP_SPECS[type.value as ShipType].defaultSizeMeters);
  });
  // The next map click sets the position.
  let picking = false;
  button("pick", () => {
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
  scope.own(() => {
    map.style.cursor = "";
  });
  const transform = () => ({
    point: [Number(x.value), Number(y.value)] as [number, number],
    rotation: (Number(angle.value) * Math.PI) / 180,
    length: Number(length.value)
  });
  const update = button("update", () => {
    const ship = peek().environment?.harbor?.ships.find(s => s.id === list.value);
    if (!ship) throw Error("ship-required");
    // Only the values edited in the fields change: the shown values are rounded, and a ship kept where it lies
    // keeps its berth and cargo.
    const was = shown(ship),
      next = transform(),
      moved = x.value !== was.east || y.value !== was.north;
    commit(
      setVectorShip(read(), list.value, {
        ...(moved ? { point: next.point } : {}),
        ...(angle.value !== was.angle ? { rotation: next.rotation } : {}),
        ...(length.value !== was.length ? { length: next.length } : {}),
        state: state()
      }),
      text("update")
    );
    status.textContent = "";
  });
  const remove = button("remove", () => {
    commit(removeVectorShip(read(), list.value), text("remove"));
    status.textContent = "";
  });
  const add = button("add", () => {
    const { document: next, shipId } = addVectorShip(read(), {
      type: type.value as ShipType,
      ...transform(),
      state: state()
    });
    commit(next, text("add"));
    list.value = shipId;
    status.textContent = "";
  });
  body.append(status);
  return {
    refresh() {
      const ships = peek().environment?.harbor?.ships ?? [];
      options(
        list,
        ships.map(s => [s.id, `${SHIP_SPECS[s.type].label} · ${Math.round(s.length)} m (${s.id})`])
      );
      update.disabled = remove.disabled = !list.value;
      add.disabled = !peek().environment?.harbor;
      box.hidden = !peek().environment?.harbor;
    },
    /** Selects a ship picked on the map; false when `id` is no ship. */
    select(id: string) {
      if (![...list.options].some(o => o.value === id)) return false;
      list.value = id;
      box.open = true;
      show();
      update.disabled = remove.disabled = false;
      return true;
    }
  };
}
