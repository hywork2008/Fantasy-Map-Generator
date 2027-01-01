import { type Author, DEFAULT_AUTHOR } from "@/buildings/authors";
import { compactModel } from "@/buildings/compactModel";
import type { TreeQuality } from "@/buildings/landscape/treeQuality";
import { createModelAssembly, type ModelPartFactory } from "@/buildings/modelParts";
import { variantId } from "@/buildings/modelVariants";
import { fitMonastery, type Monastery, type MonasteryKind } from "@/city-editor/generators/monasteryLayout";
import { makeRng } from "@/city-editor/generators/prng";
import {
  blenderMonasteryBuilds,
  createBlenderMonasteryBuilding,
  createBlenderMonasteryCloister,
  createBlenderMonasteryWall
} from "./blenderMonastery";
import { createHighFriaryBuilding, createHighFriaryCloister, createHighFriaryWall } from "./friaryDetails";
import {
  createMonasteryBuilding,
  createMonasteryCloister,
  createMonasterySlab,
  createMonasteryTree,
  createMonasteryWall,
  createMonasteryWell,
  monasteryContext
} from "./monasteryComponents";
import { createHighOrthodoxBuilding } from "./orthodoxDetails";

/** Who made the Blender religious houses (blenderMonastery.ts). */
export const BLENDER_MONASTERY_AUTHOR: Author = "Claude Opus 5.5";

/** A fixed example of the same fitted programme used by generated CE religious houses. */
export function monasteryPreviewPlan(kind: MonasteryKind = "friary"): Monastery {
  return fitMonastery({
    kind,
    id: kind === "friary" ? "mendicant-friary" : kind === "abbey" ? "abbey" : "orthodox-monastery",
    faceId: "preview",
    ring:
      kind === "friary"
        ? [
            [-40, -35],
            [40, -35],
            [40, 35],
            [-40, 35]
          ]
        : [
            [-50, -45],
            [50, -45],
            [50, 45],
            [-50, 45]
          ],
    margin: 5,
    rng: makeRng(`bv-${kind}`),
    maxScale: 1,
    minScale: 1
  })!.monastery;
}

export interface MonasteryRenderOptions {
  /** Building detail is independent of vegetation and well quality. */
  architectureQuality?: "low" | "high";
  /** Omitted means all parts; an empty array intentionally creates an empty assembly. */
  partIds?: readonly string[];
  /** Vegetation has its own budget; never inherit the standalone tree's Ultra default. "none": the caller draws the plan's trees. */
  vegetationQuality?: TreeQuality | "none";
  /** Keep the original standalone well available without coupling it to the building tier. */
  wellQuality?: "low" | "default";
  /**
   * The Latin houses' church, ranges, towers, gatehouse, cloister and wall on Blender parts (blenderMonastery.ts,
   * mv-blender-variable-kits.md V6); domes and other faiths' houses keep these builders.
   */
  architecture?: "blender";
}

