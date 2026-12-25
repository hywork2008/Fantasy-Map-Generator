import type { MedievalModel } from "@/buildings/medieval/modelKit";
import { createModelAssembly } from "@/buildings/modelParts";
import type { ModelPartFactory } from "@/buildings/modelPartTypes";
import { adoptedVariant } from "@/city3d/adoption";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { label } from "../../page/facts";

export type Variant = NonNullable<MedievalModel["variants"]>[number];

/** What the visitor chose for one model. The choices persist across its quality levels and editions. */
export interface MedievalChoices {
  season?: string;
  appearance?: string;
  /** Values of the parametric controls by field. */
  presentation: Record<string, string>;
  marketActivity: "market-day" | "closed";
  marketDetail: "near" | "distant";
  part: string;
  partPreset?: string;
}

export function defaultChoices(definition: MedievalModel): MedievalChoices {
  return {
    season: definition.seasons?.default,
    appearance: definition.appearances?.default,
    presentation: Object.fromEntries((definition.presentation?.fields ?? []).map(field => [field.id, field.default])),
    marketActivity: "market-day",
    marketDetail: "near",
    part: "all",
    partPreset: definition.partPresets?.[0]?.id
  };
}

export const qualityLevels = (definition: MedievalModel) => [
  ...new Set(definition.variants?.map(entry => entry.level))
];

/** The variant CE uses at a level of a model that has variants. */
export function adoptedAt(definition: MedievalModel, level: string): Variant {
  const { id } = adoptedVariant(definition.variants![0].family, level);
  return definition.variants!.find(entry => entry.id === id)!;
}

export const editionLabel = (variant: Variant) => (variant.edition ? label(variant.edition) : "Standard");

/** Alternatives get their author in the comparison column so they never overwrite the adopted level. */
export function comparisonColumn(definition: MedievalModel, variant: Variant): string {
  if (variant === adoptedAt(definition, variant.level)) return variant.level;
  return `${variant.level} · ${variant.author.split(" ")[0]}${variant.edition ? ` ${variant.edition}` : ""}`;
}

/** What is on show: one variant (none for a model with a single factory), whole or by its components. */
export interface MedievalView {
  variant?: Variant;
  /** The variant follows the parametric controls. */
  presenting: boolean;
  parts?: readonly ModelPartFactory[];
  /** The only component on show. */
  part?: ModelPartFactory;
  /** The components of a preset other than the registered one. */
  customAssembly: boolean;
}

/** Resolves the choices for a variant; a component the variant does not have falls back to the whole model. */
export function resolveView(
  definition: MedievalModel,
  choices: MedievalChoices,
  variant: Variant | undefined
): MedievalView {
  // A variant with nothing to list (an empty part list) shows its assembly only.
  const listed = definition.parts?.(variant?.id, choices.partPreset);
  const parts = listed?.length ? listed : undefined;
  const part = parts?.find(candidate => candidate.id === choices.part);
  if (!part) choices.part = "all";
  return {
    variant,
    presenting: !!variant && !!definition.presentation?.applies(variant.id),
    parts,
    part,
    customAssembly: !!parts && !!definition.partPresets && choices.partPreset !== definition.partPresets[0].id
  };
}

/** Whether something other than a registered model is on show, whose metrics must not overwrite the registered ones. */
export function isPreview(definition: MedievalModel, choices: MedievalChoices, view: MedievalView): boolean {
  const { appearances, marketDisplay, presentation } = definition;
  return (
    !!view.part ||
    view.customAssembly ||
    (!!appearances && choices.appearance !== appearances.default) ||
    (view.presenting && presentation!.fields.some(field => choices.presentation[field.id] !== field.default)) ||
    (!!marketDisplay && (choices.marketActivity === "closed" || choices.marketDetail === "distant"))
  );
}

export function buildModel(
  definition: MedievalModel,
  choices: MedievalChoices,
  { variant, presenting, parts, part, customAssembly }: MedievalView
): CityStructureMeshes {
  const { appearances, marketDisplay, seasons } = definition;
  const assemble = (chosen: readonly ModelPartFactory[]) =>
    definition.assembleParts ? definition.assembleParts(chosen) : createModelAssembly(definition.id, chosen);
  if (part) return assemble([part]);
  if (customAssembly) return assemble(parts!);
  if (!variant) return definition.create();
  if (presenting) return definition.presentation!.create(variant.id, choices.presentation);
  if (marketDisplay)
    return marketDisplay.create(
      variant.id,
      choices.appearance ?? "ochre",
      choices.marketActivity,
      choices.marketDetail
    );
  if (appearances) return appearances.create(variant.id, choices.appearance!);
  if (seasons && choices.season !== seasons.default) return seasons.create(variant.id, choices.season!);
  return variant.create();
}
