import type { ForestDensity } from "@/city-editor/generators/forestStand";
import { treeSpeciesForClimate } from "@/city-editor/generators/landscapeTreeSpecies";
import { makeRng } from "@/city-editor/generators/prng";
import { element } from "@/city-editor/renderers/svgPrimitives";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorLandscapeTree } from "@/city-editor/types/vector/landscape";
import { BLOCK_GROUND_PALETTES, resolveBlockGroundBiome } from "./blockTextures";
import { type MapTone, mixColors } from "./mapStyles";
import type { VectorRenderData } from "./renderDataTypes";
import { townTree } from "./townFlora";
import { crownPaths } from "./townTreeSvg";

type Woods = NonNullable<VectorRenderData["forest"]>;

/** A wood from above repeats after this many metres, with at most one crown to each square of the other side. */
const TILE_METERS = 104;
const SQUARE_METERS = 5.2;
const CROWN_METERS = [2.5, 4.4] as const;
/** Share of the squares with a crown, and how far the trees at the edge stand apart. */
const STANDS: Readonly<Record<ForestDensity, { chance: number; apart: number }>> = {
  sparse: { chance: 0.4, apart: 11 },
  standard: { chance: 0.72, apart: 7.5 },
  dense: { chance: 1, apart: 5.2 }
};

const treeAt = (woods: Woods, id: string, point: Point, draw: () => number): VectorLandscapeTree[] => {
  const species = treeSpeciesForClimate("garden_parkland", { ...woods.climate, seed: woods.seed }, point, "woodland"),
    radius = CROWN_METERS[0] + (CROWN_METERS[1] - CROWN_METERS[0]) * draw(),
    turn = draw();
  return species ? [townTree(id, "woods", point, radius, species, turn)] : [];
};

const colours = (doc: Readonly<VectorCityDocument>) => {
  const { fillA, fillB, stroke, highlight } = BLOCK_GROUND_PALETTES[resolveBlockGroundBiome(doc)].tree;
  return { fills: [fillA, fillB] as const, stroke, highlight, floor: mixColors(fillA, "#8f9a62", 0.42) };
};

/** The crowns of a wood as a repeating picture: as dense over a whole countryside as over a copse. */
export function appendWoodPattern(
  defs: Element,
  sceneId: number,
  doc: Readonly<VectorCityDocument>,
  woods: Woods | undefined
): string | undefined {
  if (!woods?.regions.length) return undefined;
  const id = `ce-vector-woods-${sceneId}`,
    rng = makeRng(`${woods.seed}:wood-pattern`),
    across = Math.round(TILE_METERS / SQUARE_METERS),
    { chance } = STANDS[woods.density],
    look = colours(doc),
    trees: VectorLandscapeTree[] = [];
  for (let i = 0; i < across; i++)
    for (let j = 0; j < across; j++) {
      const stands = rng() < chance,
        point: Point = [(i + rng()) * SQUARE_METERS, -(j + rng()) * SQUARE_METERS],
        tree = treeAt(woods, `${i},${j}`, point, rng);
      if (!stands) continue;
      // A crown over the picture's edge comes in again on the other side.
      for (const dx of [-TILE_METERS, 0, TILE_METERS])
        for (const dy of [-TILE_METERS, 0, TILE_METERS])
          for (const t of tree) {
            const [x, y] = [t.point[0] + dx, t.point[1] + dy],
              r = t.radiusMeters;
            if (x > -r && x < TILE_METERS + r && y < r && y > -TILE_METERS - r) trees.push({ ...t, point: [x, y] });
          }
    }
  const size = String(TILE_METERS),
    pattern = element("pattern", { id, patternUnits: "userSpaceOnUse", width: size, height: size });
  pattern.append(element("rect", { width: size, height: size, fill: look.floor }), ...crownPaths(trees, look));
  defs.append(pattern);
  return `url(#${id})`;
}

/** The trees along the edges of the woods, each drawn whole, so that no wood ends in a cut. */
export function buildWoodEdge(
  doc: Readonly<VectorCityDocument>,
  woods: Woods | undefined,
  paint: (tone: MapTone, color: string) => string
): SVGElement | undefined {
  if (!woods?.regions.length) return undefined;
  const { apart } = STANDS[woods.density],
    trees = woods.regions.flatMap(({ outer, holes }, region) =>
      [outer, ...holes].flatMap((ring, n) => {
        const rng = makeRng(`${woods.seed}:wood-edge:${region}:${n}:${ring[0]}`),
          // Towards the wood: to the left of an outline that runs counter-clockwise, and of a hole that does not.
          turn = ring.reduce((sum, a, i) => {
            const b = ring[(i + 1) % ring.length];
            return sum + a[0] * b[1] - b[0] * a[1];
          }, 0),
          inward = turn > 0 === (n === 0) ? 1 : -1,
          standing: VectorLandscapeTree[] = [];
        let left = apart * rng();
        ring.forEach((a, i) => {
          const b = ring[(i + 1) % ring.length],
            length = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (length < 1e-6) return;
          const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
          for (; left < length; left += apart * (0.7 + 0.6 * rng())) {
            const into = inward * (2.5 + 1.4 * rng());
            standing.push(
              ...treeAt(
                woods,
                `${region}.${n}.${standing.length}`,
                [a[0] + ux * left - uy * into, a[1] + uy * left + ux * into],
                rng
              )
            );
          }
          left -= length;
        });
        return standing;
      })
    );
  if (!trees.length) return undefined;
  const { fills, stroke, highlight } = colours(doc),
    layer = element("g", {
      "data-vector-wood-edge": String(trees.length),
      "pointer-events": "none",
      "stroke-linejoin": "round",
      "stroke-linecap": "round"
    });
  layer.append(
    ...crownPaths(trees, {
      fills: [paint("green", fills[0]), paint("green", fills[1])],
      stroke: paint("green", stroke),
      highlight: paint("green", highlight)
    })
  );
  return layer;
}
