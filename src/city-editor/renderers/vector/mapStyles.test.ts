import { describe, expect, it } from "vitest";
import { createVectorExample } from "@/city-editor/generators/vector/document";
import { renderVectorDocument } from "./documentSvg";
import { mapStyleLook, styledColor, toneByHue, VECTOR_MAP_STYLES } from "./mapStyles";

const draw = (style?: (typeof VECTOR_MAP_STYLES)[number]) =>
  renderVectorDocument(createVectorExample(), undefined, undefined, undefined, undefined, undefined, style);
const fills = (svg: SVGSVGElement) =>
  [...svg.querySelectorAll("[data-vector-frame] > path")].map(path => path.getAttribute("fill"));

describe("2D map styles", () => {
  it("lays the paper over the map as pictures an exported file carries", () => {
    const pictures = [...draw("parchment").querySelectorAll("image")].map(image => image.getAttribute("href")!);
    expect(pictures).toHaveLength(2);
    for (const picture of pictures) {
      const png = atob(picture.replace("data:image/png;base64,", ""));
      expect(png.slice(1, 4)).toBe("PNG");
      expect(png.slice(-8, -4)).toBe("IEND");
    }
    expect(draw().querySelector("image")).toBeNull();
  });
  it("keeps every shape and pick target, and changes the colours in each style", () => {
    const standard = draw(),
      ids = (svg: SVGSVGElement) =>
        [...svg.querySelectorAll("[data-vector-surface]")].map(e => [e.id, e.getAttribute("d")]);
    expect(ids(standard).length).toBeGreaterThan(0);
    for (const style of VECTOR_MAP_STYLES.filter(s => s !== "standard")) {
      const svg = draw(style);
      expect(svg.dataset.mapStyle).toBe(style);
      expect(ids(svg)).toEqual(ids(standard));
      expect(fills(svg)).not.toEqual(fills(standard));
    }
  });
  it("tells water and planting by hue, and keeps the order of light and dark in a tone", () => {
    expect(["#71abc4", "#5f97b0", "#a8cc7e", "#c7ae84", "#ffffff"].map(toneByHue)).toEqual([
      "water",
      "water",
      "green",
      undefined,
      undefined
    ]);
    const look = mapStyleLook("parchment")!,
      red = (color: string) => Number.parseInt(styledColor(look, "building", color).slice(1, 3), 16);
    expect(red("#5b4a3a")).toBeLessThan(red("#b9a585"));
    expect(styledColor(look, "building", "none")).toBe("none");
  });
});
