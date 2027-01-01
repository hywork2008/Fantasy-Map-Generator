import {
  chosenLandCover,
  PATTERN_WEIGHTS,
  resolveLandCover
} from "@/city-editor/generators/vector/generation/landCover";
import { vectorLandUseClass } from "@/city-editor/generators/vector/generation/landUse";
import { isNaturalRiverPath } from "@/city-editor/generators/vector/generation/townMoat";
import {
  type LandCoverSettings,
  TOWN_TREE_CENTRES,
  TOWN_TREE_PATTERNS,
  type TownTreeSettings,
  WOOD_PATTERNS,
  type WoodPattern,
  type WoodWeights
} from "@/city-editor/types/contracts/landCover";
import type { GenerationSettings } from "@/city-editor/types/generation";
import { type EditorMessageKey, editorText } from "@/i18n/editorMessages";
import { applyToCity } from "./appliedSetting";
import { keepsNaturalWoods } from "./naturalGround";
import { type SettingFields, settingText as text } from "./settingFields";

type Store = (settings: Partial<GenerationSettings>) => void;
type Kind = "auto" | LandCoverSettings["kind"];

/** What the slider shows while the share is left to a town that is not there yet. */
const USUAL_FARMLAND = 88;
/** The sliders of a pattern chosen by hand: their keys, the weight each sets and its bounds. */
const WEIGHT_SLIDERS: readonly (readonly [
  key: string,
  weight: keyof WoodWeights,
  min: number,
  max: number,
  step: number
])[] = [
  ["woodAwkward", "awkward", 0, 100, 5],
  ["woodRiver", "river", 0, 100, 5],
  ["woodSize", "sizeMeters", 40, 300, 10],
  ["woodDistance", "distance", -100, 100, 10],
  ["woodSide", "side", 0, 100, 5],
  ["woodBearing", "bearingDegrees", 0, 355, 5],
  ["woodCopses", "copses", 0, 100, 5]
];

/** A slider with its value beside it, set when it is let go. */
function slider(
  { scope, row, add }: SettingFields,
  key: string,
  [min, max, step]: readonly [number, number, number],
  get: () => number,
  show: (value: number) => string,
  set: (value: number) => void,
  more: { before?: readonly HTMLElement[]; after?: readonly HTMLElement[] } = {}
) {
  const element = document.createElement("input"),
    shown = document.createElement("output"),
    box = document.createElement("span");
  Object.assign(element, { type: "range", min: String(min), max: String(max), step: String(step) });
  element.dataset.citySetting = key;
  box.style.cssText = "display:flex;gap:4px;align-items:center;flex-wrap:wrap";
  element.style.cssText = "flex:1 1 60px;min-width:60px;width:60px";
  box.append(...(more.before ?? []), element, shown, ...(more.after ?? []));
  const sync = () => {
    element.value = String(get());
    shown.textContent = show(get());
  };
  // The drawing follows once, on release; the number all the while.
  scope.listen(element, "input", () => {
    shown.textContent = show(Number(element.value));
  });
  scope.listen(element, "change", () => set(Number(element.value)));
  row(key, box);
  sync();
  const control = add({ element, sync });
  return { ...control, row: box.parentElement! };
}

/**
 * The land beyond the town (docs/plan/ce-meshless-woods-and-fields.md §4): its kind, how much of it is farmed, where its
 * woods lie, and the trees within the town. A change shares out the open city's land anew without touching the town.
 */
