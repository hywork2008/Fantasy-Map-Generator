import * as THREE from "three";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { createModelComparison } from "../modelComparison";
import type { ModelQuality } from "../modelMetrics";
import { modelPartsPanel } from "../modelPartsPanel";
import type { AuthorPane } from "../page/authorPane";
import { fact } from "../page/facts";
import type { ViewerLayout } from "../page/layout";
import type { ModelCatalogue } from "../page/modelCatalogue";
import { mountPlan } from "../page/planPane";
import { mountPerformancePanel } from "../performancePanel";
import { REFERENCE_PERSON_HEIGHT_METERS, studyEnvelope } from "../physicalScale";
import { createDisplayedModel } from "../stage/displayedModel";
import { createScaleTools } from "../stage/scaleTools";
import type { ViewerStage } from "../stage/viewerStage";

/** What the complexity table compares the model on show with; without one it lists the shown model as Low. */
type Comparison =
  /** Low against High; `path` lets the metrics worker build the other quality. */
  | { path: string | null; quality: ModelQuality; viewOnly?: boolean }
  /** Every quality level or edition of one model, measured as each is selected. */
  | { id: string; levels: readonly { id: string; label: string }[]; selected: string };

interface StudyOpening {
  /** The list button to mark; a study opened from the author menu leaves the marks as they are. */
  button?: HTMLButtonElement;
  /** Titles of the two plan panes. */
  titles: readonly [roof: string, level: string];
  /** Keep the option fields and the camera, for a field that is still being dragged. */
  keepOptions?: boolean;
}

/** The study on show. Opening one clears the last; its facts bring the measured size and the complexity table. */
export function createStudyView(layout: ViewerLayout, stage: ViewerStage, catalogue: ModelCatalogue) {
  const { banner, facts, floors, modelOptions, optionFields } = layout;
  const displayed = createDisplayedModel(stage.scene);
  const scale = createScaleTools(stage, displayed);
  const modelComparison = createModelComparison();
  const performancePanel = mountPerformancePanel(layout.inspector, () => displayed.group);
  window.addEventListener("pagehide", () => modelComparison.clear());
  let selection = 0;
  let comparison: Comparison | null = null;
  let measured = false;
  let keepCamera = false;

  const clear = (keepOptions: boolean) => {
    stage.reset();
    scale.reset();
    measured = false;
    keepCamera = keepOptions;
    comparison = null;
    modelComparison.clear();
    performancePanel.reset();
    displayed.clear();
    if (keepOptions) return;
    optionFields.replaceChildren();
    modelOptions.hidden = true;
  };
  /** Every family reports the displayed geometry, rather than its old camera-framing estimate. */
  const reportScale = () => {
    const bounds = scale.measure();
    if (!bounds) return;
    const summary = document.createElement("section");
    summary.className = "bv-physical-scale";
    summary.append(
      fact("Study envelope", studyEnvelope(bounds)),
      fact("Scale", `1 unit = 1 m; human reference ${REFERENCE_PERSON_HEIGHT_METERS.toFixed(2)} m`),
      fact(
        "Axes",
        "Width X × depth Z × height Y. Includes modelled site; excludes viewer ground and reference figure."
      ),
      fact(
        "Reference placement",
        "Enable Show human to display the 1.70 m figure. Feet start at Y = 0 m. Shift-click a surface to place it beside a door or on a deck, then choose Human scale."
      )
    );
    facts.prepend(summary);
    measured = true;
    if (!keepCamera) scale.fitModel();
  };
  const mountComparison = () => {
    const root = new THREE.Group();
    // References only: do not reparent the visible model or its supplementary details.
    root.children.push(...displayed.roots());
    if (comparison && "levels" in comparison)
      modelComparison.mountVariants(facts, comparison.id, comparison.levels, comparison.selected, root);
    else
      modelComparison.mount(facts, comparison?.path ?? null, comparison?.quality ?? null, root, comparison?.viewOnly);
  };

  return {
    displayed,
    performancePanel,
    /** Opens a study and returns its number, with which a study that loads files checks that it is still wanted. */
    begin({ button, titles, keepOptions = false }: StudyOpening): number {
      selection++;
      if (button) catalogue.mark(button);
      clear(keepOptions);
      floors.replaceChildren();
      facts.replaceChildren();
      banner.hidden = true;
      [layout.roofTitle.textContent, layout.levelTitle.textContent] = titles;
      return selection;
    },
    isCurrent: (study: number) => study === selection,
    warn(message: string): void {
      banner.hidden = false;
      banner.textContent = message;
    },
    compare(target: Comparison): void {
      comparison = target;
    },
    show(model: CityStructureMeshes, ground: boolean): void {
      displayed.show(model);
      stage.ground.visible = ground;
    },
    plans(roof: string, level: string): void {
      mountPlan(layout.roofHost, roof);
      mountPlan(layout.levelHost, level);
    },
    addOptions(...fields: Node[]): void {
      optionFields.append(...fields);
      modelOptions.hidden = false;
    },
    /** The first call also adds the measured size above the facts and the complexity table below them. */
    appendFacts(...nodes: (Node | string)[]): void {
      facts.append(...nodes);
      if (!measured) reportScale();
      if (!facts.querySelector(".bv-comparison")) mountComparison();
    },
    appendPartsPanel(model: CityStructureMeshes): void {
      const panel = modelPartsPanel(model.group);
      if (panel) facts.append(panel);
    }
  };
}

export type StudyView = ReturnType<typeof createStudyView>;

/** The parts of the page every family of studies works with. */
export interface Viewer {
  layout: ViewerLayout;
  catalogue: ModelCatalogue;
  authors: AuthorPane;
  stage: ViewerStage;
  view: StudyView;
}
