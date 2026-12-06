// docs/plan/layer-registry.md. The Layers panel, the WebGL toggle set, the paint pass and the button
// clicks are built from MAP_LAYERS; the list's own rules, the label rule and the saved-SVG binding
// are tested here.
import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { viewContext } from "@/context/viewContext";
import { bindViewLayersFromSvg, createViewLayers } from "@/initViewLayers";
import { DEFAULT_LAYERS } from "@/store/layerState";
import {
  EXTENSION_LAYERS_DRAW_ORDER,
  eraseMapLayers,
  MAP_LAYER_DRAW_STEPS,
  MAP_LAYER_TOGGLES,
  MAP_LAYERS,
  mapLayerChildId
} from "./layers";

const markup = (node: ReactNode) => (isValidElement(node) ? renderToStaticMarkup(node) : String(node));

describe("MAP_LAYERS", () => {
  it("has unique SVG ids and toggle ids", () => {
    const svgIds = MAP_LAYERS.flatMap(layer => [layer.svgId, ...(layer.children ?? []).map(mapLayerChildId)]).filter(
      Boolean
    );
    expect(new Set(svgIds).size).toBe(svgIds.length);
    const toggleIds = MAP_LAYER_TOGGLES.map(layer => layer.toggle.id);
    expect(new Set(toggleIds).size).toBe(toggleIds.length);
  });

  it("gives each painted layer and the extension hooks their own draw order", () => {
    const orders = [...MAP_LAYER_TOGGLES.flatMap(layer => layer.toggle.drawOrder ?? []), EXTENSION_LAYERS_DRAW_ORDER];
    expect(new Set(orders).size).toBe(orders.length);
    expect(MAP_LAYER_DRAW_STEPS).toHaveLength(orders.length);
  });

  it("gives an empty-check selector exactly to the buttons that draw only when empty", () => {
    for (const { toggle } of MAP_LAYER_TOGGLES) {
      if (toggle.action === "custom") continue;
      expect(toggle.action.emptySelector !== undefined, toggle.id).toBe(toggle.action.redraw === "ifEmpty");
    }
  });

  it("underlines the shortcut letter in the panel labels", () => {
    const names = Object.fromEntries(DEFAULT_LAYERS.map(layer => [layer.id, markup(layer.name)]));
    expect(names).toMatchObject({
      toggleBiomes: "<u>B</u>iomes",
      toggleBorders: "Bor<u>d</u>ers",
      togglePopulation: "Populatio<u>n</u>",
      toggleCompass: "<u>W</u>ind Rose",
      toggleEmblems: "Emblems",
      toggleRulers: "Rulers",
      toggleCoastalHabitats: "Coastal Habitats"
    });
    expect(DEFAULT_LAYERS).toHaveLength(MAP_LAYER_TOGGLES.length);
  });

  describe("binds a saved map SVG", () => {
    const viewboxIds = () => [...(document.getElementById("viewbox") as Element).children].map(child => child.id);
    const bind = () =>
      bindViewLayersFromSvg(document.getElementById("map") as unknown as SVGSVGElement, {
        updateWebglCanvas: false,
        dispatchReinit: false
      });

    it("keeps the startup order when rebinding the startup SVG", () => {
      document.body.innerHTML =
        '<svg id="map"><defs><g id="deftemp"></g></defs><g id="viewbox"></g><g id="scaleBar"></g></svg>';
      createViewLayers();
      const created = (document.getElementById("map") as Element).outerHTML;
      bind();
      expect((document.getElementById("map") as Element).outerHTML).toBe(created);
    });

    it("adds missing layers at their listed place and keeps the saved order of the rest", () => {
      const saved = [
        "ocean",
        "lakes",
        "landmass",
        "texture",
        "terrs",
        "biomes",
        "markers",
        "coastline",
        "routes",
        "labels",
        "armies",
        "combatDeaths"
      ];
      document.body.innerHTML = `<svg id="map"><defs><g id="deftemp"></g></defs><g id="viewbox">${saved
        .map(id => `<g id="${id}"></g>`)
        .join("")}</g><g id="scaleBar"></g></svg>`;
      bind();
      const ids = viewboxIds();
      const nextOf = (id: string) => ids[ids.indexOf(id) + 1];
      expect(ids.indexOf("lakes")).toBeLessThan(ids.indexOf("landmass")); // saved custom order kept
      expect(nextOf("enclosure")).toBe("landmass"); // pinned before landmass
      expect(nextOf("biomes")).toBe("coastalHabitats"); // created after the previous listed layer
      expect(nextOf("coastalHabitats")).toBe("terrs"); // pinned after coastalHabitats
      expect(nextOf("coastline")).toBe("routes");
      expect(nextOf("combatDeaths")).toBe("armies");
      expect(nextOf("markers")).toBe("frontierForts");
      expect(document.querySelector("#routes > #railways")).not.toBeNull();
      expect(viewContext.danger.node()?.id).toBe("danger");
      expect(viewContext.fogging.node()?.id).toBe("fogging");
    });
  });

  it("erases switched-off and extension layers before a world is replaced", () => {
    document.body.innerHTML =
      '<svg id="map"><defs><g id="deftemp"></g></defs><g id="viewbox"></g><g id="scaleBar"></g></svg>';
    createViewLayers();
    const viewbox = document.getElementById("viewbox") as Element;
    // Hidden layers keep their content when switched off (Ice, Relief), which used to survive a load.
    viewContext.ice.html('<polygon points="0,0 1,1 1,0"></polygon>').classed("fmg-layer-hidden", true);
    viewContext.terrain.html('<use href="#relief-hill-1"></use>').classed("fmg-layer-hidden", true);
    viewbox.insertAdjacentHTML("beforeend", '<g id="extensionLayer"><path d="M0 0"></path></g>');

    eraseMapLayers(viewContext);

    expect(viewContext.ice.node()?.childElementCount).toBe(0);
    expect(viewContext.terrain.node()?.childElementCount).toBe(0);
    expect(document.querySelector("#extensionLayer")?.childElementCount).toBe(0);
    expect(document.getElementById("burgLabels")).not.toBeNull();
  });
});