export function landCoverFields(fields: SettingFields) {
  const { s, read, scope, select, changed, sync, relayLand } = fields;
  /** A choice tells the panel of its change itself (`told`); a slider or a button does not. */
  const change = (store: Store, told: boolean) => {
    store(s());
    relayLand(store);
    if (told) return;
    changed();
    sync();
  };
  /** Sets part of the land cover; what was chosen by the older forest modes is taken along and given up. */
  const setCover = (part: Partial<LandCoverSettings>, told = false) => {
    const next: LandCoverSettings = { ...chosenLandCover(s()), ...part };
    if (next.farmland === undefined) delete next.farmland;
    change(settings => {
      const density = settings.forestSettings?.density;
      if (density) settings.forestDensity = density;
      delete settings.forestSettings;
      settings.landCover = structuredClone(next);
    }, told);
  };
  const cover = () => chosenLandCover(s()),
    isNatural = () => s().landCover?.kind === "natural",
    isTerrain = () => s().mode === "terrain",
    /** Whether the land is shared out at all: not by a fort that keeps its natural woods, nor in Terrain mode. */
    isShared = () => !isNatural() && !isTerrain() && !keepsNaturalWoods(s());

  const forestModeControl = select<Kind>(
    "landCover",
    ["auto", "natural", "mixed"],
    () => (s().landCover?.kind ?? (s().forestSettings ? "mixed" : "auto")) as Kind,
    kind => {
      if (kind !== "auto") {
        setCover({ kind }, true);
        return;
      }
      change(settings => {
        const density = settings.forestSettings?.density;
        if (density) settings.forestDensity = density;
        delete settings.forestSettings;
        delete settings.landCover;
      }, true);
    },
    value => text(`landCovers.${value}`)
  );
  forestModeControl.element.title = text("landCoverHint");

  /** The share the open town's land would take by itself. */
  const ownShare = (): number => {
    const doc = read();
    if (!doc.urban) return USUAL_FARMLAND;
    return (
      resolveLandCover(
        { ...s(), landCover: { version: 1, kind: "mixed" }, forestSettings: undefined },
        {
          seed: doc.recipe.seed,
          landClass: vectorLandUseClass(doc),
          river: Object.values(doc.paths).some(isNaturalRiverPath)
        }
      ).farmland ?? USUAL_FARMLAND
    );
  };
  const own = document.createElement("label"),
    ownBox = document.createElement("input"),
    end = (label: string, farmland: number) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text(label);
      button.dataset.landCoverEnd = String(farmland);
      scope.listen(button, "click", () => setCover({ kind: "mixed", farmland }));
      return button;
    },
    allWood = end("allWood", 0),
    allFarmland = end("allFarmland", 100);
  ownBox.type = "checkbox";
  ownBox.dataset.citySetting = "farmlandAuto";
  own.style.cssText = "flex:1 0 100%;display:flex;gap:4px;align-items:center;justify-content:flex-start";
  own.append(ownBox, text("auto"));
  const farmlandControl = slider(
    fields,
    "farmland",
    [0, 100, 1],
    () => Math.round(cover().farmland ?? ownShare()),
    value =>
      editorText("cityEditor.vector.settings.farmlandShare" as EditorMessageKey, {
        value0: value,
        value1: 100 - value
      }),
    farmland => setCover({ kind: "mixed", farmland }),
    { before: [own], after: [allWood, allFarmland] }
  );
  scope.listen(ownBox, "change", () =>
    setCover({ kind: "mixed", farmland: ownBox.checked ? undefined : Math.round(ownShare()) })
  );

  let before: WoodPattern = cover().pattern ?? "auto";
  const patternControl = select<WoodPattern>(
    "woodPattern",
    WOOD_PATTERNS,
    () => cover().pattern ?? "auto",
    pattern => {
      const named = before !== "auto" && before !== "custom" ? before : "scattered";
      setCover(
        {
          kind: "mixed",
          pattern,
          // A pattern made one's own starts from the one before it.
          ...(pattern === "custom" && !cover().weights ? { weights: { ...PATTERN_WEIGHTS[named] } } : {})
        },
        true
      );
    },
    value => text(`woodPatterns.${value}`)
  );
  const weights = (): WoodWeights => ({ ...PATTERN_WEIGHTS.scattered, ...cover().weights }),
    weightControls = WEIGHT_SLIDERS.map(([key, weight, min, max, step]) =>
      slider(
        fields,
        key,
        [min, max, step],
        () => weights()[weight],
        value => (weight === "sizeMeters" ? `${value} m` : weight === "bearingDegrees" ? `${value}°` : String(value)),
        value => setCover({ kind: "mixed", pattern: "custom", weights: { ...weights(), [weight]: value } })
      )
    );

  const forestDensityControl = select(
    "forestDensity",
    ["sparse", "standard", "dense"] as const,
    () =>
      s().forestDensity ??
      s().forestSettings?.density ??
      (isTerrain() || keepsNaturalWoods(s()) ? "standard" : "dense"),
    density =>
      applyToCity(
        fields,
        settings => {
          settings.forestDensity = density;
          if (settings.forestSettings) settings.forestSettings = { ...settings.forestSettings, density };
        },
        text("changeLandCover")
      ),
    value => text(`forestDensities.${value}`)
  );

  const setTownTrees = (part: TownTreeSettings) =>
    applyToCity(
      fields,
      settings => {
        settings.townTrees = { ...settings.townTrees, ...part };
      },
      text("changeTownTrees")
    );
  const townTreeControls = [
    slider(
      fields,
      "townTreeAmount",
      [0, 200, 10],
      () => s().townTrees?.amount ?? 100,
      value => `${value}%`,
      amount => {
        setTownTrees({ amount });
        changed();
      }
    ),
    select(
      "townTreePattern",
      TOWN_TREE_PATTERNS,
      () => s().townTrees?.pattern ?? "natural",
      pattern => setTownTrees({ pattern }),
      value => text(`townTreePatterns.${value}`)
    ),
    select(
      "townTreeCentre",
      TOWN_TREE_CENTRES,
      () => s().townTrees?.centre ?? "same",
      centre => setTownTrees({ centre }),
      value => text(`townTreeCentres.${value}`)
    )
  ];

  fields.add({
    element: ownBox,
    sync: () => {
      const shared = isShared();
      ownBox.checked = cover().farmland === undefined;
      // A fort or Terrain mode shares its land out only once asked to; the slider stays free to ask.
      farmlandControl.row.hidden = isNatural() || isTerrain();
      patternControl.element.parentElement!.hidden = isNatural() || isTerrain();
      for (const control of weightControls) control.row.hidden = !shared || cover().pattern !== "custom";
      for (const control of townTreeControls) {
        const row = "row" in control ? control.row : control.element.parentElement!;
        row.hidden = isTerrain();
      }
      before = cover().pattern ?? "auto";
    }
  });
  return { forestModeControl, forestDensityControl };
}
