import type { TreeSpecies } from "@/buildings/landscape/trees";
import { forestContains } from "@/city-editor/generators/forestGeometry";
import { landscapeTreeSpecies } from "@/city-editor/renderers/landscapeTreeSpecies";
import type { CityDocument, Point } from "@/city-editor/types/document";
import type { VectorRenderData } from "../renderDataTypes";

type Forest = NonNullable<VectorRenderData["forest"]>;
/** About this many trees tell the mixture of a wood. */
const SAMPLES = 400;

/** What the mesh editor's forest reads of a document. */
export const forestSceneDocument = (f: Forest) =>
  ({
    format: "vector-forest",
    generationSeed: f.seed,
    forestSettings: { density: f.density },
    ...(f.climate.biome ? { biome: f.climate.biome } : {}),
    buildingAppearanceContext: { temperatureC: f.climate.temperatureC },
    fabric: { generation: { settings: { descriptor: { climate: { biomeKey: f.climate.climateBiomeKey } } } } }
  }) as unknown as CityDocument;

const samples = new WeakMap<Forest, TreeSpecies[]>();
/** The species of trees taken evenly over the wood; none where the climate grows no trees. */
export function woodlandSpecies(forest: Forest): TreeSpecies[] {
  const known = samples.get(forest);
  if (known) return known;
  const document = forestSceneDocument(forest),
    regions = forest.regions.map(({ outer, holes }) => {
      const [xs, ys] = [outer.map(p => p[0]), outer.map(p => p[1])];
      return {
        outer: outer as Point[],
        holes: holes as Point[][],
        bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as [number, number, number, number]
      };
    }),
    [left, low, right, high] = [0, 1, 2, 3].map(k =>
      (k < 2 ? Math.min : Math.max)(...regions.map(region => region.bounds[k]))
    ),
    step = Math.max(1, Math.sqrt(((right - left) * (high - low)) / SAMPLES)),
    species: TreeSpecies[] = [];
  for (let x = left + step / 2; x < right; x += step)
    for (let y = low + step / 2; y < high; y += step) {
      const point: Point = [x, y];
      if (!regions.some(region => forestContains(region, point))) continue;
      const tree = landscapeTreeSpecies("garden_parkland", document, point, "woodland");
      if (tree) species.push(tree);
    }
  samples.set(forest, species);
  return species;
}
