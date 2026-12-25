import type { ModelPartFactory } from "@/buildings/modelPartTypes";
import { createGeminiTrireme, GEMINI_TRIREME, geminiTriremeParts } from "@/buildings/ships/geminiTrireme";
import { createGrokTrireme, GROK_TRIREME, grokTriremeParts } from "@/buildings/ships/grokTrireme";
import { createOpusTrireme, OPUS_TRIREME, opusTriremeParts } from "@/buildings/ships/opusTrireme";
import { assembleSailingParts } from "@/buildings/ships/sailingAssembly";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import type { RenderQuality } from "../../page/authorPane";
import { type FactLine, fact } from "../../page/facts";
import type { Viewer } from "../studyView";
import { availablePart, OAR_STATES, partMenu, SAIL_STATES, SHIP_TITLES, showShip, stateMenu } from "./shipView";

interface TriremeState {
  sails: "set" | "furled" | "struck";
  oars: "out" | "stowed";
}

interface TriremeEdition {
  info: { name: string; note: string; length: number; beam: number; height: number };
  /** Made in High and Low, and able to strike the main mast for battle trim. */
  multiTier: boolean;
  parts(quality: RenderQuality, state: TriremeState): readonly ModelPartFactory[];
  create(quality: RenderQuality, state: TriremeState): CityStructureMeshes;
  facts: readonly FactLine[];
}

const BATTLE_TRIM_SAILS = [
  ["set", "Set"],
  ["furled", "Brailed up · moored"],
  ["struck", "Mast struck · battle trim"]
] as const;
/** The Grok edition cannot strike its mast. */
const mastUp = ({ sails, oars }: TriremeState) => ({ sails: sails === "struck" ? ("furled" as const) : sails, oars });

const EDITIONS: Record<"grok" | "opus" | "gemini", TriremeEdition> = {
  grok: {
    info: GROK_TRIREME,
    multiTier: false,
    parts: (_, state) => grokTriremeParts(mastUp(state)),
    create: (_, state) => createGrokTrireme(mastUp(state)),
    facts: [
      [
        "Dimensions",
        `${GROK_TRIREME.length} m overall × ${GROK_TRIREME.beam} m beam over the outrigger; ${GROK_TRIREME.height} m above the waterline; ${GROK_TRIREME.draft} m illustrative waterline`
      ],
      ["Ram", "Bronze bow ram on the waterline"],
      ["Oarsmen", "170 oars in three banks: 62 thranite, 54 zygite, 54 thalamite"],
      ["Rig", "Two square sails, main and fore"]
    ]
  },
  opus: {
    info: OPUS_TRIREME,
    multiTier: true,
    parts: opusTriremeParts,
    create: createOpusTrireme,
    facts: [
      [
        "Dimensions",
        `${OPUS_TRIREME.length} m ram to aphlaston × ${OPUS_TRIREME.beam} m over the outriggers (${OPUS_TRIREME.hullBeam} m hull); ${OPUS_TRIREME.height} m to the main truck; ${OPUS_TRIREME.draft} m draught`
      ],
      ["Ram", "Three-finned bronze ram on the waterline, with a bronze-capped proembolion above"],
      [
        "Oarsmen",
        "170 oars on one 0.888 m room: 62 thranites on the outrigger, 54 zygites on the gunwale, 54 thalamites through leather-sleeved ports"
      ],
      [
        "Rig",
        "Brailed square main sail and a raked boat sail (akateion); the main mast strikes onto deck crutches for battle"
      ]
    ]
  },
  gemini: {
    info: GEMINI_TRIREME,
    multiTier: true,
    parts: geminiTriremeParts,
    create: createGeminiTrireme,
    facts: [
      [
        "Dimensions",
        `${GEMINI_TRIREME.length} m ram to aphlaston × ${GEMINI_TRIREME.beam} m over the outriggers (${GEMINI_TRIREME.hullBeam} m hull, ${GEMINI_TRIREME.canopyBeam} m canopy deck); ${GEMINI_TRIREME.height} m to the main truck; ${GEMINI_TRIREME.draft} m draught`
      ],
      ["Ram", "Cast Piraeus-type three-bladed bronze ram straddling the waterline (no proembolion)"],
      [
        "Oarsmen",
        "170 sculpted 4.0–4.2 m oars on one 0.888 m room: 62 thranites on the framed parexeiresia, 54 zygites on the gunwale, 54 thalamites through askomata ports"
      ],
      [
        "Rig",
        "13 m arched main yard with ~95 m² brailed square sail and raked ~24 m² akateion; main mast strikes onto deck crutches for battle"
      ]
    ]
  }
};

/** Adds the Olympias with its three editions, which share sail and oar states. */
export function addTrireme(viewer: Viewer, ships: HTMLElement): void {
  const { authors, view } = viewer;
  const button = viewer.catalogue.button(ships, "trireme", "Trireme · Olympias");
  const state: TriremeState = { sails: "set", oars: "out" };
  const selectedPart = { grok: "all", opus: "all", gemini: "all" };

  const show = (author: string = authors.author) => {
    const key = author === OPUS_TRIREME.author ? "opus" : author === GEMINI_TRIREME.author ? "gemini" : "grok";
    const { info, multiTier, ...edition } = EDITIONS[key];
    if (multiTier) authors.offerAllQualities();
    else {
      authors.offerOnlyQuality("high");
      state.sails = mastUp(state).sails;
    }
    const quality = authors.quality;
    view.begin({ button, titles: SHIP_TITLES });
    authors.showQuality(true);
    const parts = edition.parts(quality, state);
    selectedPart[key] = availablePart(parts, selectedPart[key]);
    const chosen = parts.find(part => part.id === selectedPart[key]);
    const model = chosen ? assembleSailingParts("trireme-part", [chosen]) : edition.create(quality, state);
    view.compare({ path: null, quality, viewOnly: true });
    view.addOptions(
      stateMenu<TriremeState["sails"]>("Sails", multiTier ? BATTLE_TRIM_SAILS : SAIL_STATES, state.sails, value => {
        state.sails = value;
        show(author);
      }),
      stateMenu("Oars", OAR_STATES, state.oars, value => {
        state.oars = value;
        show(author);
      }),
      partMenu("Complete ship", parts, selectedPart[key], value => {
        selectedPart[key] = value;
        show(author);
      })
    );
    showShip(viewer, model, info, [info.length * 0.95, info.height * 0.62, info.length * 0.85], [0, 1.15, 0]);
    view.appendFacts(
      fact("Model", info.name),
      fact("Quality", multiTier ? (quality === "high" ? "High" : "Low") : "High — the only prepared resolution"),
      fact("Sails", state.sails),
      fact("Oars", state.oars),
      fact(
        "CE adoption",
        multiTier
          ? "BV-only comparison; CE places the Grok 4.7 High"
          : "Placed by hand in CE (Model ships); the adopted High edition"
      ),
      ...edition.facts.map(line => fact(...line)),
      fact("Note", info.note, "Olympias (trireme)")
    );
    view.appendPartsPanel(model);
  };
  button.addEventListener("click", () => show(GROK_TRIREME.author));
  authors.register("trireme", {
    author: GROK_TRIREME.author,
    authors: [GROK_TRIREME.author, OPUS_TRIREME.author, GEMINI_TRIREME.author],
    primary: true,
    quality: true,
    show: () => show()
  });
}
