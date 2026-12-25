import {
  createHangingSign,
  HANGING_SIGN_TEMPLATES,
  type HangingSignOptions,
  SIGN_MATERIALS,
  SIGN_SHAPES,
  SIGN_SYMBOLS
} from "@/buildings/signs/hangingSign";
import { fact, label } from "../page/facts";
import { optionMenu, paragraph } from "../page/optionFields";
import type { Viewer } from "./studyView";

export function addHangingSigns(viewer: Viewer): void {
  const signs = viewer.catalogue.category("Hanging shop signs");
  for (const template of [
    { id: "blank", shape: "rectangle", material: "oak", symbol: "blank" },
    ...HANGING_SIGN_TEMPLATES
  ] as const) {
    const button = viewer.catalogue.button(signs, `sign-${template.id}`, `${label(template.id)} · Hanging sign`);
    button.addEventListener("click", () => showSign(viewer, template, button));
  }
}

function showSign(viewer: Viewer, options: HangingSignOptions, button: HTMLButtonElement): void {
  const { stage, view } = viewer;
  view.begin({ button, titles: ["Sign front elevation", "Sign plan"] });
  const model = createHangingSign(options);
  view.show(model, false);
  stage.aim([2.3, 0.5, 3.1], [0.8, -0.65, 0]);
  view.plans(model.elevation, model.plan);
  view.appendFacts(fact("Model", "Modular hanging shop sign"));
  const field = <T extends string>(
    name: string,
    values: readonly T[],
    selected: T,
    change: (value: T) => Partial<HangingSignOptions>
  ) =>
    paragraph(
      optionMenu({
        caption: `${name}: `,
        entries: values.map(value => [value, label(value)] as const),
        value: selected,
        change: value => showSign(viewer, { ...options, ...change(value as T) }, button)
      })
    );
  view.addOptions(
    field("Shape", SIGN_SHAPES, options.shape ?? "rectangle", shape => ({ shape })),
    field("Material", SIGN_MATERIALS, options.material ?? "oak", material => ({ material })),
    field("Symbol", SIGN_SYMBOLS, options.symbol ?? "blank", symbol => ({ symbol }))
  );
  view.appendFacts(
    fact(
      "Mount",
      "Wall plate at origin; +X projects from the facade. Meter units. Rotate around Y to align with the wall."
    ),
    fact("Construction", "Braced metal arm, two chains, metal rim and two-sided raised pictogram"),
    fact(
      "Note",
      "Imagined reusable templates. Building attributes and automatic placement are not assigned by this preview.",
      "Signboard"
    )
  );
}
