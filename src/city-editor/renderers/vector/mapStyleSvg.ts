import { regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { element } from "@/city-editor/renderers/svgPrimitives";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { type MapStyleLook, type MapTone, mixColors, styledColor, toneByHue } from "./mapStyles";
import { type PaperTexture, paperTextureUrl } from "./paperTexture";

export interface MapFrame {
  center: Point;
  extent: number;
}

/** Recolours a drawn part (a ground pattern, a tree, a landmark's art) in place. */
export function restyleDrawing(root: Element, look: MapStyleLook, tone: MapTone): void {
  for (const node of [root, ...Array.from(root.querySelectorAll("*"))])
    for (const name of ["fill", "stroke"]) {
      const color = node.getAttribute(name);
      if (color) node.setAttribute(name, styledColor(look, toneByHue(color) ?? tone, color));
    }
}

/** The shores as open lines: what of the water's outline lies on the sheet's edge is no shore. */
function shoreLines(polygons: readonly VectorPolygon[], { center, extent }: MapFrame): string {
  const half = extent / 2 - 0.5,
    onEdge = (a: Point, b: Point) =>
      [0, 1].some(axis =>
        [-1, 1].some(side => (a[axis] - center[axis]) * side >= half && (b[axis] - center[axis]) * side >= half)
      );
  const parts: string[] = [];
  for (const ring of polygons.flatMap(p => [p.outer, ...p.holes])) {
    let drawing = false;
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      if (onEdge(a, b)) {
        drawing = false;
        return;
      }
      if (!drawing) parts.push(`M${a[0]} ${-a[1]}`);
      parts.push(`L${b[0]} ${-b[1]}`);
      drawing = true;
    });
  }
  return parts.join(" ");
}

/** The shoreline and the lines following it out on the water, over the drawn water. */
export function shoreLayer(
  defs: Element,
  sceneId: number,
  look: MapStyleLook,
  water: readonly VectorPolygon[],
  waterColor: string,
  frame: MapFrame
): SVGElement | undefined {
  let joined: VectorPolygon[];
  try {
    joined = regionBoolean([...water], [], "union", false);
  } catch {
    // The shore lines are an ornament: a map whose waters cannot be joined is drawn without them.
    return undefined;
  }
  const d = shoreLines(joined, frame);
  if (!d) return undefined;
  const id = `ce-vector-shore-${sceneId}`,
    clip = element("clipPath", { id });
  clip.append(
    element("path", {
      d: joined
        .flatMap(p => [p.outer, ...p.holes])
        .map(ring => `M${ring.map(p => `${p[0]} ${-p[1]}`).join(" L")} Z`)
        .join(" "),
      "clip-rule": "evenodd"
    })
  );
  defs.append(clip);
  const group = element("g", {
      "clip-path": `url(#${id})`,
      fill: "none",
      "stroke-linejoin": "round",
      "pointer-events": "none",
      "data-vector-shore": ""
    }),
    gap = frame.extent / 280,
    line = frame.extent / 1800,
    stroke = (color: string, width: number) =>
      group.append(element("path", { d, stroke: color, "stroke-width": width.toFixed(2) }));
  // Clipped to the water, a stroke shows half its width; a narrower one in the water's colour leaves a line of it.
  for (let i = look.coast.ripples; i > 0; i--) {
    const faded = mixColors(look.coast.color, waterColor, 0.3 + (0.5 * i) / look.coast.ripples);
    stroke(faded, 2 * (gap * i + line));
    stroke(waterColor, 2 * gap * i);
  }
  stroke(look.coast.color, 2 * line * 1.4);
  return group;
}

/** Paper laid over the map, its stains and wear, and a ruled border. */
export function paperLayer(
  defs: Element,
  sceneId: number,
  look: MapStyleLook,
  { center, extent }: MapFrame
): SVGElement | undefined {
  if (!look.texture && !look.border) return undefined;
  const x = center[0] - extent / 2,
    y = -center[1] - extent / 2,
    group = element("g", { "pointer-events": "none", "data-vector-paper": "" }),
    square = (size: number) => ({ width: String(size), height: String(size) }),
    picture = (texture: PaperTexture, size: number) =>
      element("image", { href: paperTextureUrl(texture), ...square(size), preserveAspectRatio: "none" });
  if (look.texture) {
    const { sheet, grain, grainTiles } = look.texture,
      id = `ce-vector-grain-${sceneId}`,
      tile = extent / grainTiles,
      pattern = element("pattern", { id, patternUnits: "userSpaceOnUse", x: String(x), y: String(y), ...square(tile) }),
      stains = picture(sheet, extent);
    pattern.append(picture(grain, tile));
    defs.append(pattern);
    stains.setAttribute("x", String(x));
    stains.setAttribute("y", String(y));
    group.append(element("rect", { x: String(x), y: String(y), ...square(extent), fill: `url(#${id})` }), stains);
  }
  if (look.border)
    for (const [inset, width] of [
      [0.012, 0.0028],
      [0.0175, 0.0008]
    ])
      group.append(
        element("rect", {
          x: String(x + extent * inset),
          y: String(y + extent * inset),
          ...square(extent * (1 - 2 * inset)),
          fill: "none",
          stroke: look.border,
          "stroke-width": String(extent * width)
        })
      );
  return group;
}
