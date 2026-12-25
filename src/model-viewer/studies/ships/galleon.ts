import { DEFAULT_AUTHOR } from "@/buildings/authors";
import type { ModelPartFactory } from "@/buildings/modelPartTypes";
import { createGalleon, GALLEON } from "@/buildings/ships/galleon";
import type { GalleonState } from "@/buildings/ships/galleonArmament";
import { createGrokGalleon, GROK_GALLEON, grokGalleonParts } from "@/buildings/ships/grokGalleon";
import { createMerchantShipHigh, merchantShipParts } from "@/buildings/ships/merchantShipHigh";
import { createOpusGalleon, OPUS_GALLEON, opusGalleonParts } from "@/buildings/ships/opusGalleon";
import { assembleSailingParts } from "@/buildings/ships/sailingAssembly";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import type { RenderQuality } from "../../page/authorPane";
import { fact } from "../../page/facts";
import type { Viewer } from "../studyView";
import { availablePart, GUNPORT_STATES, partMenu, SAIL_STATES, SHIP_TITLES, showShip, stateMenu } from "./shipView";

type GalleonChoices = Required<GalleonState> & { ensign: boolean; windows: "open" | "closed" };

interface GalleonEdition {
  info: { name: string; note: string; length: number; beam: number; height: number; draft: number };
  highOnly: boolean;
  parts(state: GalleonChoices, quality: RenderQuality): readonly ModelPartFactory[];
  create(state: GalleonChoices, quality: RenderQuality): CityStructureMeshes;
  createPart(part: ModelPartFactory): CityStructureMeshes;
  adoption: string;
  armament: string;
}

const EDITIONS: Record<"codex" | "opus" | "grok", GalleonEdition> = {
  codex: {
    info: GALLEON,
    highOnly: false,
    parts: (state, quality) =>
      quality === "high"
        ? merchantShipParts("galleon", state)
        : [
            {
              id: "low-assembly",
              role: "Legacy assembly",
              author: GALLEON.author,
              quality: "low",
              create: () => createGalleon(state)
            }
          ],
    create: (state, quality) => (quality === "high" ? createMerchantShipHigh("galleon", state) : createGalleon(state)),
    createPart: part => assembleSailingParts("galleon-part", [part]),
    adoption: "Legacy default (Low); sail and gunport states supported in CE; High is BV-only",
    armament: "14 broadside guns"
  },
  opus: {
    info: OPUS_GALLEON,
    highOnly: false,
    parts: (state, quality) => opusGalleonParts(quality, state),
    create: (state, quality) => createOpusGalleon(quality, state),
    createPart: part => part.create(),
    adoption: "BV-only comparison",
    armament: "28 guns, including two stern chasers"
  },
  grok: {
    info: GROK_GALLEON,
    highOnly: true,
    parts: state => grokGalleonParts(state),
    create: state => createGrokGalleon(state),
    createPart: part => assembleSailingParts("galleon-part", [part]),
    adoption: "Not adopted; CE uses Codex GPT-6.1 Sol. High is BV-only",
    armament: "26 guns: 16 lower-deck, 8 waist, 2 stern chasers"
  }
};

/** Adds the galleon with its three editions; sail, gunport and window states carry over between them. */
export function addGalleon(viewer: Viewer, ships: HTMLElement): void {
  const { authors, view } = viewer;
  const button = viewer.catalogue.button(ships, "galleon", "Galleon · Three-masted sailing ship");
  const state: GalleonChoices = { sails: "set", gunports: "open", ensign: false, windows: "open" };
  const selectedPart = { codex: "all", opus: "all", grok: "all" };

  const show = (author: string = authors.author) => {
    const key = author === GROK_GALLEON.author ? "grok" : author === OPUS_GALLEON.author ? "opus" : "codex";
    const edition = EDITIONS[key];
    const { info } = edition;
    if (edition.highOnly) authors.offerOnlyQuality("high");
    else authors.offerAllQualities();
    const quality = authors.quality;
    view.begin({ button, titles: SHIP_TITLES });
    authors.showQuality(true);
    const parts = edition.parts(state, quality);
    selectedPart[key] = availablePart(parts, selectedPart[key]);
    const chosen = parts.find(part => part.id === selectedPart[key]);
    const model = chosen ? edition.createPart(chosen) : edition.create(state, quality);
    view.compare({ path: null, quality, viewOnly: true });
    /** Applies a choice and shows the same edition again. */
    const choose =
      <T>(apply: (value: T) => void) =>
      (value: T) => {
        apply(value);
        show(author);
      };
    view.addOptions(
      stateMenu(
        "Sails",
        SAIL_STATES,
        state.sails,
        choose(value => {
          state.sails = value;
        })
      ),
      stateMenu(
        "Gunports",
        GUNPORT_STATES,
        state.gunports,
        choose(value => {
          state.gunports = value;
        })
      )
    );
    if (key === "grok")
      view.addOptions(
        stateMenu(
          "Windows",
          [
            ["open", "Open"],
            ["closed", "Shut"]
          ],
          state.windows,
          choose(value => {
            state.windows = value;
          })
        )
      );
    view.addOptions(
      partMenu(
        "Complete ship",
        parts,
        selectedPart[key],
        choose(value => {
          selectedPart[key] = value;
        })
      )
    );
    if (key === "opus")
      view.addOptions(
        ensignField(
          state.ensign,
          choose(value => {
            state.ensign = value;
          })
        )
      );
    showShip(
      viewer,
      model,
      info,
      [info.length * 0.92, info.height * 0.8, info.length * 1.15],
      [2, info.height * 0.43, 0]
    );
    view.appendFacts(
      fact("Model", info.name),
      fact("Quality", edition.highOnly ? "High — the only prepared resolution" : quality === "high" ? "High" : "Low"),
      fact("Sails", state.sails),
      fact("Gunports", state.gunports),
      ...(key === "grok" ? [fact("Windows", state.windows)] : []),
      fact("CE adoption", edition.adoption),
      fact(
        "Dimensions",
        `${info.length} m over spars × ${info.beam} m hull beam; ${info.height} m above water; ${info.draft} m draft`
      ),
      fact("Armament", edition.armament),
      ...(key === "grok" ? [fact("Rig", "Four masts, courses and topsails, two lateens and a spritsail")] : []),
      fact("Note", info.note, "Galleon")
    );
    view.appendPartsPanel(model);
  };
  button.addEventListener("click", () => show(GALLEON.author));
  authors.register("galleon", {
    author: OPUS_GALLEON.author,
    authors: [DEFAULT_AUTHOR, OPUS_GALLEON.author, GROK_GALLEON.author],
    quality: true,
    show: () => show()
  });
}

function ensignField(checked: boolean, change: (checked: boolean) => void): HTMLLabelElement {
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = checked;
  input.addEventListener("change", () => change(input.checked));
  const row = document.createElement("label");
  row.append(input, " Stern ensign");
  return row;
}
