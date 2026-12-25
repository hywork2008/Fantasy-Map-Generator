import * as THREE from "three";
import type { LandmarkModel } from "@/buildings/landmarks/architectureKit";
import { meshProjection } from "@/buildings/meshProjection";
import { createModelAssembly } from "@/buildings/modelParts";
import type { ModelPartFactory } from "@/buildings/modelPartTypes";
import { fact, label, sourceRow } from "../page/facts";
import { commandButton, optionMenu, paragraph } from "../page/optionFields";
import { landmarkWikipedia } from "../wikipedia";
import type { Viewer } from "./studyView";

const landmarkModules = import.meta.glob<LandmarkModel>(
  [
    "../../buildings/landmarks/*.ts",
    "!../../buildings/landmarks/*.test.ts",
    "!../../buildings/landmarks/architectureKit.ts",
    "!../../buildings/landmarks/landmarkTestSupport.ts"
  ],
  { eager: true, import: "model" }
);

/** Key of the landmark in modelMetricsWorker.ts, whose glob is one folder higher. */
function metricsPath(model: LandmarkModel): string {
  const file = Object.keys(landmarkModules).find(path => landmarkModules[path] === model)!;
  return file.replace("../../", "../");
}

export function addLandmarks(viewer: Viewer): void {
  for (const style of ["Gothic", "Romanesque", "Imaginary"] as const) {
    const category = viewer.catalogue.category(`${style} landmarks`);
    const models = Object.values(landmarkModules)
      .filter(model => model.style === style)
      .sort((a, b) => a.task.localeCompare(b.task));
    for (const model of models) addLandmark(viewer, category, model);
  }
}

function addLandmark(viewer: Viewer, category: HTMLElement, model: LandmarkModel): void {
  const { view } = viewer;
  const button = viewer.catalogue.button(category, model.id, `${model.task} · ${model.name}`);
  let selectedPart = "all";

  /** `definition` is the model itself or one of its more detailed editions. */
  const show = (definition: LandmarkModel = model, keepControls = false) => {
    const reopen = () => show(definition);
    view.begin({ button, titles: ["Exterior roof plan", "South elevation"], keepOptions: keepControls });
    if (definition.towerGeneration && !keepControls)
      view.addOptions(towerFields(definition.towerGeneration, () => show(definition, true), reopen));
    if (definition.terrainGeneration) view.addOptions(terrainFields(definition.terrainGeneration, reopen));
    const resolution = definition === model ? "low" : definition === model.ultraDetail ? "ultra" : "high";
    if (model.highDetail || model.ultraDetail)
      view.addOptions(
        paragraph(
          optionMenu({
            caption: model.parts ? "Assembly resolution: " : "Resolution: ",
            ariaLabel: "Landmark resolution",
            entries: [
              ["low", "Low resolution (default)"],
              ...(model.highDetail ? [["high", "High resolution"] as const] : []),
              ...(model.ultraDetail ? [["ultra", "Ultra resolution"] as const] : [])
            ],
            value: resolution,
            change: value => show(value === "ultra" ? model.ultraDetail : value === "high" ? model.highDetail : model)
          })
        )
      );
    if (model.ultraDetail)
      view.compare({
        id: model.id,
        levels: [
          { id: "low", label: "Low" },
          ...(model.highDetail ? [{ id: "high", label: "High" }] : []),
          { id: "ultra", label: "Ultra" }
        ],
        selected: resolution
      });
    else if (model.highDetail)
      view.compare({ path: metricsPath(model), quality: definition === model ? "low" : "high" });

    const parts = definition.parts?.();
    const part = parts?.find(candidate => candidate.id === selectedPart);
    if (!part) selectedPart = "all";
    if (parts)
      view.addOptions(
        paragraph(
          optionMenu({
            caption: "View: ",
            ariaLabel: "Assembly part",
            entries: [
              ["all", "Complete assembly"],
              ...parts.map(entry => [entry.id, `${label(entry.role)} · ${label(entry.quality)}`] as const)
            ],
            value: selectedPart,
            change: value => {
              selectedPart = value;
              reopen();
            }
          })
        )
      );
    if (part) view.compare({ path: null, quality: part.quality === "low" ? "low" : "high", viewOnly: true });

    const built = part
      ? (definition.assembleParts ?? (factories => createModelAssembly(model.id, factories)))([part])
      : definition.create();
    view.show(built, !definition.floating);
    if (!keepControls) fitWholeModel(viewer, built.group);
    view.plans(meshProjection(built, "top"), meshProjection(built, "side"));
    appendLandmarkFacts(viewer, model, definition, built.group, part);
    view.appendPartsPanel(built);
    for (const source of definition.sources) view.appendFacts(sourceRow(source));
  };
  button.addEventListener("click", () => {
    selectedPart = "all";
    show();
  });
}

