import { BUILDING_APPEARANCE_PROFILES, type BuildingAppearanceProfile } from "@/buildings/appearance/types";
import { CODEX_TOWN_WALL_PERIOD, CODEX_TOWN_WALLS } from "@/buildings/fortifications/codexTownWalls";
import { GATEHOUSE } from "@/buildings/fortifications/gatehouse";
import { ARTILLERY_TOWER } from "@/buildings/fortifications/opusArtilleryTower";
import { FLANKING_TOWER } from "@/buildings/fortifications/opusFlankingTower";
import { TOWN_WALL_AUTHOR, TOWN_WALLS, type TownWallModel } from "@/buildings/fortifications/townWalls";
import { meshProjection } from "@/buildings/meshProjection";
import { adoptionFacts, fact, label, sourceRow } from "../page/facts";
import { optionMenu, paragraph } from "../page/optionFields";
import { wallWikipedia } from "../wikipedia";
import { modelBounds, sizeText } from "./modelBounds";
import type { Viewer } from "./studyView";

export function addTownWalls(viewer: Viewer): void {
  const { authors, catalogue } = viewer;
  const walls = catalogue.category("Town walls");
  const show = townWallStudy(viewer);
  for (const model of TOWN_WALLS) {
    const button = catalogue.button(walls, model.id, `${model.task} · ${model.name}`);
    const codexModel = CODEX_TOWN_WALLS.find(candidate => candidate.id === model.id)!;
    button.addEventListener("click", () => show(codexModel, button, CODEX_TOWN_WALL_PERIOD));
    authors.register(model.id, { author: TOWN_WALL_AUTHOR, show: () => show(model, button) });
  }
  // These have one edition only, by the author they name.
  for (const model of [GATEHOUSE, FLANKING_TOWER, ARTILLERY_TOWER]) {
    const button = catalogue.button(walls, model.id, `${model.task} · ${model.name}`);
    button.addEventListener("click", () => show(model, button));
    authors.register(model.id, { author: model.author!, primary: true, show: () => button.click() });
  }
}

/** Shows a part of a town wall. The chosen housing culture persists from one part to the next. */
function townWallStudy({ stage, view }: Viewer) {
  let housingCulture: BuildingAppearanceProfile = "legacy";

  /** `viewIndex` picks one of the model's `views`; -1 is the model itself. */
  return function show(
    model: TownWallModel,
    button: HTMLButtonElement,
    period = "High medieval Europe",
    viewIndex = -1
  ): void {
    view.begin({ button, titles: ["Field elevation", "Plan"] });
    view.addOptions(
      paragraph(
        optionMenu({
          caption: "Resolution: ",
          ariaLabel: "Model resolution",
          entries: [["low", "Low resolution (only available tier)"]],
          value: "low",
          change: () => {}
        })
      )
    );
    // W01 and W06 have no roof for the housing culture to colour.
    if (model.task !== "W01" && model.task !== "W06")
      view.addOptions(
        optionMenu({
          caption: "Housing culture: ",
          ariaLabel: "Housing culture",
          entries: BUILDING_APPEARANCE_PROFILES.map(profile => [profile, label(profile)] as const),
          value: housingCulture,
          change: value => {
            housingCulture = value as BuildingAppearanceProfile;
            show(model, button, period, viewIndex);
          }
        })
      );
    if (model.views)
      view.addOptions(
        optionMenu({
          caption: `${model.viewLabel ?? "View"}: `,
          ariaLabel: model.viewLabel ?? "Gatehouse view",
          entries: [model.baseView ?? "Exterior", ...model.views.map(item => item.name)].map(
            (name, index) => [String(index - 1), name] as const
          ),
          value: String(viewIndex),
          change: value => show(model, button, period, Number(value))
        })
      );
    const built = (model.views?.[viewIndex] ?? model).create(housingCulture);
    view.show(built, true);
    const { center, size } = modelBounds(built.group, true);
    stage.aimAround(center, Math.max(size.x, size.y, size.z, 1), [0.85, 0.62, 1.25]);
    view.plans(meshProjection(built, "side"), meshProjection(built, "top"));
    view.appendFacts(
      fact("Model", `${model.task} · ${model.name}`),
      ...adoptionFacts(`town-wall.${model.id}`, "default", model.author ?? TOWN_WALL_AUTHOR),
      fact("Part", model.part),
      fact("Period", model.period ?? period),
      fact("Resolution", "Low — no explicit high-quality edition is registered"),
      fact("Mesh dimensions", sizeText(size)),
      fact("Construction", model.note, wallWikipedia[model.id]),
      fact(
        "Scope",
        model.scope ??
          "Illustrative study of a part CE places around a town when Features → Walls is on. Metre units. Circuit placement is separate."
      )
    );
    for (const source of model.sources) view.appendFacts(sourceRow(source));
  };
}
