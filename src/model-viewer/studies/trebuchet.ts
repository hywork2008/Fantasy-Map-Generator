import { DEFAULT_AUTHOR } from "@/buildings/authors";
import { meshProjection } from "@/buildings/meshProjection";
import {
  assembleGrokTrebuchet,
  createGrokTrebuchet,
  GROK_TREBUCHET,
  grokTrebuchetParts
} from "@/buildings/siege/grokTrebuchet";
import { createTrebuchet, TREBUCHET } from "@/buildings/siege/trebuchet";
import { fact } from "../page/facts";
import { availablePart, partMenu } from "./ships/shipView";
import type { Viewer } from "./studyView";

/** Adds the counterweight trebuchet: a Low edition, and a High one whose components can be viewed alone. */
export function addTrebuchet(viewer: Viewer, engines: HTMLElement): void {
  const { authors, stage, view } = viewer;
  const button = viewer.catalogue.button(engines, "trebuchet", "Trebuchet · Hinged counterweight");
  let selectedPart = "all";

  /** The chosen component of the High edition, or all of it, with the menu to choose. */
  const buildGrok = () => {
    const parts = grokTrebuchetParts();
    selectedPart = availablePart(parts, selectedPart);
    view.addOptions(
      partMenu("Complete engine", parts, selectedPart, value => {
        selectedPart = value;
        show();
      })
    );
    const chosen = parts.find(part => part.id === selectedPart);
    const model = chosen ? assembleGrokTrebuchet([chosen]) : createGrokTrebuchet();
    return Object.assign(model, { elevation: meshProjection(model, "side"), plan: meshProjection(model, "top") });
  };
  const show = () => {
    const grok = authors.author === GROK_TREBUCHET.author;
    const info = grok ? GROK_TREBUCHET : TREBUCHET;
    authors.offerOnlyQuality(grok ? "high" : "low");
    view.begin({ button, titles: ["Siege engine elevation", "Siege engine plan"] });
    authors.showQuality(true);
    const model = grok ? buildGrok() : createTrebuchet();
    view.show(model, true);
    stage.frame([info.length, info.width, info.height]);
    stage.aim([16, 10, 18], [2.4, 3.4, 0]);
    view.plans(model.elevation, model.plan);
    view.appendFacts(
      fact("Model", info.name),
      fact("Quality", grok ? "High — the only prepared resolution" : "Low"),
      fact("Type", "Hinged-counterweight siege engine"),
      fact("Throwing arm", `${info.longArm} m long arm / ${info.shortArm} m counterweight arm`),
      fact("Pose", "Cocked for loading; counterweight raised, sling and projectile in the trough"),
      fact(
        "CE adoption",
        grok
          ? "Not adopted; CE uses Codex GPT-6.1 Sol. High is BV-only"
          : "Legacy default; this author has no High model"
      ),
      ...(grok
        ? [
            fact("Counterweight", "Hinged planked chest of stone and lead, hung from the short arm"),
            fact("Windlass", "Twin spoked wheels, ratchet and pawl, rope hooked under the long arm")
          ]
        : []),
      fact("Note", info.note, "Trebuchet")
    );
    view.appendPartsPanel(model);
  };
  // The author pane resets the author while this click is still bubbling, so show after that.
  button.addEventListener("click", () => queueMicrotask(show));
  authors.register("trebuchet", {
    author: GROK_TREBUCHET.author,
    authors: [DEFAULT_AUTHOR, GROK_TREBUCHET.author],
    quality: true,
    show
  });
}
