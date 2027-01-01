import { japaneseTownPart } from "@/buildings/japanese/japaneseTownManifest";
import { element } from "@/city-editor/renderers/svgPrimitives";
import type { JapaneseWorkshop } from "./japaneseHouses";
import type { JapaneseModel } from "./japaneseModels";
import type { MapTone } from "./mapStyles";

const STOREYS: Readonly<Record<string, number>> = { "jp.pagoda.five": 5, "jp.pagoda.three": 3 };
const INK = "#3d2f24";
const round = (n: number) => String(Math.round(n * 100) / 100);

/** The roofs of a pagoda from above, one within the other. */
function roofs(model: JapaneseModel, storeys: number, paint: (tone: MapTone, color: string) => string): SVGElement {
  const { bounds } = japaneseTownPart(model.part)!,
    eaves = bounds.max[0],
    group = element("g", {
      transform: `translate(${round(model.center[0])} ${round(-model.center[1])}) rotate(${round((-model.angle * 180) / Math.PI)})`
    });
  for (let i = 0; i < storeys; i++) {
    const r = eaves * (1 - (0.62 * i) / storeys);
    group.append(
      element("path", {
        d: `M${round(-r)} ${round(-r)}H${round(r)}V${round(r)}H${round(-r)}Z`,
        fill: paint("building", i % 2 ? "#87888a" : "#6f7175"),
        stroke: paint("line", INK),
        "stroke-width": ".25"
      })
    );
  }
  group.append(
    element("path", {
      d: `M${round(-eaves)} ${round(-eaves)}L${round(eaves)} ${round(eaves)}M${round(-eaves)} ${round(eaves)}L${round(eaves)} ${round(-eaves)}`,
      stroke: paint("line", INK),
      "stroke-width": ".25"
    })
  );
  return group;
}

/** The pagodas of a Japanese town (docs/plan/ce-meshless-japanese-pagodas.md §5): the roofs of each where it stands. */
export function buildPagodaLayer(
  workshops: ReadonlyMap<string, JapaneseWorkshop> | undefined,
  paint: (tone: MapTone, color: string) => string
): SVGElement | undefined {
  const towers = [...(workshops ?? [])].flatMap(([id, { precinct = [] }]) =>
    precinct.flatMap(({ model }) => (STOREYS[model.part] ? [{ id, model, storeys: STOREYS[model.part] }] : []))
  );
  if (!towers.length) return undefined;
  const layer = element("g", { "data-vector-pagodas": "true", "pointer-events": "none" });
  for (const { id, model, storeys } of towers) {
    const pagoda = element("g", { "data-vector-pagoda": id, "data-storeys": String(storeys) });
    pagoda.append(roofs(model, storeys, paint));
    layer.append(pagoda);
  }
  return layer;
}
