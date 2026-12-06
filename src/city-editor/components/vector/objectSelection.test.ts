import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { vectorInputFromEditor } from "@/city-editor/generators/vector/generation/editorInput";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import { DEFAULT_VECTOR_URBAN, generateVectorUrban } from "@/city-editor/generators/vector/generation/urban";
import { EditorLifetime } from "@/city-editor/services/editorLifetime";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { createVectorFabricHousePanel } from "./VectorFabricHousePanel";
import { createVectorWorkbench } from "./VectorWorkbench";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function buildRichDocument(): VectorCityDocument {
  const defaults = defaultGenerationSettings();
  const settings = {
    ...defaults,
    config: { ...defaults.config, coast: "none" as const, rivers: [] },
    targetPopulation: 1200,
    plaza: true,
    temple: true
  };
  const input = vectorInputFromEditor({
    settings,
    seed: "obj-sel",
    frame: { extentMeters: 800, cityRadiusMeters: 220, blockSizeMeters: 50 }
  });
  const base = generateVectorUrban(
    generateVectorSkeleton(input, {
      ...DEFAULT_VECTOR_GENERATION,
      branches: 4
    }).document,
    { ...DEFAULT_VECTOR_URBAN, mode: "medieval-facilities", population: 1200, maxLanes: 4 }
  );
  const doc = structuredClone(base);
  doc.environment ??= { features: {}, hidden: [] };
  doc.environment.monasteries = {
    "monastery:abbey-0": {
      id: "monastery:abbey-0",
      kind: "abbey",
      name: "St. Jude Abbey",
      faceId: "cell-0",
      precinct: [
        [30, 30],
        [70, 30],
        [70, 60],
        [30, 60]
      ],
      wall: [
        [30, 30],
        [70, 30],
        [70, 60],
        [30, 60]
      ],
      gate: [50, 30],
      buildings: [
        {
          role: "church",
          polygon: [
            [35, 38],
            [60, 38],
            [60, 52],
            [35, 52]
          ]
        }
      ],
      courts: [],
      beds: [],
      trees: []
    }
  };
  doc.urban ??= createVectorDocument().urban;
  if (doc.urban) {
    doc.urban.parks = [
      {
        id: "park-ward-0",
        lawns: [
          [
            [-240, -240],
            [-180, -240],
            [-180, -190],
            [-240, -190]
          ]
        ],
        paths: [
          [
            [-240, -215],
            [-180, -215]
          ]
        ],
        tufts: [],
        trees: [{ center: [-210, -210], radius: 6, subCircles: [] }]
      }
    ];
  }
  return doc;
}

describe("2D selection of non-house objects in meshless CE", () => {
  it("selects facilities, plazas, churches, monasteries and parks on click and shows their IDs", () => {
    const doc = buildRichDocument();
    const before = JSON.stringify(doc);
    const root = document.createElement("div"),
      panel = document.createElement("aside"),
      map = document.createElement("main"),
      status = document.createElement("output");
    root.append(panel, map, status);
    document.body.append(root);
    vi.spyOn(SVGElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 400,
      bottom: 400,
      width: 400,
      height: 400,
      toJSON: () => ({})
    });

    const scope = new EditorLifetime(root);
    const inspector = createVectorFabricHousePanel(scope, panel, () => doc);
    let renders = 0;
    const workbench = createVectorWorkbench(
      scope,
      panel,
      map,
      status,
      () => structuredClone(doc),
      () => undefined,
      () => renders++,
      () => doc,
      id => (id ? inspector.select(id) : inspector.clear()),
      id => inspector.selectLine(id),
      selection => (selection ? inspector.selectObject(selection.id, selection) : inspector.clear())
    );
    workbench.refresh();
    const rendersAfterRefresh = renders;

    const click = (el: Element) => el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
    const field = (key: string) => panel.querySelector(`[data-fabric-house-field="${key}"]`)?.textContent;
    const escapeAttr = (value: string) => value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

    // 1. Facility placement
    const facilityEl = map.querySelector<SVGElement>("[data-vector-placement]")!;
    expect(facilityEl).not.toBeNull();
    const facilityId = facilityEl.dataset.vectorPlacement!;
    click(facilityEl);
    expect(renders).toBe(rendersAfterRefresh);
    expect(map.querySelector(`[data-vector-selected-object="${escapeAttr(facilityId)}"]`)).not.toBeNull();
    expect(panel.querySelector<HTMLElement>("[data-vector-fabric-house]")!.hidden).toBe(false);
    expect(field("id")).toBe(facilityId);
    expect(field("model")).toBe(doc.placements[facilityId].modelId);

    // 2. Plaza (market feature)
    const plazaEl = map.querySelector<SVGElement>('[data-vector-feature="feature:civic-plaza"]')!;
    expect(plazaEl).not.toBeNull();
    click(plazaEl);
    expect(map.querySelector('[data-vector-selected-object="feature:civic-plaza"]')).not.toBeNull();
    expect(field("id")).toBe("feature:civic-plaza");
    expect(field("kind")).toBe("market");

    // 3. Church (temple feature)
    const churchEl = map.querySelector<SVGElement>('[data-vector-feature="feature:civic-church"]')!;
    expect(churchEl).not.toBeNull();
    click(churchEl);
    expect(map.querySelector('[data-vector-selected-object="feature:civic-church"]')).not.toBeNull();
    expect(field("id")).toBe("feature:civic-church");
    expect(field("kind")).toBe("temple");

    // 4. Monastery piece
    const monasteryEl = map.querySelector<SVGElement>('[data-vector-feature-kind="monastery"]')!;
    expect(monasteryEl).not.toBeNull();
    const monasteryPieceId = monasteryEl.dataset.vectorFeature!;
    click(monasteryEl);
    expect(map.querySelector(`[data-vector-selected-object="${escapeAttr(monasteryPieceId)}"]`)).not.toBeNull();
    expect(field("id")).toBe(monasteryPieceId);
    expect(field("name")).toBe("St. Jude Abbey");
    expect(field("parent")).toBe("monastery:abbey-0");

    // 5. Park lawn
    const parkEl = map.querySelector<SVGElement>('[data-vector-feature="urban:park:park-ward-0"]')!;
    expect(parkEl).not.toBeNull();
    click(parkEl);
    expect(map.querySelector('[data-vector-selected-object="urban:park:park-ward-0"]')).not.toBeNull();
    expect(field("id")).toBe("urban:park:park-ward-0");
    expect(field("kind")).toBe("park");

    // 6. Selecting a path clears the object highlight and inspector.
    const pathEl = map.querySelector<SVGElement>("[data-vector-path]")!;
    click(pathEl);
    expect(map.querySelector("[data-vector-selected-object]")).toBeNull();
    expect(panel.querySelector<HTMLElement>("[data-vector-fabric-house]")!.hidden).toBe(true);

    expect(renders).toBe(rendersAfterRefresh);
    expect(JSON.stringify(doc)).toBe(before);
    scope.dispose();
  });
});
