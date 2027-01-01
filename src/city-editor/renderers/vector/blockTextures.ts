import RBush from "rbush";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { vectorSiteBiome } from "@/city-editor/generators/vector/generation/housingCulture";
import { type PathSample, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { element } from "@/city-editor/renderers/svgPrimitives";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorBlock, VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorUrban } from "@/city-editor/types/vector/urban";
import { historicalPeriodIndex } from "@/types/historicalPeriod";
import { growthRandom } from "@/utils/urbanMorphology";
import type { VectorRenderData } from "./renderDataTypes";

export type BlockGroundStyle = "cobble" | "concrete" | "packed-earth" | "earth-weeds";
export type BlockGroundBiome = "temperate" | "desert" | "steppe" | "wetland" | "boreal";

export interface BlockGroundPalette {
  cobble: { base: string; stoneA: string; stoneB: string; mortar: string; speck: string };
  concrete: { base: string; panel: string; joint: string; aggregate: string };
  packedEarth: { base: string; patchA: string; patchB: string; pebble: string; weed: string };
  earthWeeds: { base: string; patchA: string; patchB: string; weedA: string; weedB: string; grit: string };
  tree: { fillA: string; fillB: string; stroke: string; highlight: string; density: number };
}

export const BLOCK_GROUND_PALETTES: Record<BlockGroundBiome, BlockGroundPalette> = {
  temperate: {
    cobble: { base: "#cfc9bc", stoneA: "#dcd6c8", stoneB: "#c1bab0", mortar: "#9a9386", speck: "#7a8c62" },
    concrete: { base: "#c8c9c4", panel: "#d2d3ce", joint: "#9a9c96", aggregate: "#a8aaa4" },
    packedEarth: { base: "#c8bc9e", patchA: "#bdb091", patchB: "#d2c7ab", pebble: "#9d927b", weed: "#829460" },
    earthWeeds: {
      base: "#bfb693",
      patchA: "#b1a783",
      patchB: "#cdc4a2",
      weedA: "#7c9459",
      weedB: "#95a96b",
      grit: "#9a9074"
    },
    tree: { fillA: "#587c4b", fillB: "#688c53", stroke: "#3b5834", highlight: "#88aa6a", density: 1.0 }
  },
  desert: {
    cobble: { base: "#d6c5a3", stoneA: "#e1d1b0", stoneB: "#c8b590", mortar: "#a69271", speck: "" },
    concrete: { base: "#d4cec0", panel: "#ddd8ca", joint: "#aba494", aggregate: "#b8b1a1" },
    packedEarth: { base: "#d7be92", patchA: "#cbb081", patchB: "#e1ca9f", pebble: "#a88f67", weed: "#999a6a" },
    earthWeeds: {
      base: "#dbc392",
      patchA: "#ceb380",
      patchB: "#e4cfa1",
      weedA: "#939660",
      weedB: "#a8a56e",
      grit: "#b09668"
    },
    tree: { fillA: "#6e8253", fillB: "#7f925f", stroke: "#4c5c39", highlight: "#a2b27c", density: 0.45 }
  },
  steppe: {
    cobble: { base: "#cec6b2", stoneA: "#dad2be", stoneB: "#bfb6a1", mortar: "#978f7c", speck: "#8f9466" },
    concrete: { base: "#cbcac0", panel: "#d4d3ca", joint: "#9e9d93", aggregate: "#acaba1" },
    packedEarth: { base: "#ccbc95", patchA: "#bfb087", patchB: "#d6c8a3", pebble: "#9d8f6e", weed: "#929a5f" },
    earthWeeds: {
      base: "#c8be90",
      patchA: "#bab082",
      patchB: "#d5cb9f",
      weedA: "#8e9a59",
      weedB: "#a7ae6d",
      grit: "#9d926f"
    },
    tree: { fillA: "#637f4c", fillB: "#748f56", stroke: "#445a34", highlight: "#95ad70", density: 0.72 }
  },
  wetland: {
    cobble: { base: "#c0c2b9", stoneA: "#ccd0c6", stoneB: "#b1b4aa", mortar: "#878c82", speck: "#658457" },
    concrete: { base: "#bec3c0", panel: "#c9cecb", joint: "#8f9692", aggregate: "#9ea5a1" },
    packedEarth: { base: "#b7b296", patchA: "#a9a386", patchB: "#c3bea3", pebble: "#87836c", weed: "#688753" },
    earthWeeds: {
      base: "#aeb490",
      patchA: "#9fa681",
      patchB: "#bcc29d",
      weedA: "#5f854d",
      weedB: "#799b5e",
      grit: "#85886c"
    },
    tree: { fillA: "#4b7447", fillB: "#5a864f", stroke: "#325030", highlight: "#7ca264", density: 1.15 }
  },
  boreal: {
    cobble: { base: "#c1c3c2", stoneA: "#ced0cf", stoneB: "#b2b5b5", mortar: "#858a8a", speck: "#6d7f6c" },
    concrete: { base: "#bfc3c5", panel: "#cacdd0", joint: "#909599", aggregate: "#a0a5a9" },
    packedEarth: { base: "#b8b4a6", patchA: "#aaa597", patchB: "#c5c1b3", pebble: "#868379", weed: "#6b7f62" },
    earthWeeds: {
      base: "#b4b4a2",
      patchA: "#a5a694",
      patchB: "#c2c2b1",
      weedA: "#637a5b",
      weedB: "#7d8f72",
      grit: "#85877e"
    },
    tree: { fillA: "#406148", fillB: "#4e7055", stroke: "#294230", highlight: "#6e8e6e", density: 0.9 }
  }
};

