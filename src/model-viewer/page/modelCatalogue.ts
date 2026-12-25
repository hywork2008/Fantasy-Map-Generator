/** The list of models. Categories and their buttons keep the order in which they are added. */
export function createModelCatalogue(list: HTMLElement) {
  return {
    list,
    category(title: string, open = false): HTMLDetailsElement {
      const category = document.createElement("details");
      category.className = "bv-category";
      category.open = open;
      const summary = document.createElement("summary");
      summary.textContent = title;
      category.append(summary);
      list.append(category);
      return category;
    },
    /** Adds a model to a category; `id` is also the key of its authors and of its catalogue attributes. */
    button(category: HTMLElement, id: string, text: string): HTMLButtonElement {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.id = id;
      button.textContent = text;
      category.append(button);
      return button;
    },
    /** Marks the model on show. */
    mark(current: HTMLButtonElement): void {
      for (const button of list.querySelectorAll("button"))
        button.setAttribute("aria-current", String(button === current));
    },
    open(id: string): void {
      list.querySelector<HTMLButtonElement>(`button[data-id="${CSS.escape(id)}"]`)?.click();
    }
  };
}

export type ModelCatalogue = ReturnType<typeof createModelCatalogue>;
