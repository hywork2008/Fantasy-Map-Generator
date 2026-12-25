import type { MedievalModel } from "@/buildings/medieval/modelKit";
import { label } from "../../page/facts";
import { optionMenu } from "../../page/optionFields";
import {
  adoptedAt,
  editionLabel,
  type MedievalChoices,
  type MedievalView,
  qualityLevels,
  type Variant
} from "./medievalStudy";

const TREES = 43;
const lineBreak = () => document.createElement("br");
const labelled = (options: readonly { id: string; label: string }[]) =>
  options.map(option => [option.id, option.label] as const);

/** The option fields of the view, in page order; every change shows the model again. */
export function medievalOptions(
  definition: MedievalModel,
  fileTask: number,
  choices: MedievalChoices,
  view: MedievalView,
  show: (variant: Variant | undefined) => void
): Node[] {
  const { variant } = view;
  const reopen = () => show(variant);
  return [
    ...(variant ? variantMenus(definition, fileTask, variant, show) : []),
    ...(variant && definition.marketDisplay ? marketMenus(choices, reopen) : []),
    ...(variant ? appearanceMenus(definition, choices, view, reopen) : []),
    ...componentMenus(definition, choices, view, reopen)
  ];
}

function variantMenus(
  definition: MedievalModel,
  fileTask: number,
  variant: Variant,
  show: (variant: Variant | undefined) => void
): Node[] {
  const quality = optionMenu({
    caption: "Quality: ",
    ariaLabel: fileTask === TREES ? "Tree model quality" : "Model quality",
    entries: qualityLevels(definition).map(level => [level, adoptedAt(definition, level).label] as const),
    value: variant.level,
    change: level => show(adoptedAt(definition, level))
  });
  const editions = definition.variants!.filter(
    entry => entry.level === variant.level && entry.author === variant.author
  );
  if (editions.length < 2) return [quality];
  const edition = optionMenu({
    caption: "Edition: ",
    ariaLabel: "Model edition",
    entries: editions.map(entry => [entry.id, editionLabel(entry)] as const),
    value: variant.id,
    change: id => show(editions.find(entry => entry.id === id))
  });
  return [quality, lineBreak(), edition];
}

function marketMenus(choices: MedievalChoices, reopen: () => void): Node[] {
  return [
    lineBreak(),
    optionMenu({
      caption: "Activity: ",
      ariaLabel: "Market activity",
      entries: [
        ["market-day", "Market day"],
        ["closed", "Closed"]
      ],
      value: choices.marketActivity,
      change: value => {
        choices.marketActivity = value as MedievalChoices["marketActivity"];
        reopen();
      }
    }),
    lineBreak(),
    optionMenu({
      caption: "Detail: ",
      ariaLabel: "Market distance representation",
      entries: [
        ["near", "Near"],
        ["distant", "Distant"]
      ],
      value: choices.marketDetail,
      change: value => {
        choices.marketDetail = value as MedievalChoices["marketDetail"];
        reopen();
      }
    })
  ];
}

/** Palette, parametric controls and season. */
function appearanceMenus(
  definition: MedievalModel,
  choices: MedievalChoices,
  view: MedievalView,
  reopen: () => void
): Node[] {
  const { appearances, presentation, seasons } = definition;
  const menus: Node[] = [];
  if (appearances)
    menus.push(
      lineBreak(),
      optionMenu({
        caption: "Palette: ",
        ariaLabel: "Model palette",
        entries: labelled(appearances.options),
        value: choices.appearance!,
        change: value => {
          choices.appearance = value;
          reopen();
        }
      })
    );
  if (view.presenting)
    for (const field of presentation!.fields)
      menus.push(
        lineBreak(),
        optionMenu({
          caption: `${field.label}: `,
          ariaLabel: field.label,
          entries: labelled(field.options),
          value: choices.presentation[field.id],
          change: value => {
            choices.presentation[field.id] = value;
            reopen();
          }
        })
      );
  if (seasons)
    menus.push(
      lineBreak(),
      optionMenu({
        caption: "Season: ",
        ariaLabel: "Tree seasonal appearance",
        entries: labelled(seasons.options),
        value: choices.season!,
        change: value => {
          choices.season = value;
          reopen();
        }
      })
    );
  return menus;
}

function componentMenus(
  definition: MedievalModel,
  choices: MedievalChoices,
  { parts }: MedievalView,
  reopen: () => void
): Node[] {
  const menus: Node[] = [];
  if (definition.partPresets)
    menus.push(
      optionMenu({
        caption: "Composition: ",
        ariaLabel: "Assembly composition",
        entries: definition.partPresets.map(preset => [preset.id, preset.name] as const),
        value: choices.partPreset!,
        change: value => {
          choices.partPreset = value;
          reopen();
        }
      })
    );
  if (parts)
    menus.push(
      optionMenu({
        caption: "View: ",
        ariaLabel: "Assembly part",
        entries: [
          ["all", "Complete assembly"],
          ...parts.map((part, index) => [part.id, `${label(part.role)} · ${index + 1}`] as const)
        ],
        value: choices.part,
        change: value => {
          choices.part = value;
          reopen();
        }
      })
    );
  return menus;
}