const CORE_PAVED_WARDS = new Set(["market", "cathedral", "administration", "merchant", "patriciate", "harbor", "gate"]);
const ROUGH_WARDS = new Set(["slum", "shanty", "farm", "empty"]);
const MAX_URBAN_TREES = 260;

const round2 = (n: number): string => String(Math.round(n * 100) / 100);

export function resolveBlockGroundBiome(doc: Readonly<VectorCityDocument>): BlockGroundBiome {
  const landClass = doc.environment?.landUse?.landClass;
  if (landClass === "desert") return "desert";
  if (landClass === "steppe") return "steppe";
  if (landClass === "wetland" || landClass === "moor") return "wetland";
  if (landClass === "boreal" || landClass === "cold") return "boreal";
  if (landClass === "temperate") return "temperate";

  const biomeKey = vectorSiteBiome(doc.site?.descriptor, doc.context.requestedSettings)?.key?.toLowerCase() ?? "";
  if (/desert|arid|hot/.test(biomeKey)) return "desert";
  if (/steppe|savanna|grass/.test(biomeKey)) return "steppe";
  if (/wetland|marsh|swamp|moor/.test(biomeKey)) return "wetland";
  if (/boreal|cold|taiga|tundra|glacier/.test(biomeKey)) return "boreal";
  return "temperate";
}

export function resolveBlockGroundStyle(
  doc: Readonly<VectorCityDocument>,
  block: Readonly<VectorBlock>,
  district?: VectorUrban["districts"][number]
): { style: BlockGroundStyle; pieceRole: string; fallbackColor: string } {
  const biome = resolveBlockGroundBiome(doc);
  const palette = BLOCK_GROUND_PALETTES[biome];
  const periodIdx = historicalPeriodIndex(doc.context.historicalPeriod);
  const isModern = periodIdx >= historicalPeriodIndex("petroleumEra");
  const isRocketry = periodIdx >= historicalPeriodIndex("rocketryEra");

  let style: BlockGroundStyle;
  if (!district) {
    style = block.reachable ? "packed-earth" : "earth-weeds";
  } else if (!block.reachable || !district.inside || (district.ward && ROUGH_WARDS.has(district.ward))) {
    style = "earth-weeds";
  } else if (isModern) {
    const paved =
      (district.ward && CORE_PAVED_WARDS.has(district.ward)) ||
      district.use === "commerce" ||
      (isRocketry && district.ward === "craftsmen");
    style = paved ? "concrete" : "cobble";
  } else {
    const paved = (district.ward && CORE_PAVED_WARDS.has(district.ward)) || district.use === "commerce",
      // The ground within a capital's blocks is the householders' open yard.
      capital = doc.urban?.settings.plotFabric === "jp-capital-town";
    style = paved && !capital ? "cobble" : "packed-earth";
  }

  const fallbackColor =
    style === "cobble"
      ? palette.cobble.base
      : style === "concrete"
        ? palette.concrete.base
        : style === "packed-earth"
          ? palette.packedEarth.base
          : palette.earthWeeds.base;

  return { style, pieceRole: `ground-${style}`, fallbackColor };
}

