/** The fixed regions of the page; the panels and studies fill them. */
export interface ViewerLayout {
  /** The catalogue of models, on the left. */
  list: HTMLElement;
  /** Host of the 3D canvas and of the tools over it. */
  stage: HTMLElement;
  banner: HTMLElement;
  roofTitle: HTMLElement;
  roofHost: HTMLElement;
  levelTitle: HTMLElement;
  levelHost: HTMLElement;
  /** Level buttons of a catalogue building. */
  floors: HTMLElement;
  /** The column on the right: author, options, facts and performance. */
  inspector: HTMLElement;
  modelOptions: HTMLElement;
  optionFields: HTMLElement;
  facts: HTMLElement;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function createViewerLayout(root: Element): ViewerLayout {
  const app = element("div", "bv-app");
  const list = element("nav", "bv-list");
  list.setAttribute("aria-label", "Model catalogue");
  list.append(element("h1", undefined, "Model Viewer"));

  const main = element("div", "bv-main");
  const stage = element("div", "bv-stage");
  const banner = element("p", "bv-banner");
  banner.hidden = true;
  stage.append(banner);
  const plans = element("div", "bv-plans");
  const roofPane = element("section");
  const roofTitle = element("h2", undefined, "Roof plan");
  const roofHost = element("div");
  roofPane.append(roofTitle, roofHost);
  const levelPane = element("section");
  const levelTitle = element("h2", undefined, "Floor plan");
  const floors = element("div", "bv-floors");
  const levelHost = element("div");
  levelPane.append(levelTitle, floors, levelHost);
  plans.append(roofPane, levelPane);
  main.append(stage, plans);

  const inspector = element("aside", "bv-inspector");
  inspector.setAttribute("aria-label", "Model options and details");
  const modelOptions = element("section", "bv-options");
  modelOptions.hidden = true;
  const optionFields = element("div");
  modelOptions.append(element("h2", undefined, "Model options"), optionFields);
  const facts = element("section", "bv-facts");
  inspector.append(modelOptions, facts);

  app.append(list, main, inspector);
  root.append(app);
  return {
    list,
    stage,
    banner,
    roofTitle,
    roofHost,
    levelTitle,
    levelHost,
    floors,
    inspector,
    modelOptions,
    optionFields,
    facts
  };
}
