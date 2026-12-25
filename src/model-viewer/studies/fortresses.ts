import { BOJNICE, bojnicePlan, createBojnice } from "@/buildings/fortresses/bojnice";
import { CHAMBORD, createChambord } from "@/buildings/fortresses/chambord";
import { externalLink, fact } from "../page/facts";
import { mountPlan } from "../page/planPane";
import { addTerrainStudies } from "./fortressTerrain";
import type { Viewer } from "./studyView";

export function addFortresses(viewer: Viewer): void {
  const fortresses = viewer.catalogue.category("Fortress assemblies");
  addBojnice(viewer, fortresses);
  addChambord(viewer, fortresses);
  addTerrainStudies(viewer, fortresses);
}

function addBojnice(viewer: Viewer, fortresses: HTMLElement): void {
  const { layout, stage, view } = viewer;
  const button = viewer.catalogue.button(fortresses, "bojnice-castle", "Bojnice Castle · Romantic reconstruction");
  button.addEventListener("click", () => {
    view.begin({ button, titles: ["Castle roof plan", "Assembly"] });
    const model = createBojnice();
    view.show(model, true);
    stage.frame([BOJNICE.width, BOJNICE.depth, BOJNICE.height]);
    stage.aim([105, 85, 130], [0, 25, 0]);
    mountPlan(layout.roofHost, bojnicePlan(model));
    layout.levelHost.replaceChildren(
      fact(
        "Exterior study",
        "Palace wings around an open courtyard, upper keep, conical towers and an arched entrance."
      )
    );
    view.appendFacts(
      fact("Model", BOJNICE.name),
      fact("Phase", "Romantic reconstruction, 1889–1910"),
      fact("Note", BOJNICE.note, "Bojnice Castle")
    );
    view.appendFacts(externalLink("Museum source", BOJNICE.source));
  });
}

function addChambord(viewer: Viewer, fortresses: HTMLElement): void {
  const { layout, stage, view } = viewer;
  const button = viewer.catalogue.button(fortresses, "chambord", "Château de Chambord · French Renaissance");
  button.addEventListener("click", () => {
    view.begin({ button, titles: ["Castle roof plan", "Assembly"] });
    const model = createChambord();
    view.show(model, true);
    stage.frame([CHAMBORD.width, CHAMBORD.depth, CHAMBORD.height]);
    stage.aim([155, 125, 205], [0, 18, 8]);
    mountPlan(layout.roofHost, model.plan);
    layout.levelHost.replaceChildren(
      fact(
        "Exterior study",
        "Four-towered keep, central lantern, roof terraces, lateral wings and an open entrance court."
      )
    );
    view.appendFacts(
      fact("Model", CHAMBORD.name),
      fact("Period", "French Renaissance"),
      fact("Note", CHAMBORD.note, "Château de Chambord")
    );
    view.appendFacts(externalLink("Official architecture source", CHAMBORD.source));
  });
}