function buildCobblePattern(id: string, p: BlockGroundPalette["cobble"]): SVGElement {
  const pat = element("pattern", { id, patternUnits: "userSpaceOnUse", width: "16", height: "16" });
  pat.append(element("rect", { width: "16", height: "16", fill: p.base }));
  const rows: [number, number, number, number, string][] = [
    [0.6, 0.6, 4.4, 3.0, p.stoneA],
    [5.6, 0.6, 4.8, 3.0, p.stoneB],
    [11.0, 0.6, 4.4, 3.0, p.stoneA],
    [-1.6, 4.4, 4.2, 3.0, p.stoneB],
    [3.2, 4.4, 4.8, 3.0, p.stoneA],
    [8.6, 4.4, 4.4, 3.0, p.stoneB],
    [13.6, 4.4, 4.0, 3.0, p.stoneA],
    [0.6, 8.2, 4.8, 3.2, p.stoneB],
    [6.0, 8.2, 4.2, 3.2, p.stoneA],
    [10.8, 8.2, 4.6, 3.2, p.stoneB],
    [-1.2, 12.2, 4.4, 3.2, p.stoneA],
    [3.8, 12.2, 4.6, 3.2, p.stoneB],
    [9.0, 12.2, 4.8, 3.2, p.stoneA],
    [14.4, 12.2, 3.2, 3.2, p.stoneB]
  ];
  for (const [x, y, w, h, fill] of rows) {
    pat.append(
      element("rect", {
        x: String(x),
        y: String(y),
        width: String(w),
        height: String(h),
        rx: "0.7",
        fill,
        "fill-opacity": "0.52",
        stroke: p.mortar,
        "stroke-opacity": "0.32",
        "stroke-width": "0.35"
      })
    );
  }
  if (p.speck) {
    pat.append(
      element("path", {
        d: "M5.2 3.9l.5-.4m5.3 7.8l.4.5m-8.6 3.7l.6-.3m11.2-7.1l.4-.4",
        fill: "none",
        stroke: p.speck,
        "stroke-opacity": "0.42",
        "stroke-width": "0.55",
        "stroke-linecap": "round"
      })
    );
  }
  return pat;
}

function buildConcretePattern(id: string, p: BlockGroundPalette["concrete"]): SVGElement {
  const pat = element("pattern", { id, patternUnits: "userSpaceOnUse", width: "20", height: "20" });
  pat.append(element("rect", { width: "20", height: "20", fill: p.base }));
  pat.append(element("rect", { x: "0", y: "0", width: "10", height: "10", fill: p.panel, "fill-opacity": "0.38" }));
  pat.append(element("rect", { x: "10", y: "10", width: "10", height: "10", fill: p.panel, "fill-opacity": "0.26" }));
  pat.append(
    element("path", {
      d: "M0 10H20 M10 0V20 M0 0H20 M0 0V20",
      fill: "none",
      stroke: p.joint,
      "stroke-opacity": "0.36",
      "stroke-width": "0.4"
    })
  );
  pat.append(
    element("path", {
      d: "M3 4h.1m4.2 3h.1m6.4-4h.1m3.1 4.5h.1M2.5 13h.1m5.3 3.5h.1m5.1-2h.1m4.5 3h.1",
      fill: "none",
      stroke: p.aggregate,
      "stroke-opacity": "0.5",
      "stroke-width": "0.75",
      "stroke-linecap": "round"
    })
  );
  return pat;
}

