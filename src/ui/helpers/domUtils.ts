import { worldContext } from "@/context/worldContext";
import { isStoredMapOptionKey, mapSetting } from "@/simulation/mapOptions";
import { appPreferencesStore } from "@/state/appPreferencesStore";
import { generationRequestStore } from "@/state/generationRequestStore";
import { locked, readStoredOption, unlock, writeStoredOption } from "@/state/optionLocks";
import { isAppPreferenceKey, isGenerationRequestKey, parseSettingText } from "@/state/settingsCatalog";
import { dialogStore } from "@/store/dialogState";

export { locked, unlock };

export function isDialogVisible(id: string): boolean {
  return dialogStore.getState().openDialogs.has(id);
}
export function getVisibleDialogElement(id: string): HTMLElement | null {
  if (!isDialogVisible(id)) return null;
  const el = document.getElementById(id) as HTMLElement | null;
  return el;
}
/**
 * Locks a setting (docs/plan/options-three-sections.md §3.2): stores the given value, or the setting's own.
 * A request's lock is the next map's value, so the request takes a given value as well (K5c); a map value
 * with no request is locked at the map's value; anything else at its field's value.
 */
export function lock(id: string, valueToStore?: string): void {
  const text = valueToStore ?? currentSettingText(id);
  if (text !== null) {
    store(id, text);
    if (valueToStore !== undefined) followRequest(id, valueToStore);
  }
  document.dispatchEvent(new CustomEvent("fmg:lock-changed", { detail: { id, locked: true } }));
}

function settingText(value: unknown): string {
  return typeof value === "object" && value !== null ? JSON.stringify(value) : String(value);
}

function currentSettingText(id: string): string | null {
  if (isGenerationRequestKey(id)) return settingText(generationRequestStore.getState()[id]);
  if (isStoredMapOptionKey(id)) return settingText(mapSetting(id));
  if (isAppPreferenceKey(id)) return settingText(appPreferencesStore.getState()[id]);
  const input = document.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-stored="${id}"]`);
  return input ? input.value : null;
}

function followRequest(id: string, text: string): void {
  if (!isGenerationRequestKey(id)) return;
  const request = generationRequestStore.getState();
  const value = parseSettingText(text, request[id]);
  if (value !== undefined && typeof value === typeof request[id]) request.setRequest(id, value as never);
}

export function stored(key: string): string | null {
  return readStoredOption(key) || null;
}
export function store(key: string, value: string): void {
  writeStoredOption(key, value);
}
export function applyOption($select: HTMLSelectElement | HTMLInputElement, value: string, name = value): void {
  const select = $select as HTMLSelectElement;
  const isExisting = Array.from(select.options ?? []).some(o => o.value === value);
  if (!isExisting) select.options?.add(new Option(name, value));
  select.value = value;
}
export function applySortingByHeader(headerContainer: string): void {
  document
    .getElementById(headerContainer)!
    .querySelectorAll<HTMLElement>(".sortable")
    .forEach(el => {
      el.addEventListener("click", () => sortLines(el));
    });
}
export function sortLines(headerElement: HTMLElement): void {
  const type = headerElement.classList.contains("alphabetically") ? "name" : "number";
  let order = headerElement.className.includes("-down") ? "-up" : "-down";
  if (!headerElement.className.includes("icon-sort") && type === "name") order = "-up";

  const headers = headerElement.parentNode as Element;
  headers.querySelectorAll<HTMLElement>(".sortable").forEach(e => {
    e.classList.forEach(c => {
      if (c.includes("icon-sort")) e.classList.remove(c);
    });
  });
  headerElement.classList.add(`icon-sort-${type}${order}`);
  applySorting(headers as HTMLElement);
}
export function applySorting(headers: HTMLElement): void {
  const header = headers.querySelector<HTMLElement>("[class*='icon-sort']");
  if (!header) return;
  const sortby = header.dataset.sortby!;
  const name = header.classList.contains("alphabetically");
  const desc = header.className.includes("-down") ? -1 : 1;
  const list = headers.nextElementSibling as Element;
  const lines = Array.from(list.children) as HTMLElement[];

  lines
    .sort((a, b) => {
      const an = name ? a.dataset[sortby] : +a.dataset[sortby]!;
      const bn = name ? b.dataset[sortby] : +b.dataset[sortby]!;
      return (
        ((an as string | number) > (bn as string | number)
          ? 1
          : (an as string | number) < (bn as string | number)
            ? -1
            : 0) * desc
      );
    })
    .forEach(line => {
      list.appendChild(line);
    });
}
export function getArea(rawArea: number): number {
  return rawArea * worldContext.distanceScale ** 2;
}
export function fitContent(): string {
  return !("chrome" in window) ? "-moz-max-content" : "fit-content";
}
export function removeCircle(): void {
  document.getElementById("brushCircle")?.remove();
}
export function getAreaUnit(squareMark = "²"): string {
  const areaUnit = mapSetting("areaUnit");
  const distanceUnit = mapSetting("distanceUnit");
  if (areaUnit === "square") {
    return distanceUnit + squareMark;
  }
  return areaUnit;
}
