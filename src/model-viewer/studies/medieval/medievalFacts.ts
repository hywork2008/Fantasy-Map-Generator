import type { MedievalModel } from "@/buildings/medieval/modelKit";
import { MODEL_VARIANTS } from "@/buildings/variants";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { fact, label } from "../../page/facts";
import { medievalWikipediaArticle } from "../../wikipedia";
import { baseText, type ModelBounds, sizeText, triangleTotal } from "../modelBounds";
import { adoptedAt, editionLabel, type MedievalChoices, type MedievalView, type Variant } from "./medievalStudy";

export function medievalFacts(
  definition: MedievalModel,
  fileTask: number,
  choices: MedievalChoices,
  view: MedievalView,
  model: CityStructureMeshes,
  { bounds, size }: ModelBounds
): HTMLElement[] {
  const { variant, part } = view;
  return [
    fact("Model", definition.name),
    fact("Task", String(fileTask).padStart(2, "0")),
    ...choiceFacts(definition, choices, view),
    ...(part
      ? [
          fact("View", `Single part: ${label(part.role)}; fitted position retained`),
          fact("Part quality", part.quality),
          fact("Part author", part.author)
        ]
      : []),
    ...(variant ? variantFacts(definition, choices, view, variant, model) : []),
    ...(definition.biomes ? [fact("Biomes", definition.biomes.join(", "))] : []),
    fact("Mesh dimensions", sizeText(size)),
    fact(
      "Ground contact",
      definition.task === 43 && bounds.min.y < -0.1
        ? `Ground Y = 0 m; roots extend to ${bounds.min.y.toFixed(3)} m`
        : baseText(bounds.min.y)
    ),
    fact("Construction", definition.note, medievalWikipediaArticle(definition)),
    fact("Scope", scopeText(definition, view))
  ];
}

function choiceFacts(definition: MedievalModel, choices: MedievalChoices, view: MedievalView): HTMLElement[] {
  const { appearances, marketDisplay, partPresets, presentation } = definition;
  const rows: HTMLElement[] = [];
  if (marketDisplay) {
    const closed =
      definition.id === "market-fish-booth" ? "Closed; shutters shut" : "Closed; temporary pitch packed away";
    rows.push(
      fact("Activity", choices.marketActivity === "closed" ? closed : "Market day"),
      fact("Representation", choices.marketDetail === "distant" ? "Distant silhouette" : "Near model")
    );
  }
  if (appearances)
    rows.push(
      fact(
        "Palette",
        appearances.options.find(option => option.id === choices.appearance)?.label ?? choices.appearance!
      )
    );
  if (view.presenting)
    for (const field of presentation!.fields)
      rows.push(
        fact(field.label, field.options.find(option => option.id === choices.presentation[field.id])?.label ?? "")
      );
  if (partPresets) rows.push(fact("Composition", partPresets.find(preset => preset.id === choices.partPreset)!.name));
  return rows;
}

function variantFacts(
  definition: MedievalModel,
  choices: MedievalChoices,
  view: MedievalView,
  variant: Variant,
  model: CityStructureMeshes
): HTMLElement[] {
  const { seasons } = definition;
  const dependencies = view.part ? view.part.basedOn : variant.basedOn;
  const rows = [fact(view.part ? "Assembly quality" : "Quality", variant.label)];
  if (seasons)
    rows.push(fact("Season", seasons.options.find(entry => entry.id === choices.season)?.label ?? choices.season!));
  if (definition.variants!.some(entry => entry.edition)) rows.push(fact("Edition", editionLabel(variant)));
  rows.push(fact("CE adoption", adoptionText(definition, view, variant)));
  if (dependencies) rows.push(fact("Based on", dependencies.map(id => dependencyText(definition, id)).join(", ")));
  if (variant.credits)
    rows.push(
      fact(
        "Credits",
        variant.credits
          .map(credit => `${credit.date} ${credit.author}: ${credit.note}${credit.commit ? ` (${credit.commit})` : ""}`)
          .join("; ")
      )
    );
  rows.push(fact("Triangles", String(triangleTotal(model.pickables))));
  return rows;
}

function adoptionText(definition: MedievalModel, view: MedievalView, variant: Variant): string {
  if (definition.cePlacementStatus === "preview-only") return "Not enabled; BV preview only";
  if (view.part || view.customAssembly) return "Component preview; CE placement uses its registered assembly";
  if (variant.family === "monastery.friary" || variant.family === "monastery.abbey")
    return variant.level === "high"
      ? "CE uses this architecture at High model quality"
      : "CE uses Low architecture at Low or Standard model quality";
  const adopted = adoptedAt(definition, variant.level);
  return variant === adopted ? "Adopted" : `Not adopted; CE uses ${adopted.author}`;
}

function dependencyText(definition: MedievalModel, id: string): string {
  const own = definition.variants!.find(entry => entry.id === id);
  if (own) return `${own.label} · ${own.author}`;
  const dependency = MODEL_VARIANTS.find(entry => entry.id === id);
  return dependency ? `${dependency.family} · ${dependency.level} · ${dependency.author}` : id;
}

function scopeText({ id, task }: MedievalModel, { part, customAssembly }: MedievalView): string {
  if (part) return "Independently generated component in its assembly position; other parts are not constructed.";
  if (customAssembly) return "Component composition preview; CE placement continues to use its registered assembly.";
  if (task === 33 || id === "abbey" || id === "orthodox-monastery")
    return "CE-fitted religious-house assembly; meter units. BV and CE share the same construction.";
  if (task === 43 || task === 44)
    return "Shared landscape or funerary model; meter units. Shared with CE park and cemetery 3D placement.";
  return "Illustrative medieval or early modern model; meter units. CE automatic placement is separate.";
}
