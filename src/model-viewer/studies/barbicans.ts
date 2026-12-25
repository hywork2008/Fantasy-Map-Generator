import { BARBICANS, createBarbican } from "@/buildings/fortresses/barbicans";
import { meshProjection } from "@/buildings/meshProjection";
import { externalLink, fact } from "../page/facts";
import { modelBounds, sizeText } from "./modelBounds";
import type { Viewer } from "./studyView";

export function addBarbicans({ catalogue, stage, view }: Viewer): void {
  const barbicans = catalogue.category("Barbicans");
  for (const definition of BARBICANS) {
    const button = catalogue.button(barbicans, `barbican-${definition.id}`, definition.name);
    button.dataset.barbicanId = definition.id;
    button.addEventListener("click", () => {
      view.begin({ button, titles: ["Barbican front elevation", "Barbican top view"] });
      const model = createBarbican(definition);
      view.show(model, true);
      const { center, size } = modelBounds(model.group, true);
      stage.aimAround(center, Math.max(size.x, size.y, size.z), [0.9, 1, 1.2]);
      view.plans(meshProjection(model, "side"), meshProjection(model, "top"));
      view.appendFacts(
        fact("Model", definition.name),
        fact("Period", definition.period),
        fact("Mesh dimensions", sizeText(size)),
        fact("Construction", definition.note, "Barbican"),
        fact("Connection", "Castle gate attaches at negative Z. Both entrances are open; the court is unroofed."),
        fact(
          "Scope",
          "Illustrative independent forework; dimensions are invented. Top view projects the actual 3D mesh. CE placement is separate."
        )
      );
      view.appendFacts(externalLink(definition.reference.title, definition.reference.url, "noopener noreferrer"));
    });
  }
}