/** Fits the actual bounding sphere to both viewport axes, including very tall spires. */
function fitWholeModel({ stage }: Viewer, group: THREE.Group): void {
  const { camera, controls } = stage;
  const sphere = new THREE.Box3().setFromObject(group).getBoundingSphere(new THREE.Sphere());
  const halfFov = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect));
  const distance = (sphere.radius / Math.sin(halfFov)) * 1.08;
  camera.position.copy(new THREE.Vector3(-1, 0.7, 1.1).normalize().multiplyScalar(distance).add(sphere.center));
  controls.target.copy(sphere.center);
  controls.update();
}

function towerFields(
  generation: NonNullable<LandmarkModel["towerGeneration"]>,
  redraw: () => void,
  reopen: () => void
): HTMLParagraphElement {
  const row = document.createElement("label");
  row.textContent = "Terrace projection: ";
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = "12";
  slider.step = "0.25";
  slider.value = String(generation.overhang);
  slider.setAttribute("aria-label", "Terrace projection");
  const output = document.createElement("output");
  output.value = `${generation.overhang} m`;
  slider.addEventListener("input", () => {
    generation.overhang = slider.valueAsNumber;
    output.value = `${generation.overhang} m`;
    redraw();
  });
  row.append(slider, output);
  const regenerate = commandButton("Randomize corridors", () => {
    generation.regenerate();
    reopen();
  });
  return paragraph(row, document.createElement("br"), regenerate);
}

function terrainFields(
  generation: NonNullable<LandmarkModel["terrainGeneration"]>,
  reopen: () => void
): HTMLParagraphElement {
  const surface = optionMenu({
    caption: "Upper surface: ",
    ariaLabel: "Upper surface",
    entries: [
      ["terrain", "Random terrain"],
      ["flat", "Flat"]
    ],
    value: generation.surface,
    change: value => {
      generation.surface = value === "flat" ? "flat" : "terrain";
      reopen();
    }
  });
  const regenerate = commandButton("Regenerate", () => {
    generation.regenerate();
    reopen();
  });
  return paragraph(surface, " ", regenerate);
}

function appendLandmarkFacts(
  { view }: Viewer,
  model: LandmarkModel,
  definition: LandmarkModel,
  group: THREE.Group,
  part: ModelPartFactory | undefined
): void {
  if (definition.terrainGeneration) view.appendFacts(fact("Seed", definition.terrainGeneration.seed));
  if (definition.towerGeneration) {
    const branches = group.userData.branches as { length: number }[];
    view.appendFacts(
      fact("Seed", definition.towerGeneration.seed),
      fact("Satellite towers", String(branches.length)),
      fact(
        "Corridor clear spans",
        branches.length ? branches.map(branch => `${branch.length.toFixed(1)} m`).join(", ") : "None"
      )
    );
  }
  view.appendFacts(
    fact("Model", definition.name),
    fact("Style", definition.style),
    fact("State", definition.state),
    fact("Dimensions", definition.dimensions),
    fact("Note", definition.note, landmarkWikipedia[model.id])
  );
  if (part)
    view.appendFacts(
      fact("View", `Single part: ${label(part.role)}; fitted position retained`),
      fact("Part quality", part.quality),
      fact("Part author", part.author),
      fact(
        "Assembly",
        "Fixed landmark exterior study; components are for inspection and are not interchangeable building presets."
      )
    );
}
