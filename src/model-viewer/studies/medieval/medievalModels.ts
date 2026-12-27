import type { MedievalModel } from "@/buildings/medieval/modelKit";
import { meshProjection } from "@/buildings/meshProjection";
import { STANDARD_BIOME_DEFINITIONS } from "@/data/biomeCatalog";
import { fact, label } from "../../page/facts";
import { modelBounds } from "../modelBounds";
import type { Viewer } from "../studyView";
import { medievalFacts } from "./medievalFacts";
import { medievalOptions } from "./medievalOptions";
import {
  adoptedAt,
  buildModel,
  comparisonColumn,
  defaultChoices,
  isPreview,
  qualityLevels,
  resolveView,
  type Variant
} from "./medievalStudy";

/** Every `*Models.ts` of the folder is a category of its own; adding a file there is enough to list its models. */
const medievalModules = import.meta.glob<{ models: MedievalModel[] }>("../../../buildings/medieval/*Models.ts", {
  eager: true
});

export function addMedievalModels(viewer: Viewer): void {
  for (const [file, module] of Object.entries(medievalModules).sort(([a], [b]) => a.localeCompare(b))) {
    const name = file
      .split("/")
      .at(-1)!
      .replace(/^\d+-|Models.ts$/g, "");
    const category = viewer.catalogue.category(module.models[0].task === 43 ? "Trees" : label(name));
    for (const definition of module.models) addMedievalModel(viewer, category, definition, module.models[0].task);
  }
}

/** `fileTask` is the task of the file's first model, which the page reports for every model of the file. */
function addMedievalModel(viewer: Viewer, category: HTMLElement, definition: MedievalModel, fileTask: number): void {
  const { authors, stage, view } = viewer;
  const id = `medieval-${definition.id}`;
  const button = viewer.catalogue.button(category, id, definition.name);
  button.dataset.medievalId = definition.id;
  const choices = defaultChoices(definition);
  const finest = () => definition.variants && adoptedAt(definition, qualityLevels(definition).at(-1)!);

  const show = (variant: Variant | undefined = finest()) => {
    const study = view.begin({ button, titles: ["Front elevation", "Top view"] });
    authors.setLevelAuthors(id, variant && levelAuthors(definition, variant, show));
    authors.select(id, definition.name);
    const shown = resolveView(definition, choices, variant);
    const options = medievalOptions(definition, fileTask, choices, shown, show);
    if (options.length) view.addOptions(...options);
    const files = variant && choices.season ? definition.seasons?.files?.(variant.id, choices.season) : undefined;
    if (files && !files.ready) {
      const loading = files.load() ?? Promise.reject(new Error("No renderer to load the model for"));
      loading.then(
        () => view.isCurrent(study) && show(variant),
        error => view.isCurrent(study) && view.appendFacts(fact("Load error", String(error)))
      );
      return;
    }
    // Components and custom compositions must not overwrite the registered assembly's metrics.
    if (isPreview(definition, choices, shown))
      view.compare({
        path: null,
        quality: (shown.part?.quality ?? variant?.level) === "high" ? "high" : "low",
        viewOnly: true
      });
    else if (variant)
      view.compare({
        id: definition.id,
        levels: definition.variants!.map(entry => ({ id: comparisonColumn(definition, entry), label: entry.label })),
        selected: comparisonColumn(definition, variant)
      });
    else view.compare({ path: null, quality: definition.quality ?? "low" });

    const model = buildModel(definition, choices, shown);
    view.show(model, true);
    const measured = modelBounds(model.group, true);
    const { bounds, center, size } = measured;
    // A closed market pitch may have nothing left to draw.
    if (bounds.isEmpty()) bounds.set(center, center);
    const radius = Math.max(size.x, size.y, size.z, 0.6);
    stage.aimAround(center, radius, [1.15, 0.9, 1.3]);
    stage.setGroundRadius(radius * 0.85);
    const outline = files?.createOutline();
    view.plans(meshProjection(outline ?? model, "side"), meshProjection(outline ?? model, "top"));
    outline?.dispose();
    view.appendFacts(...medievalFacts(definition, fileTask, choices, shown, model, measured));
    view.appendPartsPanel(model);
  };
  button.addEventListener("click", () => show());
  if (definition.author) authors.register(id, { author: definition.author, primary: true, show: () => button.click() });
}

/** The authors of a quality level. Choosing one shows their standard edition, or the first one they made. */
function levelAuthors(definition: MedievalModel, variant: Variant, show: (variant?: Variant) => void) {
  const sameLevel = definition.variants!.filter(entry => entry.level === variant.level);
  return {
    authors: [...new Set(sameLevel.map(entry => entry.author))],
    current: variant.author,
    show: (author: Variant["author"]) => {
      const own = sameLevel.filter(entry => entry.author === author);
      show(own.find(entry => !entry.edition) ?? own[0]);
    }
  };
}

const TREE_ICONS = ["acacia", "palm", "deciduous", "conifer", "swamp", "deadTree"];

/** Lists which tree models stand for each biome of the world map. */
export function addTreeCoverage(viewer: Viewer): void {
  const coverage = viewer.catalogue.category("Trees · biome coverage");
  coverage.dataset.kind = "flora";
  const models = Object.values(medievalModules).flatMap(module => module.models);
  for (const biome of STANDARD_BIOME_DEFINITIONS) {
    const ready = models.filter(model => model.biomes?.includes(biome.key));
    const hasTreeRelief = Object.keys(biome.relief.icons).some(icon => TREE_ICONS.includes(icon));
    const row = document.createElement("p");
    row.textContent = `${biome.label}: ${ready.length ? ready.map(model => model.name).join(", ") : hasTreeRelief ? "Tree models planned" : "No tree relief in FMG"}`;
    coverage.append(row);
  }
}