function buildPackedEarthPattern(id: string, p: BlockGroundPalette["packedEarth"]): SVGElement {
  const pat = element("pattern", { id, patternUnits: "userSpaceOnUse", width: "22", height: "22" });
  pat.append(element("rect", { width: "22", height: "22", fill: p.base }));
  pat.append(
    element("path", {
      d: "M2 5c3-3 7-2 8 1s-1 5-5 4-5-2-3-5zm12 8c2-2 6-1 6 2s-3 4-6 3-2-3 0-5z",
      fill: p.patchA,
      "fill-opacity": "0.48"
    })
  );
  pat.append(
    element("path", {
      d: "M13 2c3-1 6 1 5 4s-5 3-7 1 0-4 2-5zM1 14c3-1 7 1 6 4s-4 3-6 1 0-4 0-5z",
      fill: p.patchB,
      "fill-opacity": "0.44"
    })
  );
  pat.append(
    element("path", {
      d: "M4.5 10.5l.2 0m4.8-4.2l.2 0m9.3 3.4l.2 0m-3.6 8.2l.2 0m-11.1 1.4l.2 0m13.9-14.1l.2 0",
      fill: "none",
      stroke: p.pebble,
      "stroke-opacity": "0.42",
      "stroke-width": "0.9",
      "stroke-linecap": "round"
    })
  );
  pat.append(
    element("path", {
      d: "M8 15.5l-.6-1.4m.6 1.4l.5-1.6m9.2-8.2l-.5-1.3m.5 1.3l.6-1.1",
      fill: "none",
      stroke: p.weed,
      "stroke-opacity": "0.48",
      "stroke-width": "0.45",
      "stroke-linecap": "round"
    })
  );
  return pat;
}

/** Ground with tufts and stones scattered over it: weedy earth, or turf in a turf's colours. */
export function buildEarthWeedsPattern(
  id: string,
  p: BlockGroundPalette["earthWeeds"],
  biome: BlockGroundBiome
): SVGElement {
  const pat = element("pattern", { id, patternUnits: "userSpaceOnUse", width: "24", height: "24" });
  pat.append(element("rect", { width: "24", height: "24", fill: p.base }));
  pat.append(
    element("path", {
      d: "M1 4c4-3 9-1 9 3s-4 5-8 3-4-4-1-6zm13 9c3-3 8-1 8 3s-4 5-8 3-3-4 0-6z",
      fill: p.patchA,
      "fill-opacity": "0.52"
    })
  );
  pat.append(
    element("path", {
      d: "M13 1c4-1 9 1 8 5s-6 4-9 1-2-5 1-6zM2 15c3-2 8 0 8 4s-5 4-8 2-2-4 0-6z",
      fill: p.patchB,
      "fill-opacity": "0.46"
    })
  );
  if (biome === "desert") {
    pat.append(
      element("path", {
        d: "M5 9l.2 0m6.2-3.5l.2 0m8.4 4.2l.2 0m-4.6 8.8l.2 0m-11.2 1.2l.2 0m13.5-15.2l.2 0",
        fill: "none",
        stroke: p.grit,
        "stroke-opacity": "0.52",
        "stroke-width": "1.0",
        "stroke-linecap": "round"
      })
    );
    pat.append(
      element("path", {
        d: "M9 14l-.9-1.2m.9 1.2l.9-1.1m0 0l0-1.4m9.5-5.5l-.8-1m.8 1l.8-.9",
        fill: "none",
        stroke: p.weedA,
        "stroke-opacity": "0.52",
        "stroke-width": "0.5",
        "stroke-linecap": "round"
      })
    );
  } else if (biome === "boreal") {
    pat.append(
      element("path", {
        d: "M4 8l.3 0m7-4l.3 0m9 5l.3 0m-6 9l.3 0m-10 2l.3 0",
        fill: "none",
        stroke: p.grit,
        "stroke-opacity": "0.5",
        "stroke-width": "1.1",
        "stroke-linecap": "round"
      })
    );
    pat.append(
      element("path", {
        d: "M6.5 14c1.2-1 2.8-.6 2.8.8s-1.8 1.6-2.9.8-.7-1 .1-1.6zm10.5-8c1-.9 2.4-.5 2.4.7s-1.5 1.4-2.5.7-.6-.8.1-1.4z",
        fill: p.weedB,
        "fill-opacity": "0.42"
      })
    );
  } else {
    pat.append(
      element("path", {
        d: "M5 8c2.2-1.6 4.8-.6 4.5 1.5s-3 2.5-4.7 1.2S3.4 9.1 5 8zm11.5 8c2-1.4 4.5-.5 4.2 1.4s-2.8 2.2-4.3 1-1.3-1.4.1-2.4z",
        fill: p.weedB,
        "fill-opacity": "0.34"
      })
    );
    pat.append(
      element("path", {
        d: "M6.8 10.2l-.7-1.7m.7 1.7l.1-2.0m-.1 2.0l.8-1.5M18 18.2l-.7-1.6m.7 1.6l.1-1.9m-.1 1.9l.8-1.4M17.5 7l-.6-1.5m.6 1.5l.7-1.4M5 19l-.6-1.4m.6 1.4l.7-1.3",
        fill: "none",
        stroke: p.weedA,
        "stroke-opacity": "0.55",
        "stroke-width": "0.55",
        "stroke-linecap": "round"
      })
    );
    pat.append(
      element("path", {
        d: "M12.5 11.5l.2 0m-8.2 3.2l.2 0m15.3-2.4l.2 0",
        fill: "none",
        stroke: p.grit,
        "stroke-opacity": "0.38",
        "stroke-width": "0.85",
        "stroke-linecap": "round"
      })
    );
  }
  return pat;
}

