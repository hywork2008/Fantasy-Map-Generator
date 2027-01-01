import type { VectorEditorGenerationInput } from "@/city-editor/generators/vector/generation/editorInput";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";

export const settingText = (key: string) => editorText(`cityEditor.vector.settings.${key}` as EditorMessageKey);

/** The label of a choice left to the generator. */
export const autoLabel = (value: string) => (value === "auto" || value === "" ? settingText("auto") : value);

export interface SettingControl<E extends HTMLElement = HTMLInputElement | HTMLSelectElement> {
  element: E;
  /** Shows the setting's present value. */
  sync: () => void;
}

export interface SettingFieldsContext {
  scope: EditorLifetime;
  /** The settings edited in place. */
  input: VectorEditorGenerationInput;
  /** Where the rows go, in the order they are made. */
  body: HTMLElement;
  read: () => VectorCityDocument;
  commit: (doc: VectorCityDocument, label: string) => void;
  /** Called after a setting changed. */
  changed: () => void;
  /** Brings every control up to date with the settings. */
  sync: () => void;
  /** Stores a setting of the land beyond the town in the open city and shares that land out anew. */
  relayLand: (store: (settings: Partial<GenerationSettings>) => void) => void;
}

/** Makes the labelled controls of the settings panel, and keeps them so that they can all be brought up to date. */
export function createSettingFields({
  scope,
  input,
  body,
  read,
  commit,
  changed,
  sync,
  relayLand
}: SettingFieldsContext) {
  const controls: SettingControl<HTMLElement>[] = [];
  const add = <C extends SettingControl<HTMLElement>>(control: C): C => {
    controls.push(control);
    return control;
  };
  const row = (key: string, element: HTMLElement) => {
    const label = document.createElement("label");
    label.textContent = settingText(key);
    label.append(element);
    body.append(label);
  };

  /** A choice. `resync: false` is for one no other control depends on; `rowKey` names its label when it is not `key`. */
  const select = <T extends string>(
    key: string,
    values: readonly T[],
    get: () => T,
    set: (value: T) => void,
    labelOf: (value: T) => string = value => value,
    { resync = true, rowKey = key }: { resync?: boolean; rowKey?: string } = {}
  ): SettingControl<HTMLSelectElement> => {
    const element = document.createElement("select");
    element.dataset.citySetting = key;
    for (const value of values) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = labelOf(value);
      element.append(option);
    }
    element.value = get();
    scope.listen(element, "change", () => {
      set(element.value as T);
      changed();
      if (resync) sync();
    });
    row(rowKey, element);
    return add({
      element,
      sync: () => {
        element.value = get();
      }
    });
  };

  const check = (key: string, get: () => boolean, set: (value: boolean) => void): SettingControl<HTMLInputElement> => {
    const element = document.createElement("input");
    element.type = "checkbox";
    element.dataset.citySetting = key;
    element.checked = get();
    scope.listen(element, "change", () => {
      set(element.checked);
      changed();
      sync();
    });
    row(key, element);
    return add({
      element,
      sync: () => {
        element.checked = get();
      }
    });
  };

  /**
   * A typed value, a number unless `attributes` say otherwise. `set` takes the text as typed; with `showStored` the
   * field then shows what was stored.
   */
  const typed = (
    key: string,
    attributes: Partial<Pick<HTMLInputElement, "type" | "min" | "max" | "step" | "placeholder" | "title">>,
    get: () => string,
    set: (raw: string) => void,
    { showStored = false }: { showStored?: boolean } = {}
  ): SettingControl<HTMLInputElement> => {
    const element = document.createElement("input");
    Object.assign(element, { type: "number", ...attributes });
    element.dataset.citySetting = key;
    element.value = get();
    scope.listen(element, "change", () => {
      set(element.value);
      if (showStored) element.value = get();
      changed();
    });
    row(key, element);
    return add({
      element,
      sync: () => {
        element.value = get();
      }
    });
  };

  return {
    scope,
    body,
    read,
    commit,
    changed,
    sync,
    relayLand,
    /** The settings as they are now. */
    s: (): GenerationSettings => input.settings,
    add,
    row,
    select,
    check,
    typed,
    syncControls: () => {
      for (const control of controls) control.sync();
    }
  };
}

export type SettingFields = ReturnType<typeof createSettingFields>;
