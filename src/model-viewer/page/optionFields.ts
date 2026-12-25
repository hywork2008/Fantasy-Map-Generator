/** A menu of the model options: its caption, the accessible name when it differs, and the entries as value and text. */
export interface OptionMenu {
  caption: string;
  ariaLabel?: string;
  entries: Iterable<readonly [value: string, text: string]>;
  value: string;
  change: (value: string) => void;
}

export function optionMenu({ caption, ariaLabel, entries, value, change }: OptionMenu): HTMLLabelElement {
  const row = document.createElement("label");
  const select = document.createElement("select");
  if (ariaLabel) select.setAttribute("aria-label", ariaLabel);
  for (const [id, text] of entries) select.add(new Option(text, id));
  select.value = value;
  select.addEventListener("change", () => change(select.value));
  row.append(caption, select);
  return row;
}

export function paragraph(...nodes: (Node | string)[]): HTMLParagraphElement {
  const row = document.createElement("p");
  row.append(...nodes);
  return row;
}

export function commandButton(text: string, run: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.addEventListener("click", run);
  return button;
}
