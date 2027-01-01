import { japaneseTownPart } from "@/buildings/japanese/japaneseTownManifest";
import { element } from "@/city-editor/renderers/svgPrimitives";
import type { JapaneseModel } from "./japaneseModels";
import type { MapTone } from "./mapStyles";
import type { ShrinePrecinct } from "./shrinePrecincts";

/** What the roofs reach beyond the walls, metres. */
const EAVES_METERS = 0.8;
const RED = "#b5341c";
/** The torii drawn upright as the sign of a shrine, as on Japanese maps: its width in metres. */
const SIGN_METERS = { shrine: 7.5, guardian: 10 };
/** Pillars, tie beam and rising lintel of a torii one unit wide, its feet at 0. */
const SIGN = "M-.31 0V-.78 M.31 0V-.78 M-.4 -.52H.4 M-.5 -.84Q0 -.74 .5 -.84";

const round = (n: number) => String(Math.round(n * 100) / 100);

/** Puts a drawing in a model's frame: x along its width, y out of its front. */
const inFrame = ({ center, angle }: JapaneseModel) =>
  `translate(${round(center[0])} ${round(-center[1])}) rotate(${round((-angle * 180) / Math.PI)})`;

/** A roof from above: its front slope lighter than its back one, its ridge, and a hip at each end where it has them. */
function roof(model: JapaneseModel, hipped: boolean, paint: (tone: MapTone, color: string) => string): SVGElement {
  const [width, , depth] = japaneseTownPart(model.part)!.size,
    w = (width * model.scale[0]) / 2 + (hipped ? EAVES_METERS : 0),
    d = (depth * model.scale[2]) / 2 + (hipped ? EAVES_METERS : 0),
    ridge = hipped ? 0 : -d * 0.3,
    end = hipped ? w - d * 0.8 : w,
    group = element("g", { transform: inFrame(model) }),
    slope = (fill: string, points: [number, number][]) =>
      group.append(
        element("path", {
          d: `M${points.map(p => p.map(round).join(" ")).join("L")}Z`,
          fill: paint("building", fill),
          stroke: paint("facility", hipped ? "#4f3d2e" : RED),
          "stroke-width": ".3",
          "stroke-linejoin": "round"
        })
      );
  slope("#6b5646", [
    [-w, -d],
    [w, -d],
    [end, ridge],
    [-end, ridge]
  ]);
  slope("#8f7862", [
    [-w, d],
    [w, d],
    [end, ridge],
    [-end, ridge]
  ]);
  if (hipped)
    for (const side of [-1, 1])
      slope("#7c6653", [
        [side * w, -d],
        [side * w, d],
        [side * end, ridge]
      ]);
  group.append(
    element("path", {
      d: `M${round(-end)} ${round(ridge)}H${round(end)}`,
      stroke: paint("line", "#3d2f24"),
      "stroke-width": ".55"
    })
  );
  return group;
}

/** The fence, grove and halls of each shrine, and the torii that marks it. */
export function buildShrineLayer(
  shrines: readonly ShrinePrecinct[],
  paint: (tone: MapTone, color: string) => string
): SVGElement | undefined {
  if (!shrines.length) return undefined;
  const layer = element("g", { "data-vector-shrines": "true", "pointer-events": "none" });
  for (const { id, sanctuary, pieces, trees } of shrines) {
    const shrine = element("g", { "data-vector-shrine": id }),
      of = (part: string) => pieces.filter(piece => piece.part === part),
      fence = of("jp.shrine-fence").map(({ center: [x, y], angle, scale }) => {
        const half = scale[0],
          [c, s] = [Math.cos(angle) * half, Math.sin(angle) * half];
        return `M${round(x - c)} ${round(s - y)}L${round(x + c)} ${round(-s - y)}`;
      }),
      torii = of("jp.torii")[0],
      guardian = sanctuary.part === "jp.main-shrine";
    if (fence.length)
      shrine.append(
        element("path", { d: fence.join(""), fill: "none", stroke: paint("line", "#5d4a38"), "stroke-width": ".45" })
      );
    shrine.append(roof(sanctuary, false, paint), ...of("jp.worship-hall").map(hall => roof(hall, true, paint)));
    for (const { point, radiusMeters, species, angleRadians } of trees) {
      const pine = species === "scots_pine",
        r = radiusMeters;
      // A pine's crown in lobes, a broadleaved tree's round.
      shrine.append(
        element("path", {
          d: `${Array.from({ length: 16 }, (_, i) => {
            const a = angleRadians + (i * Math.PI) / 8,
              reach = r * (i % 2 && pine ? 0.68 : 1);
            return `${i ? "L" : "M"}${round(point[0] + Math.cos(a) * reach)} ${round(Math.sin(a) * reach - point[1])}`;
          }).join("")}Z`,
          fill: paint("green", pine ? "#3f6340" : "#55804b"),
          stroke: paint("green", "#2c472d"),
          "stroke-width": ".25",
          "stroke-linejoin": "round"
        })
      );
    }
    const [x, y] = (torii ?? sanctuary).center,
      size = guardian ? SIGN_METERS.guardian : SIGN_METERS.shrine;
    for (const [stroke, width] of [
      ["#fbf3df", 0.22],
      [RED, 0.11]
    ] as const)
      shrine.append(
        element("path", {
          d: SIGN,
          transform: `translate(${round(x)} ${round(-y + size * 0.4)}) scale(${size})`,
          fill: "none",
          stroke: stroke === RED ? paint("facility", RED) : stroke,
          "stroke-width": String(width),
          "stroke-linecap": "round"
        })
      );
    layer.append(shrine);
  }
  return layer;
}
