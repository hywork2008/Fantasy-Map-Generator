import type { TreeSpecies } from "@/buildings/landscape/trees";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { landscapeTreeSpecies } from "@/city-editor/renderers/landscapeTreeSpecies";
import type { CityDocument, Point } from "@/city-editor/types/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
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
    fabric: {
      generation: {
        settings: {
          vegetation: f.climate.vegetation,
          descriptor: { climate: { biomeKey: f.climate.climateBiomeKey } }
        }
      }
    }
  }) as unknown as CityDocument;

/** The stretches of a level line that lie inside a region. */
function spansAt({ outer, holes }: VectorPolygon, y: number): [from: number, to: number][] {
  const crossings: number[] = [];
  for (const ring of [outer, ...holes])
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length];
      if (ay > y !== by > y) crossings.push(ax + ((bx - ax) * (y - ay)) / (by - ay));
    });
  crossings.sort((a, b) => a - b);
  return crossings.flatMap((x, i): [number, number][] => (i % 2 ? [[crossings[i - 1], x]] : []));
}

/** The points of a square grid inside a region; a region that falls between them gives one of its own. */
function pointsInside(region: VectorPolygon, step: number): Point[] {
  const points: Point[] = [],
    ys = region.outer.map(p => p[1]),
    [low, high] = [Math.min(...ys), Math.max(...ys)];
  for (let j = Math.ceil(low / step - 0.5); (j + 0.5) * step < high; j++) {
    const y = (j + 0.5) * step;
    for (const [from, to] of spansAt(region, y))
      for (let i = Math.ceil(from / step - 0.5); (i + 0.5) * step < to; i++) points.push([(i + 0.5) * step, y]);
  }
  if (points.length) return points;
  const y = (low + high) / 2,
    widest = spansAt(region, y).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
  return widest ? [[(widest[0] + widest[1]) / 2, y]] : [];
}

const samples = new WeakMap<Forest, TreeSpecies[]>();
/** The species of trees taken evenly over the wood; none where the climate grows no trees. */
export function woodlandSpecies(forest: Forest): TreeSpecies[] {
  const known = samples.get(forest);
  if (known) return known;
  const document = forestSceneDocument(forest),
    area = forest.regions.reduce((n, region) => n + regionArea(region), 0),
    step = Math.max(1, Math.sqrt(area / SAMPLES)),
    species: TreeSpecies[] = [];
  for (const region of forest.regions)
    for (const point of pointsInside(region, step)) {
      const tree = landscapeTreeSpecies("garden_parkland", document, point, "woodland");
      if (tree) species.push(tree);
    }
  samples.set(forest, species);
  return species;
}
