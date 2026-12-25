import { type Author, DEFAULT_AUTHOR } from "@/buildings/authors";
import { BASILICA_QUALITIES } from "@/buildings/temples/basilicaTemple";
import type { ModelCatalogue } from "./modelCatalogue";

/** A version of a list item made by an AI model other than the default author. */
export interface AuthoredVariant {
  author: Author;
  authors?: readonly Author[];
  /** That author made the only prepared model, so it is selected on open. */
  primary?: boolean;
  quality?: boolean;
  /** High is the only prepared resolution, so the quality list cannot offer Low. */
  highOnly?: boolean;
  show: () => void;
}

/** Authors of the quality level on show, for models with per-level variants. */
export interface LevelAuthors {
  authors: Author[];
  current: Author;
  show: (author: Author) => void;
}

export type RenderQuality = "low" | "high";

/** The "Created by" and "Quality" menus, and the name of the selected model. All keys are the list button's data-id. */
export function createAuthorPane(inspector: HTMLElement, catalogue: ModelCatalogue) {
  const variants: Record<string, AuthoredVariant> = {};
  const levelAuthors: Record<string, LevelAuthors> = {};
  let selectedId = "";

  const pane = document.createElement("section");
  pane.className = "bv-author";
  const authorTitle = document.createElement("h2");
  authorTitle.textContent = "Created by";
  const authorSelect = document.createElement("select");
  authorSelect.setAttribute("aria-label", "AI model that created this object");
  const qualityTitle = document.createElement("h2");
  qualityTitle.textContent = "Quality";
  const qualitySelect = document.createElement("select");
  qualitySelect.setAttribute("aria-label", "Model render quality");
  for (const quality of BASILICA_QUALITIES)
    qualitySelect.add(new Option(quality === "high" ? "High" : "Low (light rendering)", quality));
  const selectedName = document.createElement("h2");
  selectedName.className = "bv-selected";
  pane.append(authorTitle, authorSelect, qualityTitle, qualitySelect, selectedName);
  inspector.prepend(pane);

  /** Render quality applies only to variants that ship more than one level of detail. */
  const showQuality = (visible: boolean) => {
    qualityTitle.hidden = !visible;
    qualitySelect.hidden = !visible;
  };
  const offerAllQualities = () => {
    for (const option of qualitySelect.options) option.disabled = false;
  };
  const offerOnlyQuality = (quality: RenderQuality) => {
    for (const option of qualitySelect.options) option.disabled = option.value !== quality;
    qualitySelect.value = quality;
  };
  const listAuthors = (names: readonly Author[], current: Author) => {
    authorSelect.replaceChildren(...names.map(name => new Option(name, name)));
    authorSelect.value = current;
  };
  const refresh = () => {
    offerAllQualities();
    const level = levelAuthors[selectedId];
    if (level) {
      listAuthors(level.authors, level.current);
      showQuality(false);
      return;
    }
    const variant = variants[selectedId];
    const names =
      variant?.authors ??
      (variant?.primary ? [variant.author] : variant ? [DEFAULT_AUTHOR, variant.author] : [DEFAULT_AUTHOR]);
    listAuthors(names, variant?.primary ? variant.author : DEFAULT_AUTHOR);
    showQuality(variant?.quality === true);
    if (variant?.highOnly) offerOnlyQuality("high");
  };
  const select = (id: string, name: string) => {
    selectedId = id;
    selectedName.textContent = name;
    refresh();
  };

  authorSelect.addEventListener("change", () => {
    const author = authorSelect.value as Author;
    const level = levelAuthors[selectedId];
    if (level) return level.show(author);
    const variant = variants[selectedId];
    if (variant && (variant.authors?.includes(author) || author === variant.author)) return variant.show();
    catalogue.open(selectedId);
  });
  qualitySelect.addEventListener("change", () => variants[selectedId]?.show());
  // Mirror whichever list button was chosen, whatever model family it belongs to. This runs after the button's own
  // handler, so a study shown by that handler still sees the author and quality of the previous model.
  catalogue.list.addEventListener("click", event => {
    const button = (event.target as HTMLElement).closest("button");
    if (button)
      select(button.dataset.id ?? "", button.querySelector(".bv-name")?.textContent ?? button.textContent ?? "");
  });

  return {
    get selectedId() {
      return selectedId;
    },
    get author() {
      return authorSelect.value;
    },
    get quality() {
      return qualitySelect.value as RenderQuality;
    },
    register(id: string, variant: AuthoredVariant): void {
      variants[id] = variant;
    },
    setLevelAuthors(id: string, level: LevelAuthors | undefined): void {
      if (level) levelAuthors[id] = level;
      else delete levelAuthors[id];
    },
    select,
    showQuality,
    offerAllQualities,
    offerOnlyQuality
  };
}

export type AuthorPane = ReturnType<typeof createAuthorPane>;