function buildTreeSymbol(
  id: string,
  biome: BlockGroundBiome,
  fill: string,
  stroke: string,
  highlight: string
): SVGElement {
  const g = element("g", { id });
  g.append(element("circle", { cx: "0.22", cy: "0.28", r: "0.95", fill: "#262b20", "fill-opacity": "0.22" }));
  if (biome === "boreal") {
    g.append(
      element("path", {
        d: "M0 -1 .22 -.56 .56 -.76 .5 -.32 .9 -.36 .6 -.03 1 .22 .52 .3 .6 .74 .2 .56 0 1 -.22 .56 -.62 .74 -.52 .3 -1 .18 -.6 -.06 -.88 -.4 -.44 -.34 -.52 -.78 -.18 -.56Z",
        fill,
        stroke,
        "stroke-width": "0.08"
      })
    );
    g.append(
      element("path", {
        d: "M0 -.66V.58 M-.46 -.2L.46 .2 M-.32 .36L.32 -.36",
        fill: "none",
        stroke: highlight,
        "stroke-opacity": "0.72",
        "stroke-width": "0.1"
      })
    );
  } else if (biome === "desert") {
    g.append(
      element("path", {
        d: "M0 -1C.28 -.82 .28 -.32 .88 -.52C.76 -.15 .32 -.05 .98 .18C.64 .42 .22 .22 .56 .82C.18 .68 .06 .3 -.08 .98C-.32 .68 -.2 .26 -.72 .72C-.64 .32 -.28 .16 -.98 .06C-.66 -.2 -.28 -.12 -.74 -.68C-.36 -.58 -.18 -.28 0 -1Z",
        fill,
        stroke,
        "stroke-width": "0.07"
      })
    );
    g.append(
      element("path", {
        d: "M-.42 -.38Q-.12 -.64 .2 -.46M-.48 .14Q-.16 -.04 .12 .12",
        fill: "none",
        stroke: highlight,
        "stroke-opacity": "0.68",
        "stroke-width": "0.09",
        "stroke-linecap": "round"
      })
    );
  } else {
    g.append(
      element("path", {
        d: "M-.12 -.96C.28 -1.04 .72 -.78 .8 -.38C1.06 -.1 .96 .42 .64 .66C.44 .98 -.06 1.06 -.42 .84C-.84 .82 -1.06 .4 -.92 -.04C-1.02 -.48 -.68 -.9 -.12 -.96Z",
        fill,
        stroke,
        "stroke-width": "0.07"
      })
    );
    g.append(
      element("path", {
        d: "M-.54 -.34Q-.16 -.72 .28 -.5 M-.62 .12Q-.28 -.06 -.1 .14 M.16 .32Q.48 .5 .64 .14",
        fill: "none",
        stroke: highlight,
        "stroke-opacity": "0.7",
        "stroke-width": "0.1",
        "stroke-linecap": "round"
      })
    );
  }
  return g;
}

