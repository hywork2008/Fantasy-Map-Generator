import { describe, expect, it } from "vitest";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { createVectorExample } from "@/city-editor/generators/vector/document";
import { parseVectorDocument } from "@/city-editor/services/io/vector/documentCodec";
import { serializeVectorSvg } from "@/city-editor/services/io/vector/exports";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorBlock } from "@/city-editor/types/vector/generation";
import type { VectorLandUseClass } from "@/city-editor/types/vector/landUse";
import type { VectorUrban } from "@/city-editor/types/vector/urban";
import saved from "../../../../docs/analytics/ce-meshless-m5-synthetic-20261107.json";
import { resolveBlockGroundBiome, resolveBlockGroundStyle } from "./blockTextures";
import { vectorRenderData } from "./renderData";

function makeDoc(landClass?: VectorLandUseClass, historicalPeriod?: VectorCityDocument["context"]["historicalPeriod"]) {
  const doc = createVectorExample();
  if (historicalPeriod) doc.context.historicalPeriod = historicalPeriod;
  if (landClass) {
    doc.environment = {
      ...doc.environment,
      landUse: { version: 1, landClass, zones: [] }
    } as VectorCityDocument["environment"];
  }
  return doc;
}

const reachableBlock: VectorBlock = {
  id: "b1",
  outer: [
    [0, 0],
    [20, 0],
    [20, 20],
    [0, 20]
  ],
  holes: [],
  reachable: true,
  area: 400
};

function makeDistrict(overrides: Partial<VectorUrban["districts"][number]>): VectorUrban["districts"][number] {
  return {
    id: "b1",
    use: "residential",
    inside: true,
    polygon: reachableBlock,
    ...overrides
  };
}

describe("blockTextures", () => {
  it("maps landClass values to block ground biomes", () => {
    expect(resolveBlockGroundBiome(makeDoc("temperate"))).toBe("temperate");
    expect(resolveBlockGroundBiome(makeDoc("desert"))).toBe("desert");
    expect(resolveBlockGroundBiome(makeDoc("steppe"))).toBe("steppe");
    expect(resolveBlockGroundBiome(makeDoc("wetland"))).toBe("wetland");
    expect(resolveBlockGroundBiome(makeDoc("moor"))).toBe("wetland");
    expect(resolveBlockGroundBiome(makeDoc("boreal"))).toBe("boreal");
    expect(resolveBlockGroundBiome(makeDoc("cold"))).toBe("boreal");
  });

  it("never leaks internal river or hazard zoning colors into block ground styles", () => {
    const doc = makeDoc("temperate", "highMedieval");
    const river = resolveBlockGroundStyle(doc, reachableBlock, makeDistrict({ use: "river" }));
    const hazard = resolveBlockGroundStyle(doc, reachableBlock, makeDistrict({ use: "hazard" }));
    expect(river.style).toBe("packed-earth");
    expect(river.fallbackColor).not.toBe("#b9cec7");
    expect(hazard.style).toBe("packed-earth");
    expect(hazard.fallbackColor).not.toBe("#c9b6b0");
  });

  it("selects paving style by period, ward, and wall enclosure", () => {
    const medieval = makeDoc("temperate", "highMedieval");
    expect(
      resolveBlockGroundStyle(medieval, reachableBlock, makeDistrict({ use: "commerce", ward: "market" })).style
    ).toBe("cobble");
    expect(resolveBlockGroundStyle(medieval, reachableBlock, makeDistrict({ ward: "craftsmen" })).style).toBe(
      "packed-earth"
    );
    expect(resolveBlockGroundStyle(medieval, reachableBlock, makeDistrict({ inside: false })).style).toBe(
      "earth-weeds"
    );

    const modern = makeDoc("temperate", "rocketryEra");
    expect(
      resolveBlockGroundStyle(modern, reachableBlock, makeDistrict({ use: "commerce", ward: "market" })).style
    ).toBe("concrete");
    expect(resolveBlockGroundStyle(modern, reachableBlock, makeDistrict({ ward: "craftsmen" })).style).toBe("concrete");
  });

  it("emits ground patterns and urban tree layer in serialized SVG", () => {
    const doc = parseVectorDocument(JSON.stringify(saved))!;
    const svg = serializeVectorSvg(doc, "housing");
    const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
    expect(parsed.querySelector("parsererror")).toBeNull();
    expect(parsed.querySelectorAll('defs pattern[id^="ce-vector-ground-"]').length).toBeGreaterThanOrEqual(4);
    const blocks = Array.from(parsed.querySelectorAll("[data-vector-block]"));
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(block.getAttribute("fill")).toMatch(/^url\(#ce-vector-ground-/);
      expect(block.getAttribute("data-vector-ground-style")).toMatch(/^(cobble|concrete|packed-earth|earth-weeds)$/);
    }
    const treeLayer = parsed.querySelector("[data-vector-urban-trees]");
    expect(treeLayer).not.toBeNull();
    const uses = Array.from(treeLayer!.querySelectorAll("use"));
    expect(uses.length).toBeGreaterThan(0);
    const data = vectorRenderData(doc, "housing");
    const blocked = data.surfaces
      .filter(s => s.kind === "building" || s.kind === "river" || s.kind === "wall")
      .flatMap(s => s.polygons);
    for (const el of uses) {
      const m = /translate\(([-\d.]+)\s+([-\d.]+)\)/.exec(el.getAttribute("transform") ?? "");
      expect(m).not.toBeNull();
      const pt: [number, number] = [Number(m![1]), -Number(m![2])];
      for (const poly of blocked) {
        const inside = pointInPolygon(pt, poly.outer) && !poly.holes.some(h => pointInPolygon(pt, h));
        expect(inside).toBe(false);
      }
    }
  });
});
