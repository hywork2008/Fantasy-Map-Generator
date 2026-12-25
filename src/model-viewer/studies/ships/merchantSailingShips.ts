import type { ModelPartFactory } from "@/buildings/modelPartTypes";
import { CARAVEL, createCaravel } from "@/buildings/ships/caravel";
import { CARRACK, createCarrack } from "@/buildings/ships/carrack";
import { createMerchantShipHigh, merchantShipParts } from "@/buildings/ships/merchantShipHigh";
import { assembleSailingParts, type SailingShipState } from "@/buildings/ships/sailingAssembly";
import { createSloop, SLOOP } from "@/buildings/ships/sloop";
import { createSloopHigh, sloopHighParts } from "@/buildings/ships/sloopHigh";
import { externalLink, fact } from "../../page/facts";
import type { Viewer } from "../studyView";
import { availablePart, partMenu, SAIL_STATES, SHIP_TITLES, showShip, stateMenu } from "./shipView";

const LEGACY_ADOPTION = "Legacy default (Low); sail states supported in CE; High is BV-only";
const MERCHANT_PERIOD = "Late medieval / early modern · imagined merchant vessel";

const STUDIES = {
  sloop: {
    info: SLOOP,
    text: "Sloop · Small coastal sailing ship",
    low: createSloop,
    high: createSloopHigh,
    parts: sloopHighParts,
    adoption: LEGACY_ADOPTION,
    period: "Age of sail · imagined coastal vessel",
    rig: "One mast; gaff mainsail and jib",
    source: undefined
  },
  caravel: {
    info: CARAVEL,
    text: "Caravel · Two-masted lateen ship",
    low: createCaravel,
    high: (state: SailingShipState) => createMerchantShipHigh("caravel", state),
    parts: (state: SailingShipState) => merchantShipParts("caravel", state),
    adoption: LEGACY_ADOPTION,
    period: MERCHANT_PERIOD,
    rig: "Two masts; lateen sails",
    source: undefined
  },
  carrack: {
    info: CARRACK,
    text: "Carrack · High-castled merchant ship",
    low: createCarrack,
    high: (state: SailingShipState) => createMerchantShipHigh("carrack", state),
    parts: (state: SailingShipState) => merchantShipParts("carrack", state),
    adoption: "BV-only model",
    period: MERCHANT_PERIOD,
    rig: "Three masts; square fore and main, lateen mizzen",
    source: { title: "Mariners’ Museum · Carrack", url: CARRACK.source }
  }
};

/** Adds a small merchant ship, whose sails, components and quality can be chosen. */
export function addMerchantSailingShip(viewer: Viewer, ships: HTMLElement, kind: keyof typeof STUDIES): void {
  const { authors, view } = viewer;
  const study = STUDIES[kind];
  const { info } = study;
  const saved: { sails: "set" | "furled"; part: string } = { sails: "set", part: "all" };
  const button = viewer.catalogue.button(ships, kind, study.text);
  const show = () => {
    view.begin({ button, titles: SHIP_TITLES });
    authors.showQuality(true);
    const high = authors.quality === "high";
    const state = { sails: saved.sails };
    const parts: readonly ModelPartFactory[] = high
      ? study.parts(state)
      : [
          {
            id: "low-assembly",
            role: "Legacy assembly",
            author: info.author,
            quality: "low",
            create: () => study.low(state)
          }
        ];
    saved.part = availablePart(parts, saved.part);
    const chosen = parts.find(part => part.id === saved.part);
    const model = chosen ? assembleSailingParts(`${kind}-part`, [chosen]) : high ? study.high(state) : study.low(state);
    view.compare({ path: null, quality: high ? "high" : "low", viewOnly: true });
    view.addOptions(
      stateMenu("Sails", SAIL_STATES, saved.sails, value => {
        saved.sails = value;
        show();
      }),
      partMenu("Complete ship", parts, saved.part, value => {
        saved.part = value;
        show();
      })
    );
    showShip(
      viewer,
      model,
      info,
      [info.length * 1.2, info.height * 0.9, info.length * 1.5],
      [1, info.height * 0.43, 0]
    );
    view.appendFacts(
      fact("Model", info.name),
      fact("Quality", high ? "High" : "Low"),
      fact("Sails", saved.sails === "furled" ? "Furled" : "Set"),
      fact("CE adoption", study.adoption),
      fact("Period", study.period),
      fact(
        "Dimensions",
        `${info.length} m overall length × ${info.beam} m beam; ${info.height} m above water; ${info.draft} m draft`
      ),
      fact("Rig", study.rig),
      fact("Note", info.note, info.name)
    );
    if (study.source) view.appendFacts(externalLink(study.source.title, study.source.url));
    view.appendPartsPanel(model);
  };
  button.addEventListener("click", show);
  authors.register(kind, { author: info.author, primary: true, quality: true, show });
}