export function appendBlockGroundPatterns(
  defs: Element,
  sceneId: number,
  doc: Readonly<VectorCityDocument>
): Record<BlockGroundStyle, string> {
  const biome = resolveBlockGroundBiome(doc);
  const palette = BLOCK_GROUND_PALETTES[biome];
  const ids: Record<BlockGroundStyle, string> = {
    cobble: `ce-vector-ground-${sceneId}-cobble`,
    concrete: `ce-vector-ground-${sceneId}-concrete`,
    "packed-earth": `ce-vector-ground-${sceneId}-packed-earth`,
    "earth-weeds": `ce-vector-ground-${sceneId}-earth-weeds`
  };
  defs.append(
    buildCobblePattern(ids.cobble, palette.cobble),
    buildConcretePattern(ids.concrete, palette.concrete),
    buildPackedEarthPattern(ids["packed-earth"], palette.packedEarth),
    buildEarthWeedsPattern(ids["earth-weeds"], palette.earthWeeds, biome),
    buildTreeSymbol(
      `ce-vector-tree-${sceneId}-a`,
      biome,
      palette.tree.fillA,
      palette.tree.stroke,
      palette.tree.highlight
    ),
    buildTreeSymbol(
      `ce-vector-tree-${sceneId}-b`,
      biome,
      palette.tree.fillB,
      palette.tree.stroke,
      palette.tree.highlight
    )
  );
  return {
    cobble: `url(#${ids.cobble})`,
    concrete: `url(#${ids.concrete})`,
    "packed-earth": `url(#${ids["packed-earth"]})`,
    "earth-weeds": `url(#${ids["earth-weeds"]})`
  };
}

interface IndexedPoly {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  polygon: VectorPolygon;
}

function indexPolygon(polygon: VectorPolygon): IndexedPoly | undefined {
  if (polygon.outer.length < 3) return undefined;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const [x, y] of polygon.outer) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY, polygon };
}

function inIndexedPoly(pt: Point, poly: IndexedPoly): boolean {
  if (pt[0] < poly.minX || pt[0] > poly.maxX || pt[1] < poly.minY || pt[1] > poly.maxY) return false;
  if (!pointInPolygon(pt, poly.polygon.outer)) return false;
  for (const hole of poly.polygon.holes) {
    if (pointInPolygon(pt, hole)) return false;
  }
  return true;
}

interface IndexedPoint {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  point: Point;
}

function inPolyIndex(pt: Point, index: RBush<IndexedPoly>, pad = 0): boolean {
  const hits = index.search({ minX: pt[0] - pad, minY: pt[1] - pad, maxX: pt[0] + pad, maxY: pt[1] + pad });
  if (!hits.length) return false;
  const test = (p: Point) => {
    for (const poly of hits) {
      if (inIndexedPoly(p, poly)) return true;
    }
    return false;
  };
  if (test(pt)) return true;
  if (pad > 0) {
    const diag = pad * Math.SQRT1_2;
    if (test([pt[0] + pad, pt[1]])) return true;
    if (test([pt[0] - pad, pt[1]])) return true;
    if (test([pt[0], pt[1] + pad])) return true;
    if (test([pt[0], pt[1] - pad])) return true;
    if (test([pt[0] + diag, pt[1] + diag])) return true;
    if (test([pt[0] + diag, pt[1] - diag])) return true;
    if (test([pt[0] - diag, pt[1] + diag])) return true;
    if (test([pt[0] - diag, pt[1] - diag])) return true;
  }
  return false;
}

function buildPolyIndex(
  surfaces: Readonly<VectorRenderData>["surfaces"],
  predicate: (s: VectorRenderData["surfaces"][number]) => boolean
): RBush<IndexedPoly> {
  const tree = new RBush<IndexedPoly>();
  const items: IndexedPoly[] = [];
  for (const s of surfaces) {
    if (!predicate(s)) continue;
    for (const p of s.polygons) {
      const idx = indexPolygon(p);
      if (idx) items.push(idx);
    }
  }
  if (items.length) tree.load(items);
  return tree;
}

