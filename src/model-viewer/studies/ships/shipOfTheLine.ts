import {
  createGrokShipOfTheLine,
  GROK_SHIP_OF_THE_LINE,
  grokShipOfTheLineParts
} from "@/buildings/ships/grokShipOfTheLine";
import {
  createOpusShipOfTheLine,
  OPUS_SHIP_OF_THE_LINE,
  opusShipOfTheLineParts
} from "@/buildings/ships/opusShipOfTheLine";
import { assembleSailingParts } from "@/buildings/ships/sailingAssembly";
import { fact } from "../../page/facts";
import type { Viewer } from "../studyView";
import { availablePart, GUNPORT_STATES, partMenu, SAIL_STATES, SHIP_TITLES, showShip, stateMenu } from "./shipView";

/** Adds HMS Victory with its two High-only editions, which share sail, gunport and window states. */
export function addShipOfTheLine(viewer: Viewer, ships: HTMLElement): void {
  const { authors, view } = viewer;
  const button = viewer.catalogue.button(ships, "ship-of-the-line", "Ship of the line · First-rate, HMS Victory");
  const state: { sails: "set" | "furled"; gunports: "open" | "closed"; windows: "open" | "closed" } = {
    sails: "set",
    gunports: "open",
    windows: "open"
  };
  const selectedPart = { grok: "all", opus: "all" };

  const show = (author: string = authors.author) => {
    const opus = author === OPUS_SHIP_OF_THE_LINE.author;
    const key = opus ? "opus" : "grok";
    const info = opus ? OPUS_SHIP_OF_THE_LINE : GROK_SHIP_OF_THE_LINE;
    authors.offerOnlyQuality("high");
    view.begin({ button, titles: SHIP_TITLES });
    authors.showQuality(true);
    const parts = opus ? opusShipOfTheLineParts(state) : grokShipOfTheLineParts(state);
    selectedPart[key] = availablePart(parts, selectedPart[key]);
    const chosen = parts.find(part => part.id === selectedPart[key]);
    const model = chosen
      ? opus
        ? chosen.create()
        : assembleSailingParts("ship-of-the-line-part", [chosen])
      : opus
        ? createOpusShipOfTheLine(state)
        : createGrokShipOfTheLine(state);
    view.compare({ path: null, quality: "high", viewOnly: true });
    view.addOptions(
      stateMenu("Sails", SAIL_STATES, state.sails, value => {
        state.sails = value;
        show(author);
      }),
      stateMenu("Gunports", GUNPORT_STATES, state.gunports, value => {
        state.gunports = value;
        show(author);
      }),
      stateMenu(
        "Windows",
        [
          ["open", "Open"],
          ["closed", opus ? "Deadlights in" : "Shut"]
        ],
        state.windows,
        value => {
          state.windows = value;
          show(author);
        }
      ),
      partMenu("Complete ship", parts, selectedPart[key], value => {
        selectedPart[key] = value;
        show(author);
      })
    );
    showShip(
      viewer,
      model,
      info,
      [info.length * 0.95, info.height * 0.55, info.length * 1.05],
      [2, info.height * 0.28, 0]
    );
    view.appendFacts(
      fact("Model", info.name),
      fact("Quality", "High — the only prepared resolution"),
      fact("Sails", state.sails),
      fact("Gunports", state.gunports),
      fact("Windows", state.windows),
      fact(
        "CE adoption",
        opus
          ? "Adopted; CE places this ship of the line when one is added by hand"
          : "Not adopted; BV comparison edition. CE places the Claude Opus 5.5 HMS Victory"
      ),
      fact(
        "Dimensions",
        `${info.length} m sparred envelope × ${info.beam} m moulded beam; ${info.height} m to the main truck; ${info.draft} m ${opus ? "keel depth aft" : "illustrative waterline"}`
      ),
      fact(
        "Armament",
        opus
          ? "104 guns: 30 × 32-pdr lower deck, 28 × 24-pdr middle deck, 30 × 12-pdr upper deck, 12 × 12-pdr quarterdeck, 2 × 12-pdr and 2 × 68-pdr carronades on the forecastle"
          : "104 guns: 30 lower 32-pounders, 28 middle 24-pounders, 30 upper 12-pounders, 10 quarterdeck 12-pounders, 2 stern chasers, 2 forecastle 12-pounders and 2 carronades"
      ),
      fact(
        "Rig",
        opus
          ? "Three masts, courses, topsails and topgallants, spanker, spritsail, fore topmast staysail, jib and flying jib"
          : "Three masts, courses, topsails and topgallants, spanker, spritsail and two jibs"
      ),
      fact("Note", info.note, "HMS Victory")
    );
    view.appendPartsPanel(model);
  };
  button.addEventListener("click", () => show(OPUS_SHIP_OF_THE_LINE.author));
  authors.register("ship-of-the-line", {
    author: OPUS_SHIP_OF_THE_LINE.author,
    authors: [OPUS_SHIP_OF_THE_LINE.author, GROK_SHIP_OF_THE_LINE.author],
    primary: true,
    quality: true,
    highOnly: true,
    show: () => show()
  });
}
