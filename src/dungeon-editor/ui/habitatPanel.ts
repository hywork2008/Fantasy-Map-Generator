import { evaluateHabitat } from "@/dungeon-editor/core/habitat/evaluate";
import {
  DEFAULT_HABITAT_SETTINGS,
  generateHabitat,
  HABITAT_LIMITS,
  validateHabitatSettings
} from "@/dungeon-editor/core/habitat/generate";
import {
  type EquipmentItem,
  HABITAT_GRADES,
  type HabitatGrade,
  type HabitatPlan,
  type HabitatSettings
} from "@/dungeon-editor/core/habitat/types";
import { exportHabitatJson } from "@/dungeon-editor/io/habitatFile";
import { escapeXml } from "@/dungeon-editor/render/svg";
import { type EditorMessageKey, editorHtml } from "@/i18n/editorMessages";

type NumberSetting = keyof typeof HABITAT_LIMITS;
const NUMBER_SETTINGS = Object.keys(HABITAT_LIMITS) as NumberSetting[];
const TRANSLATED_UNITS = new Set(["person", "person-day", "set"]);

const text = (key: string, values?: Record<string, string | number>): string =>
  editorHtml(`dungeonEditor.habitat.${key}` as EditorMessageKey, values);
const amount = (value: number, digits = 0): string =>
  value.toLocaleString("en-US", { maximumFractionDigits: value < 10 ? Math.max(digits, 1) : digits });
const unitText = (unit: string): string => (TRANSLATED_UNITS.has(unit) ? text(`units.${unit}`) : escapeXml(unit));

