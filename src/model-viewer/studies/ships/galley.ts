import { createGrokGalley, GROK_GALLEY, grokGalleyParts } from "@/buildings/ships/grokGalley";
import { assembleSailingParts } from "@/buildings/ships/sailingAssembly";
import { fact } from "../../page/facts";
import type { Viewer } from "../studyView";
import { availablePart, OAR_STATES, partMenu, SAIL_STATES, SHIP_TITLES, showShip, stateMenu } from "./shipView";

const BOW_GUN_STATES = [
  ["run-out", "Run out"],
  ["housed", "Housed"]
] as const;

export function addGalley(viewer: Viewer, ships: HTMLElement): void {
  const { authors, view } = viewer;
  const info = GROK_GALLEY;
  const button = viewer.catalogue.button(ships, "galley", "Galley · Mediterranean war galley");
  const state: { sails: "set" | "furled"; oars: "out" | "stowed"; guns: "run-out" | "housed"; part: string } = {
    sails: "set",
    oars: "out",
    guns: "run-out",
    part: "all"
  };

  const show = () => {
    authors.offerOnlyQuality("high");
    view.begin({ button, titles: SHIP_TITLES });
    authors.showQuality(true);
    const parts = grokGalleyParts(state);
    state.part = availablePart(parts, state.part);
    const chosen = parts.find(part => part.id === state.part);
    const model = chosen ? assembleSailingParts("galley-part", [chosen]) : createGrokGalley(state);
    view.compare({ path: null, quality: "high", viewOnly: true });
    view.addOptions(
      stateMenu("Sails", SAIL_STATES, state.sails, value => {
        state.sails = value;
        show();
      }),
      stateMenu("Oars", OAR_STATES, state.oars, value => {
        state.oars = value;
        show();
      }),
      stateMenu("Bow guns", BOW_GUN_STATES, state.guns, value => {
        state.guns = value;
        show();
      }),
      partMenu("Complete ship", parts, state.part, value => {
        state.part = value;
        show();
      })
    );
    showShip(viewer, model, info, [info.length * 0.85, info.height * 0.55, info.length * 0.7], [0, 2.2, 0]);
    view.appendFacts(
      fact("Model", info.name),
      fact("Quality", "High — the only prepared resolution"),
      fact("Sails", state.sails),
      fact("Oars", state.oars),
      fact("Bow guns", state.guns),
      fact("CE adoption", "Not placed by CE. BV-only; CE keeps sloop, caravel, galleon and barge"),
      fact(
        "Dimensions",
        `${info.length} m sparred envelope × ${info.beam} m moulded beam; ${info.height} m above the waterline; ${info.draft} m illustrative waterline`
      ),
      fact("Armament", "5-gun bow battery: one centerline gun and four flanking guns on the rambade"),
      fact("Oarsmen", "48 oars, 24 banks a side, one oar to a bank"),
      fact("Rig", "Two lateen sails, fore and main, on one tack"),
      fact("Note", info.note, "Galley")
    );
    view.appendPartsPanel(model);
  };
  button.addEventListener("click", show);
  authors.register("galley", { author: info.author, primary: true, quality: true, highOnly: true, show });
}
