import { element } from "@/city-editor/renderers/svgPrimitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorLandscapeTree } from "@/city-editor/types/vector/landscape";
import { BLOCK_GROUND_PALETTES, type BlockGroundBiome, resolveBlockGroundBiome } from "./blockTextures";
import type { MapTone } from "./mapStyles";
import { GROVE_OWNER } from "./openGroundTrees";

/** A crown of radius one from above, and the light on it: absolute pairs of coordinates only. */
interface Crown {
  outline: string;
  light: string;
}
const ROUND: Crown = {
    outline:
      "M-.12 -.96C.28 -1.04 .72 -.78 .8 -.38C1.06 -.1 .96 .42 .64 .66C.44 .98 -.06 1.06 -.42 .84C-.84 .82 -1.06 .4 -.92 -.04C-1.02 -.48 -.68 -.9 -.12 -.96Z",
    light: "M-.54 -.34Q-.16 -.72 .28 -.5M-.62 .12Q-.28 -.06 -.1 .14M.16 .32Q.48 .5 .64 .14"
  },
  NEEDLED: Crown = {
    outline: Array.from({ length: 16 }, (_, i) => {
      const a = (i * Math.PI) / 8,
        reach = i % 2 ? 0.62 : 1;
      return `${i ? "L" : "M"}${(Math.cos(a) * reach).toFixed(2)} ${(Math.sin(a) * reach).toFixed(2)}`;
    })
      .join("")
      .concat("Z"),
    light: "M0 -.66L0 .58M-.46 -.2L.46 .2M-.32 .36L.32 -.36"
  },
  FRONDS: Crown = {
    outline:
      "M0 -1C.28 -.82 .28 -.32 .88 -.52C.76 -.15 .32 -.05 .98 .18C.64 .42 .22 .22 .56 .82C.18 .68 .06 .3 -.08 .98C-.32 .68 -.2 .26 -.72 .72C-.64 .32 -.28 .16 -.98 .1C-.62 -.14 -.3 -.06 -.84 -.5C-.4 -.5 -.2 -.32 0 -1Z",
    light: "M-.42 -.38Q-.12 -.64 .2 -.46M-.48 .14Q-.16 -.04 .12 .12"
  };
const crownOf = (species: string): Crown =>
  /pine|spruce|cedar|fir$|cypress|evergreen|yew/.test(species) ? NEEDLED : /palm/.test(species) ? FRONDS : ROUND;

const PAIR = /(-?\d*\.?\d+) (-?\d*\.?\d+)/g;
/** A unit drawing at a tree's place, width and turn, in whole decimetres. */
function placed(drawing: string, { point, radiusMeters: r, angleRadians }: VectorLandscapeTree, shift = 0): string {
  const [c, s] = [Math.cos(angleRadians) * r, Math.sin(angleRadians) * r],
    whole = (n: number) => Math.round(n * 10) / 10;
  return drawing.replace(
    PAIR,
    (_, x, y) => `${whole(point[0] + x * c - y * s + shift * r * 0.8)} ${whole(-point[1] + x * s + y * c + shift * r)}`
  );
}

const SHADOW = "#262b20";

/** The crowns of the town's own trees. A few paths however many trees there are: a town has more than a thousand. */
export function buildTownTreeLayer(
  doc: Readonly<VectorCityDocument>,
  trees: readonly VectorLandscapeTree[],
  paint: (tone: MapTone, color: string) => string
): SVGElement | undefined {
  if (!trees.length) return undefined;
  const biome: BlockGroundBiome = resolveBlockGroundBiome(doc),
    { fillA, fillB, stroke, highlight } = BLOCK_GROUND_PALETTES[biome].tree,
    layer = element("g", {
      "data-vector-town-trees": String(trees.length),
      "pointer-events": "none",
      "stroke-linejoin": "round",
      "stroke-linecap": "round"
    }),
    path = (d: string, attributes: Record<string, string>) => d && layer.append(element("path", { d, ...attributes })),
    shades: [string, VectorLandscapeTree[]][] = [
      [fillA, []],
      [fillB, []]
    ];
  // By a draw of the tree's own, so that neighbours differ.
  for (const tree of trees) shades[Math.floor(tree.angleRadians * 7) % 2][1].push(tree);
  // The crowns of a grove hide the shade between them.
  const single = trees.filter(t => t.ownerId !== GROVE_OWNER);
  path(single.map(t => placed(crownOf(t.species).outline, t, 0.25)).join(""), { fill: SHADOW, "fill-opacity": ".22" });
  for (const [fill, own] of shades)
    path(own.map(t => placed(crownOf(t.species).outline, t)).join(""), {
      fill: paint("green", fill),
      stroke: paint("green", stroke),
      "stroke-width": ".2"
    });
  path(trees.map(t => placed(crownOf(t.species).light, t)).join(""), {
    fill: "none",
    stroke: paint("green", highlight),
    "stroke-opacity": ".7",
    "stroke-width": ".25"
  });
  return layer;
}