export function buildUrbanTreeLayer(
  doc: Readonly<VectorCityDocument>,
  data: Readonly<VectorRenderData>,
  sceneId: number
): SVGGElement | undefined {
  if (data.stage !== "housing") return undefined;
  const blockSurfaces = data.surfaces.filter(s => s.kind === "block");
  if (!blockSurfaces.length) return undefined;

  const biome = resolveBlockGroundBiome(doc);
  const densityFactor = BLOCK_GROUND_PALETTES[biome].tree.density;
  const periodIdx = historicalPeriodIndex(doc.context.historicalPeriod);
  const isFormalAvenue = periodIdx >= historicalPeriodIndex("maritimeEra");
  const seed = doc.recipe.seed;

  const [cx, cy] = data.center;
  const half = data.extentMeters / 2;
  const inFrame = (pt: Point) =>
    pt[0] > cx - half + 2 && pt[0] < cx + half - 2 && pt[1] > cy - half + 2 && pt[1] < cy + half - 2;

  const blockPolys = buildPolyIndex(blockSurfaces, () => true);
  const buildings = buildPolyIndex(
    data.surfaces,
    s =>
      s.kind === "building" ||
      (s.kind === "feature" &&
        (s.heightMeters > 0 || ["structure", "quay", "pier", "cargo", "stall", "ship"].includes(s.pieceRole ?? "")))
  );
  const water = buildPolyIndex(
    data.surfaces,
    s =>
      s.kind === "river" || s.pieceRole === "harbor-water" || s.pieceRole === "ditch" || s.pieceRole === "ditch-water"
  );
  const roads = buildPolyIndex(
    data.surfaces,
    s => s.kind === "road" || s.kind === "junction" || s.kind === "bridge" || s.kind === "access"
  );
  const walls = buildPolyIndex(data.surfaces, s => s.kind === "wall");
  // A shrine has a grove of its own.
  const shrines = new RBush<IndexedPoly>();
  shrines.load((data.shrines ?? []).flatMap(s => indexPolygon({ outer: [...s.ground], holes: [] }) ?? []));

  const placed: { point: Point; radius: number; variant: "a" | "b"; angle: number }[] = [];
  const treePoints = new RBush<IndexedPoint>();
  const existingItems: IndexedPoint[] = (data.landscapeTrees ?? []).map(t => ({
    minX: t.point[0],
    minY: t.point[1],
    maxX: t.point[0],
    maxY: t.point[1],
    point: t.point
  }));
  if (existingItems.length) treePoints.load(existingItems);

  const farEnough = (pt: Point, minDist: number) => {
    const d2 = minDist * minDist;
    const nearby = treePoints.search({
      minX: pt[0] - minDist,
      minY: pt[1] - minDist,
      maxX: pt[0] + minDist,
      maxY: pt[1] + minDist
    });
    for (const item of nearby) {
      const dx = item.point[0] - pt[0],
        dy = item.point[1] - pt[1];
      if (dx * dx + dy * dy < d2) return false;
    }
    return true;
  };
  const recordTree = (point: Point, radius: number, variant: "a" | "b", angle: number) => {
    placed.push({ point, radius, variant, angle });
    treePoints.insert({ minX: point[0], minY: point[1], maxX: point[0], maxY: point[1], point });
  };

  // Street trees along major avenues and roads.
  const streetSpacing = isFormalAvenue ? 18 : 26;
  const streetSkipChance = isFormalAvenue ? 0.12 : 0.35;
  for (const path of data.paths) {
    if (placed.length >= MAX_URBAN_TREES) break;
    if (path.role !== "road") continue;
    const totalWidth = path.width.leftMeters + path.width.rightMeters;
    if (totalWidth < 4.5) continue;
    let samples: PathSample[];
    try {
      samples = samplePath(path);
    } catch {
      continue;
    }
    if (samples.length < 2) continue;
    const totalLen = samples.at(-1)!.distance;
    let sampleIdx = 0;
    for (let dist = streetSpacing * 0.5; dist < totalLen - streetSpacing * 0.3; dist += streetSpacing) {
      if (placed.length >= MAX_URBAN_TREES) break;
      while (sampleIdx < samples.length - 2 && samples[sampleIdx + 1].distance < dist) sampleIdx++;
      const a = samples[sampleIdx],
        b = samples[sampleIdx + 1];
      const segLen = b.distance - a.distance;
      if (segLen < 1e-4) continue;
      const t = (dist - a.distance) / segLen;
      const px = a.point[0] + (b.point[0] - a.point[0]) * t;
      const py = a.point[1] + (b.point[1] - a.point[1]) * t;
      const tx = (b.point[0] - a.point[0]) / Math.hypot(b.point[0] - a.point[0], b.point[1] - a.point[1]);
      const ty = (b.point[1] - a.point[1]) / Math.hypot(b.point[0] - a.point[0], b.point[1] - a.point[1]);
      const nx = -ty,
        ny = tx;

      for (const side of [-1, 1] as const) {
        if (placed.length >= MAX_URBAN_TREES) break;
        const key = `${seed}:st:${path.id}:${Math.round(dist)}:${side}`;
        if (growthRandom(`${key}:keep`) < streetSkipChance) continue;
        if (growthRandom(`${key}:biome`) > densityFactor) continue;
        const radius = 1.9 + growthRandom(`${key}:r`) * 1.1;
        const offset = totalWidth / 2 + radius + 0.4;
        const cand: Point = [px + nx * offset * side, py + ny * offset * side];
        if (!inFrame(cand)) continue;
        if (!inPolyIndex(cand, blockPolys)) continue;
        if (
          inPolyIndex(cand, water, radius * 0.9) ||
          inPolyIndex(cand, walls, radius * 0.9) ||
          inPolyIndex(cand, roads, radius * 0.55)
        )
          continue;
        if (inPolyIndex(cand, buildings, radius * 0.9)) continue;
        if (!farEnough(cand, Math.max(4.5, radius * 2.1))) continue;
        const variant = growthRandom(`${key}:v`) < 0.5 ? "a" : "b";
        const angle = growthRandom(`${key}:a`) * 360;
        recordTree(cand, radius, variant, angle);
      }
    }
  }

  // Block and courtyard trees filling open pockets inside urban blocks.
  for (const surface of blockSurfaces) {
    if (placed.length >= MAX_URBAN_TREES) break;
    const step =
      surface.pieceRole === "ground-earth-weeds" ? 15 : surface.pieceRole === "ground-packed-earth" ? 20 : 28;
    const keepChance =
      (surface.pieceRole === "ground-earth-weeds" ? 0.58 : surface.pieceRole === "ground-packed-earth" ? 0.42 : 0.25) *
      densityFactor;
    for (const poly of surface.polygons) {
      if (placed.length >= MAX_URBAN_TREES) break;
      const idx = indexPolygon(poly);
      if (!idx) continue;
      for (let y = idx.minY + step * 0.4; y < idx.maxY - step * 0.2; y += step) {
        if (placed.length >= MAX_URBAN_TREES) break;
        for (let x = idx.minX + step * 0.4; x < idx.maxX - step * 0.2; x += step) {
          if (placed.length >= MAX_URBAN_TREES) break;
          const key = `${seed}:bt:${surface.id}:${Math.round(x)},${Math.round(y)}`;
          if (growthRandom(`${key}:keep`) > keepChance) continue;
          const radius = 1.8 + growthRandom(`${key}:r`) * 1.6;
          const cand: Point = [
            x + (growthRandom(`${key}:jx`) - 0.5) * step * 0.72,
            y + (growthRandom(`${key}:jy`) - 0.5) * step * 0.72
          ];
          if (!inFrame(cand)) continue;
          if (!inIndexedPoly(cand, idx) || inPolyIndex(cand, shrines)) continue;
          if (
            inPolyIndex(cand, water, radius * 0.9) ||
            inPolyIndex(cand, walls, radius * 0.9) ||
            inPolyIndex(cand, roads, radius * 0.75)
          )
            continue;
          if (inPolyIndex(cand, buildings, radius * 0.9)) continue;
          if (!farEnough(cand, Math.max(5.0, radius * 2.1))) continue;
          const variant = growthRandom(`${key}:v`) < 0.5 ? "a" : "b";
          const angle = growthRandom(`${key}:a`) * 360;
          recordTree(cand, radius, variant, angle);
        }
      }
    }
  }

  if (!placed.length) return undefined;
  const group = element("g", { "data-vector-urban-trees": "true", "pointer-events": "none" }) as SVGGElement;
  for (const t of placed) {
    group.append(
      element("use", {
        href: `#ce-vector-tree-${sceneId}-${t.variant}`,
        transform: `translate(${round2(t.point[0])} ${round2(-t.point[1])}) scale(${round2(t.radius)}) rotate(${round2(t.angle)})`
      })
    );
  }
  return group;
}
