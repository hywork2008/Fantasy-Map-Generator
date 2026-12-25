import type { Author } from "@/buildings/authors";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import type { RenderQuality } from "../page/authorPane";
import { externalLink, type FactLine, fact } from "../page/facts";
import type { Point } from "../stage/viewerStage";
import { modelBounds } from "./modelBounds";
import type { Viewer } from "./studyView";

/** Most factories draw their own side elevation and plan. */
type PlannedModel = CityStructureMeshes & { elevation?: string; plan?: string };
type Placement = Point | ((center: { x: number; y: number; z: number }) => Point);

/** A model with one way to look at it; at most its quality can be chosen. */
export interface ModelStudy<M extends CityStructureMeshes = PlannedModel> {
  id: string;
  /** Text of the list button. */
  button: string;
  titles: readonly [roof: string, level: string];
  info: { name: string; note: string; author?: Author; highNote?: string };
  create: (quality: RenderQuality) => M;
  /** Markup of the two plans; the model's own elevation and plan by default. */
  plans?: (model: M) => readonly [roof: string, level: string];
  /** Width, depth and height for the first view; measured from the model by default. */
  size?: Point;
  /** False hides the viewer's ground disc. */
  ground?: boolean;
  /** Where the camera stands and looks; from a corner, by `size`, when omitted. */
  camera?: Placement;
  target?: Placement;
  /** Option fields; `reopen` shows the study again after a change. */
  options?: (reopen: () => void) => Node[];
  /** Facts between the model's name (and author) and its quality and note. */
  facts: readonly FactLine[] | ((model: M) => readonly FactLine[]);
  /** Article linked from the note. */
  wikipedia?: string;
  factsAfterNote?: readonly FactLine[];
  source?: { title: string; url: string };
  /** Given for a model made in High and Low by `info.author` alone: what the Low model leaves out. */
  lowQuality?: string;
}

const at = (placement: Placement, center: { x: number; y: number; z: number }) =>
  typeof placement === "function" ? placement(center) : placement;

/** Adds the model to the list; its study is built each time it is opened. */
export function addModelStudy<M extends CityStructureMeshes = PlannedModel>(
  viewer: Viewer,
  category: HTMLElement,
  study: ModelStudy<M>
): void {
  const { authors, catalogue, stage, view } = viewer;
  const { info, lowQuality } = study;
  const button = catalogue.button(category, study.id, study.button);
  const show = () => {
    view.begin({ button, titles: study.titles });
    const quality = authors.quality === "low" ? "low" : "high";
    if (lowQuality) {
      authors.showQuality(true);
      view.compare({ path: null, quality, viewOnly: true });
    }
    if (study.options) view.addOptions(...study.options(show));
    const model = study.create(quality);
    view.show(model, study.ground ?? true);
    const { center, size } = modelBounds(model.group);
    stage.frame(study.size ?? [size.x, size.z, size.y]);
    if (study.camera && study.target) stage.aim(at(study.camera, center), at(study.target, center));
    const { elevation = "", plan = "" } = model as PlannedModel;
    const [roof, level] = study.plans?.(model) ?? [elevation, plan];
    view.plans(roof, level);
    view.appendFacts(
      fact("Model", info.name),
      ...(lowQuality && info.author ? [fact("Author", info.author)] : []),
      ...(typeof study.facts === "function" ? study.facts(model) : study.facts).map(line => fact(...line)),
      ...(lowQuality ? [fact("Quality", quality === "high" ? "High" : lowQuality)] : []),
      fact("Note", info.note, study.wikipedia),
      ...(study.factsAfterNote ?? []).map(line => fact(...line)),
      ...(lowQuality && quality === "high" && info.highNote ? [fact("High detail", info.highNote)] : [])
    );
    if (study.source) view.appendFacts(externalLink(study.source.title, study.source.url));
  };
  button.addEventListener("click", show);
  if (lowQuality && info.author)
    authors.register(study.id, { author: info.author, primary: true, quality: true, show });
}