/** Random life-support programme of a closed habitat or bunker. It does not change the open floor plan. */
export function mountHabitatPanel(host: HTMLElement, signal: AbortSignal): { open: () => void } {
  const defaults = DEFAULT_HABITAT_SETTINGS;
  const numberInput = (name: NumberSetting) =>
    `<label class="de-field">${text(`settings.${name}`)}<input name="habitat-${name}" type="number" min="${HABITAT_LIMITS[name][0]}" max="${HABITAT_LIMITS[name][1]}" step="1" value="${defaults[name]}" required /></label>`;
  host.innerHTML = `<div class="de-habitat" role="dialog" aria-modal="true" aria-labelledby="de-habitat-title" tabindex="-1">
    <header><h2 id="de-habitat-title">${text("title")}</h2><button type="button" class="de-button" data-habitat="close">${text("close")}</button></header>
    <p class="de-note">${text("help")}</p>
    <form class="de-habitat-form">
      <label class="de-field">${text("settings.grade")}<select name="habitat-grade">${HABITAT_GRADES.map(grade => `<option value="${grade}" ${grade === defaults.grade ? "selected" : ""}>${text(`grades.${grade}`)}</option>`).join("")}</select></label>
      ${NUMBER_SETTINGS.map(numberInput).join("")}
      <label class="de-field">Seed<input name="habitat-seed" type="text" maxlength="128" value="${defaults.seed}" required /></label>
      <div class="de-habitat-actions"><button type="submit" class="de-button de-primary">${text("generate")}</button><button type="button" class="de-button" data-habitat="random">${text("random")}</button><button type="button" class="de-button" data-habitat="save">${text("save")}</button></div>
    </form>
    <div class="de-habitat-result" aria-live="polite"></div>
  </div>`;
  const query = <T extends Element>(selector: string): T => host.querySelector<T>(selector)!;
  const control = (name: string) => query<HTMLInputElement | HTMLSelectElement>(`[name="habitat-${name}"]`);
  let plan: HabitatPlan | null = null;
  let opener: Element | null = null;

  const readSettings = (): HabitatSettings => {
    const settings: HabitatSettings = {
      ...defaults,
      seed: control("seed").value,
      grade: control("grade").value as HabitatGrade
    };
    for (const name of NUMBER_SETTINGS)
      settings[name] = control(name).value === "" ? Number.NaN : Number(control(name).value);
    return settings;
  };

  const equipmentRow = (item: EquipmentItem) =>
    `<tr><td>${text(`systems.${item.system}`)}</td><th scope="row">${text(`equipment.${item.id}`)}</th><td>${amount(item.quantity)}${item.standby ? ` + ${item.standby}` : ""}</td><td>${amount(item.quantity * item.unitCapacity)} ${unitText(item.capacityUnit)}</td><td>${amount(item.floorAreaSquareMeters)}</td><td>${amount(item.powerKilowatts, 1)}</td></tr>`;

  const render = () => {
    const settings = readSettings();
    const invalid = validateHabitatSettings(settings);
    const result = query<HTMLElement>(".de-habitat-result");
    if (invalid.length) {
      plan = null;
      result.innerHTML = `<p class="de-diagnostic">${text("invalid")} ${invalid.map(key => text(`settings.${key}`)).join(", ")}</p>`;
      return;
    }
    plan = generateHabitat(settings);
    const sealed = evaluateHabitat(plan, "sealed");
    const supported = evaluateHabitat(plan, "supported");
    const days = (value: number | null) =>
      value === null ? text("lasting") : text("days", { value: amount(value, 1) });
    const verdict = (label: string, evaluation: typeof sealed) =>
      `<div class="de-stat"><strong class="${evaluation.meetsMission ? "" : "de-danger"}">${days(evaluation.enduranceDays)}</strong><span>${label}${evaluation.bottleneck ? ` / ${text("bottleneck")}: ${text(`resources.${evaluation.bottleneck}`)}` : ""}</span></div>`;
    const fact = (value: string, label: string) =>
      `<div class="de-stat"><strong>${value}</strong><span>${label}</span></div>`;
    result.innerHTML = `<div class="de-habitat-facts">
        ${verdict(text("sealed"), sealed)}${verdict(text("supported"), supported)}
        ${fact(`${Math.floor(sealed.materialClosure * 100)}%`, text("closure"))}
        ${fact(`${amount(plan.floorAreaSquareMeters)} m²`, text("floorArea"))}
        ${fact(`${amount(plan.airVolumeCubicMeters)} m³`, text("airVolume"))}
        ${fact(`${amount(plan.powerKilowatts)} kW`, text("power"))}
      </div>
      <table class="de-habitat-table" data-table="balances"><caption>${text("balances")}</caption><thead><tr><th>${text("resource")}</th><th>${text("demand")}</th><th>${text("covered")}</th><th>${text("sealed")}</th><th>${text("supported")}</th></tr></thead><tbody>
        ${sealed.balances
          .map(
            (item, index) =>
              `<tr><th scope="row">${text(`resources.${item.resource}`)}</th><td>${amount(item.demand, 1)} ${unitText(item.unit)}</td><td>${Math.floor(item.covered * 100 + 1e-6)}%</td><td>${days(item.enduranceDays)}</td><td>${days(supported.balances[index].enduranceDays)}</td></tr>`
          )
          .join("")}
      </tbody></table>
      <table class="de-habitat-table" data-table="equipment"><caption>${text("equipmentList")}</caption><thead><tr><th>${text("system")}</th><th>${text("item")}</th><th>${text("quantity")}</th><th>${text("capacity")}</th><th>m²</th><th>kW</th></tr></thead><tbody>${plan.equipment.map(equipmentRow).join("")}</tbody></table>
      <p class="de-note">${text("limits")}</p>`;
  };
  const close = () => {
    host.hidden = true;
    if (opener instanceof HTMLElement) opener.focus();
  };

  host.hidden = true;
  host.addEventListener(
    "click",
    event => {
      const action =
        event.target instanceof Element && event.target.closest<HTMLElement>("[data-habitat]")?.dataset.habitat;
      if (action === "close") close();
      if (action === "random") {
        control("seed").value = `habitat-${crypto.randomUUID().slice(0, 8)}`;
        render();
      }
      if (action === "save") {
        // The file always matches the values in the form.
        render();
        if (plan) exportHabitatJson(plan);
      }
    },
    { signal }
  );
  host.addEventListener(
    "submit",
    event => {
      event.preventDefault();
      render();
    },
    { signal }
  );
  host.addEventListener(
    "keydown",
    event => {
      if (event.key === "Escape") close();
      // Undo and selection keys belong to the floor plan behind the panel.
      event.stopPropagation();
    },
    { signal }
  );
  return {
    open: () => {
      opener = document.activeElement;
      host.hidden = false;
      if (!plan) render();
      query<HTMLElement>(".de-habitat").focus();
    }
  };
}
