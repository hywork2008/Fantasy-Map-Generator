import { withCastleStyle } from "@/city-editor/generators/castleAppearance";
import { DEFAULT_CASTLE_SETTINGS } from "@/city-editor/generators/castlePlacement";
import { clearGenerationPreviewCache } from "@/city-editor/generators/generation/previews";
import { clone } from "@/city-editor/generators/mesh";
import { DEFAULT_CASTLE_RISE_METERS } from "@/city-editor/generators/terrainEditing";
import { CASTLE_STYLE_PROFILES } from "@/city-editor/renderers/castlePatterns";
import type { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { DocumentsState, GenerationState } from "@/city-editor/state/editorSession";
import type { CastleSettings, CityDocument } from "@/city-editor/types/document";
import { editorText } from "@/i18n/editorMessages";
import { type createEditorControls, div } from "./editorControls";

/** The castle's place, form, style and platform in the generation settings; a new style redraws the castle at once. */
export function buildCastleControls(ctx: {
  scope: EditorLifetime;
  controls: ReturnType<typeof createEditorControls>;
  documents: Pick<DocumentsState, "documentState">;
  generation: Pick<
    GenerationState,
    "generateSettings" | "completeSource" | "completeResult" | "completeResultSettings"
  >;
  commit: (next: CityDocument, label?: string) => void;
  rememberGenerationState: () => void;
  syncGenerateControls: () => void;
}) {
  const { scope, documents, generation, commit, rememberGenerationState, syncGenerateControls } = ctx;
  const { numberInput, select, label } = ctx.controls;
  const castleControls = div("ce-castle-settings");
  const castleInputs = new Map<keyof CastleSettings, HTMLSelectElement | HTMLInputElement>();
  const castleChoices: Array<[keyof CastleSettings, string, string[]]> = [
    ["position", editorText("cityEditor.messages.castlePosition"), ["auto", "edge", "central"]],
    ["relationship", editorText("cityEditor.messages.relationshipToTownWalls"), ["auto", "integrated", "detached"]],
    ["form", editorText("cityEditor.messages.castleForm"), ["auto", "keep-bailey", "courtyard"]],
    ["size", editorText("cityEditor.messages.castleSize"), ["auto", "small", "standard", "large"]],
    ["style", editorText("cityEditor.messages.castleStyle"), ["auto", ...Object.keys(CASTLE_STYLE_PROFILES)]],
    ["ground", editorText("cityEditor.messages.castlePlatform"), ["auto", "natural", "cliff", "slope"]]
  ];
  for (const [key, title, choices] of castleChoices) {
    const input = select(
      choices,
      String(generation.generateSettings.castle?.[key] ?? DEFAULT_CASTLE_SETTINGS[key] ?? "auto")
    );
    const titles: Record<string, string> = {
      get auto() {
        return editorText("cityEditor.messages.automaticPeriodAndCulture");
      },
      get edge() {
        return editorText("cityEditor.messages.edgeOfTheCity");
      },
      get central() {
        return editorText("cityEditor.messages.cityCentre");
      },
      get integrated() {
        return editorText("cityEditor.messages.integratedWithTownWalls");
      },
      get detached() {
        return editorText("cityEditor.messages.detachedEnclosure");
      },
      "keep-bailey": editorText("cityEditor.messages.keepAndCourtyard"),
      get courtyard() {
        return editorText("cityEditor.messages.residenceAroundACourtyard");
      },
      get small() {
        return editorText("cityEditor.messages.smallShipSvg");
      },
      get standard() {
        return editorText("cityEditor.messages.standard");
      },
      get large() {
        return editorText("cityEditor.messages.largeShipSvg");
      },
      ...Object.fromEntries(Object.entries(CASTLE_STYLE_PROFILES).map(([k, p]) => [k, p.label])),
      ...(key === "ground"
        ? {
            auto: editorText("cityEditor.messages.castleGroundKeep"),
            natural: editorText("cityEditor.messages.castlePlatformNatural"),
            cliff: editorText("cityEditor.messages.castlePlatformCliff"),
            slope: editorText("cityEditor.messages.castlePlatformSlope")
          }
        : {})
    };
    for (const option of input.options) option.textContent = titles[option.value] ?? option.value;
    castleInputs.set(key, input);
    if (key === "style") {
      input.className = "ce-generate-castle-style";
      input.setAttribute("aria-label", title);
    }
    scope.listen(input, "change", () => {
      if (key === "style") {
        const style = input.value as NonNullable<CastleSettings["style"]>;
        generation.completeSource ??= clone(documents.documentState);
        rememberGenerationState();
        generation.generateSettings.castle = { ...generation.generateSettings.castle, style };
        generation.generateSettings.legacyCastles = false;
        clearGenerationPreviewCache();
        const next = withCastleStyle(documents.documentState, style);
        commit(next, editorText("cityEditor.messages.castleStyleChange"));
        if (documents.documentState === next) {
          generation.completeSource = withCastleStyle(generation.completeSource, style);
          generation.completeResult = next.appearance === "town" ? next : null;
          generation.completeResultSettings =
            next.appearance === "town" ? JSON.stringify(generation.generateSettings) : null;
          rememberGenerationState();
        }
        syncGenerateControls();
        return;
      }
      generation.generateSettings.castle = { ...generation.generateSettings.castle, [key]: input.value };
      // "auto" ground keeps whatever platform the edited castle had.
      if (key === "ground" && input.value === "auto") delete generation.generateSettings.castle.ground;
      if (
        generation.generateSettings.castle.position === "central" &&
        generation.generateSettings.castle.relationship === "integrated"
      )
        generation.generateSettings.castle.relationship = "detached";
      generation.generateSettings.legacyCastles = false;
      syncGenerateControls();
    });
    castleControls.append(label(title, input));
  }
  const riseInput = numberInput(
    String(generation.generateSettings.castle?.groundRiseMeters ?? DEFAULT_CASTLE_RISE_METERS),
    "0",
    "1"
  );
  castleInputs.set("groundRiseMeters", riseInput);
  scope.listen(riseInput, "change", () => {
    const rise = Number(riseInput.value);
    if (!(Number.isFinite(rise) && rise >= 0)) return;
    generation.generateSettings.castle = { ...generation.generateSettings.castle, groundRiseMeters: rise };
    syncGenerateControls();
  });
  castleControls.append(label(editorText("cityEditor.messages.castleGroundRise"), riseInput));
  return { castleControls, castleInputs };
}