/** Enumerate factories without constructing any geometry or changing the saved plan. */
export function monasteryPartFactories(
  plan: Monastery = monasteryPreviewPlan(),
  elevation = 0,
  foundationBottom = elevation,
  options: MonasteryRenderOptions = {}
): ModelPartFactory[] {
  const high = options.architectureQuality === "high";
  const context = monasteryContext(plan, elevation, foundationBottom);
  const { scale } = context;
  const result: ModelPartFactory[] = [];
  const blender = options.architecture === "blender";
  const add = (
    id: string,
    role: string,
    create: ModelPartFactory["create"],
    quality: ModelPartFactory["quality"] = "low",
    basedOn?: string[],
    author: Author = DEFAULT_AUTHOR
  ) => result.push({ id: `${plan.id}:${id}`, role, quality, author, basedOn, create });
  const latin =
    blender &&
    blenderMonasteryBuilds(
      context,
      plan.buildings.findIndex(b => b.role === "church")
    );
  if (foundationBottom < elevation - 0.01)
    add("foundation", "foundation", () =>
      createMonasterySlab(
        "precinct-foundation",
        plan.precinct,
        [],
        foundationBottom,
        elevation - foundationBottom,
        "stone"
      )
    );
  for (const [index, court] of plan.courts.entries())
    add(`court:${index}`, court.kind, () =>
      createMonasterySlab(
        `friary-${court.kind}`,
        court.polygon,
        [],
        elevation + 0.01,
        0.03,
        court.kind === "yard" ? "earth" : "green"
      )
    );
  for (const [index, bed] of plan.beds.entries())
    add(`bed:${index}`, "herb-bed", () =>
      createMonasterySlab("herb-bed", bed, [], elevation + 0.04, 0.15 * scale, "earth")
    );
  for (const [index, building] of plan.buildings.entries())
    if (blender && blenderMonasteryBuilds(context, index))
      add(
        `building:${index}`,
        building.role,
        () => createBlenderMonasteryBuilding(context, index, high),
        high ? "high" : "low",
        undefined,
        BLENDER_MONASTERY_AUTHOR
      );
    else
      add(
        `building:${index}`,
        building.role,
        () =>
          high
            ? plan.kind === "orthodoxMonastery"
              ? createHighOrthodoxBuilding(context, index)
              : createHighFriaryBuilding(context, index)
            : createMonasteryBuilding(context, index),
        high ? "high" : "low"
      );
  if (plan.walk)
    if (latin)
      add(
        "cloister",
        "cloister",
        () => createBlenderMonasteryCloister(context, high),
        high ? "high" : "low",
        undefined,
        BLENDER_MONASTERY_AUTHOR
      );
    else
      add(
        "cloister",
        "cloister",
        () => (high ? createHighFriaryCloister(context) : createMonasteryCloister(context)),
        high ? "high" : "low"
      );
  if (plan.wall.length > 1)
    if (latin)
      add(
        "wall",
        "precinct-wall",
        () => createBlenderMonasteryWall(context, high),
        high ? "high" : "low",
        undefined,
        BLENDER_MONASTERY_AUTHOR
      );
    else
      add(
        "wall",
        "precinct-wall",
        () => (high ? createHighFriaryWall(context) : createMonasteryWall(context)),
        high ? "high" : "low"
      );
  const vegetation = options.vegetationQuality ?? "low";
  for (const [index] of vegetation === "none" ? [] : plan.trees.entries()) {
    const quality = vegetation as TreeQuality;
    add(`tree:${index}`, "vegetation", () => createMonasteryTree(context, index, quality), quality, [
      variantId("tree.garden-parkland", quality, DEFAULT_AUTHOR)
    ]);
  }
  if (plan.well) {
    const quality = options.wellQuality ?? "low";
    add("well", "well", () => createMonasteryWell(context, quality), quality, [
      quality === "low"
        ? variantId("well.medieval", "low", DEFAULT_AUTHOR)
        : variantId("well.medieval", "default", "Claude Opus 5.5", "blender")
    ]);
  }
  return result;
}

/** Selected parts retain their fitted world placement and own only the resources they build. */
export function createMonastery(
  plan: Monastery = monasteryPreviewPlan(),
  elevation = 0,
  foundationBottom = elevation,
  options: MonasteryRenderOptions = {}
) {
  const factories = monasteryPartFactories(plan, elevation, foundationBottom, options);
  const selected =
    options.partIds === undefined
      ? factories
      : options.partIds.map(id => {
          const factory = factories.find(part => part.id === id);
          if (!factory) throw new Error(`Unknown monastery part: ${id}`);
          return factory;
        });
  if (new Set(selected.map(part => part.id)).size !== selected.length)
    throw new Error("Duplicate monastery part selection");
  return assembleMonasteryParts(plan.kind === "friary" ? "mendicant-friary" : plan.kind, selected);
}

export function assembleMonasteryParts(name: string, parts: readonly ModelPartFactory[]) {
  const model = createModelAssembly(name, parts);
  return parts.some(part => part.quality === "high") ? compactModel(model, { mergeEquivalentMaterials: true }) : model;
}

/** Backwards-compatible friary entry points for callers requesting that specific programme. */
export const friaryPreviewPlan = () => monasteryPreviewPlan("friary");
export const createFriary = (
  plan: Monastery = friaryPreviewPlan(),
  elevation = 0,
  foundationBottom = elevation,
  options: MonasteryRenderOptions = {}
) => createMonastery(plan, elevation, foundationBottom, options);
