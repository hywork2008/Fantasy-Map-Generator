import type { BuildingAppearanceProfile } from "@/buildings/appearance/types";
import { type ModelVariant, variantId } from "@/buildings/modelVariants";
import { CODEX_TOWN_WALLS, createCodexTownWallPart } from "./codexTownWalls";
import { ARTILLERY_TOWER, ARTILLERY_TOWER_AUTHOR, createDrumTowerPart } from "./opusArtilleryTower";
import { TOWN_WALL_AUTHOR, TOWN_WALLS, type TownWallModel } from "./townWalls";

type Profiled = ModelVariant<[profile?: BuildingAppearanceProfile]>;

const study = (model: TownWallModel): Profiled => ({
  id: variantId(`town-wall.${model.id}`, "default", model.author ?? TOWN_WALL_AUTHOR),
  family: `town-wall.${model.id}`,
  level: "default",
  author: model.author ?? TOWN_WALL_AUTHOR,
  create: profile => model.create(profile)
});

/** BV studies with illustrative curtain wings; Codex and Grok each designed all three, Opus the D-shaped tower. */
export const TOWN_WALL_STUDY_VARIANTS: readonly Profiled[] = [...CODEX_TOWN_WALLS, ...TOWN_WALLS, ARTILLERY_TOWER].map(
  study
);

const STUDY_OF = { wall: "town-curtain-wall", bare: "town-curtain-wall", tower: "town-mural-tower", gate: "town-gate" };

/** Wingless parts CE strings along a circuit, cut from the adopted Codex studies. */
export const TOWN_WALL_PART_VARIANTS: readonly Profiled[] = (["wall", "bare", "tower", "gate"] as const).map(part => ({
  id: variantId(`town-wall-part.${part}`, "default", "Codex GPT-6.1 Sol"),
  family: `town-wall-part.${part}`,
  level: "default",
  author: "Codex GPT-6.1 Sol",
  basedOn: [variantId(`town-wall.${STUDY_OF[part]}`, "default", "Codex GPT-6.1 Sol")],
  create: profile =>
    part === "bare" ? createCodexTownWallPart("wall", false, profile) : createCodexTownWallPart(part, true, profile)
}));

/** Late-medieval curtain tower: the archers' form of Opus's D-shaped study, without its curtain wings. */
export const DRUM_TOWER_PART_VARIANT: Profiled = {
  id: variantId("town-wall-part.drum-tower", "default", ARTILLERY_TOWER_AUTHOR),
  family: "town-wall-part.drum-tower",
  level: "default",
  author: ARTILLERY_TOWER_AUTHOR,
  basedOn: [variantId(`town-wall.${ARTILLERY_TOWER.id}`, "default", ARTILLERY_TOWER_AUTHOR)],
  create: () => createDrumTowerPart()
};
