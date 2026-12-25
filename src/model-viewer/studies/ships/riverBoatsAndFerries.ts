import { BARGE, createBarge } from "@/buildings/ships/barge";
import { createFerryNachen, FERRY_NACHEN } from "@/buildings/ships/ferryNachen";
import { createFerrySmack, FERRY_SMACK } from "@/buildings/ships/ferrySmack";
import { createReactionFerry, REACTION_FERRY } from "@/buildings/ships/reactionFerry";
import { createRopeFerry, ROPE_FERRY } from "@/buildings/ships/ropeFerry";
import { addModelStudy } from "../modelStudy";
import type { Viewer } from "../studyView";
import { SAIL_STATES, stateMenu } from "./shipView";

const { hull } = REACTION_FERRY;

export function addRiverBoatsAndFerries(viewer: Viewer, ships: HTMLElement): void {
  addModelStudy(viewer, ships, {
    id: "barge",
    button: "Barge · River cargo carrier",
    titles: ["Ship elevation", "Deck plan"],
    info: BARGE,
    create: () => createBarge(),
    size: [BARGE.length, BARGE.beam, BARGE.height],
    ground: false,
    camera: [23, 17, 26],
    target: [0, 0.8, 0],
    facts: [
      ["Period", "Pre-industrial · imagined river carrier"],
      [
        "Dimensions",
        `${BARGE.length} m overall length × ${BARGE.beam} m beam; ${BARGE.height} m above water; ${BARGE.draft} m draft`
      ],
      ["Propulsion", "Towing or poling; unpowered"],
      ["Hull", "Flat bottom, rising ends and shallow draft"],
      ["Cargo", "Stacked crates, barrels and bundled timber"]
    ],
    wikipedia: "Barge"
  });
  addModelStudy(viewer, ships, {
    id: "rope-ferry",
    button: "Rope ferry · Hand-hauled river cart ferry",
    titles: ["Ferry side elevation", "Deck plan"],
    info: ROPE_FERRY,
    create: createRopeFerry,
    size: [ROPE_FERRY.length, ROPE_FERRY.beam, ROPE_FERRY.height],
    ground: false,
    camera: [11, 7, 12],
    target: [0, 0.8, 0],
    facts: [
      ["Period", "European river crossings, 13th to 19th century; before and beside the reaction ferry of 1657"],
      [
        "Dimensions",
        `${ROPE_FERRY.hullLength} m hull (${ROPE_FERRY.length.toFixed(2)} m with the flaps raised) × ${ROPE_FERRY.beam} m beam; ${ROPE_FERRY.depth} m deep, ${ROPE_FERRY.draft} m light draft; ${ROPE_FERRY.laneWidth} m between the wheel kerbs`
      ],
      ["Propulsion", "Hauled hand over hand along a bank-to-bank rope; poled in the shallows"],
      ["Load", "People, livestock, or one cart or wagon with its team, driven on at one end and off at the other"],
      ["CE adoption", "Not placed by CE yet; Model Viewer only"]
    ],
    wikipedia: "Cable ferry",
    lowQuality: "Low — one-piece deck, plain flaps and guides"
  });
  addModelStudy(viewer, ships, {
    id: "ferry-nachen",
    button: "Fährnachen · Rowed and poled river ferry boat",
    titles: ["Boat side elevation", "Boat plan"],
    info: FERRY_NACHEN,
    create: createFerryNachen,
    size: [FERRY_NACHEN.length, FERRY_NACHEN.beam, FERRY_NACHEN.height],
    ground: false,
    camera: [9, 4.5, 9],
    target: [0, 0.3, 0],
    facts: [
      [
        "Period",
        "Rhine, Mosel and their tributaries, medieval to 19th century; size from the Sieg ferry register of 1846"
      ],
      [
        "Dimensions",
        `${FERRY_NACHEN.length} × ${FERRY_NACHEN.beam} × ${FERRY_NACHEN.depth} m (40 × 5 × 2¼ Prussian feet); ${FERRY_NACHEN.draft} m light draft`
      ],
      ["Propulsion", "Pole and hand oars, one or two boatmen"],
      ["Load", `Up to ${FERRY_NACHEN.passengers} passengers on five thwarts, small goods and small animals; no carts`],
      ["CE adoption", "Not placed by CE yet; Model Viewer only"]
    ],
    wikipedia: "Nachen",
    lowQuality: "Low — hull, thwarts, oars and pole without frames or fittings"
  });
  addModelStudy(viewer, ships, {
    id: "reaction-ferry",
    button: "Gierponte · Rhine reaction ferry (flying bridge)",
    titles: ["Ferry side elevation", "Load floor plan"],
    info: REACTION_FERRY,
    create: createReactionFerry,
    size: [REACTION_FERRY.length, REACTION_FERRY.width, REACTION_FERRY.height],
    ground: false,
    camera: [22, 13, 24],
    target: [0, 4, 0],
    facts: [
      ["Period", "Rhine and Waal, 1657 to the 19th century; after the St. Goar ferry of 1772"],
      [
        "Dimensions",
        `Two ships of ${hull.length.toFixed(1)} × ${hull.beam.toFixed(2)} × ${hull.depth.toFixed(2)} m (82.5 × 12.5 × 5.2 Schuh), ${REACTION_FERRY.gap} m apart; load floor ${REACTION_FERRY.deckLength.toFixed(1)} × ${REACTION_FERRY.width.toFixed(1)} m; ${REACTION_FERRY.height.toFixed(1)} m to the bell house roof`
      ],
      ["Propulsion", "The current, steered across on a rope and an anchored chain; two rudders"],
      ["Load", "Carts and coaches with their teams, riders, cattle and foot passengers through gates on both sides"],
      ["CE adoption", "Not placed by CE yet; Model Viewer only"]
    ],
    wikipedia: "Reaction ferry",
    lowQuality: "Low — plain rails, masts and crossbars without rigging or fittings"
  });
  addFerrySmack(viewer, ships);
}

/** Unlike the other ferries this one also has its sails set or furled. */
function addFerrySmack(viewer: Viewer, ships: HTMLElement): void {
  const state: { sails: "set" | "furled" } = { sails: "set" };
  addModelStudy(viewer, ships, {
    id: "ferry-smack",
    button: "Ferry smack · Sail-and-oar ferry for wide water",
    titles: ["Ship elevation", "Deck plan"],
    info: FERRY_SMACK,
    create: quality => createFerrySmack(quality, state),
    options: reopen => [
      stateMenu("Sails", SAIL_STATES, state.sails, value => {
        state.sails = value;
        reopen();
      })
    ],
    size: [FERRY_SMACK.length, FERRY_SMACK.width, FERRY_SMACK.height],
    ground: false,
    camera: [17, 10, 19],
    target: [0, 4, 0],
    facts: () => [
      ["Period", "Danish belts and sounds, 16th to 18th century; Great Belt ferry privileged since the 1300s"],
      [
        "Dimensions",
        `${FERRY_SMACK.hullLength} m hull (${FERRY_SMACK.length} m with the rudder) × ${FERRY_SMACK.beam} m beam (${FERRY_SMACK.width.toFixed(2)} m across the leeboards); ${FERRY_SMACK.depth} m deep, ${FERRY_SMACK.draft} m draft; ${FERRY_SMACK.height.toFixed(2)} m to the mast truck`
      ],
      ["Propulsion", "Gaff mainsail and foresail on one mast, leeboards; sweeps in a calm"],
      [
        "Load",
        `Passengers, cattle and up to ${FERRY_SMACK.horses} horses in four files; crossings of 15–26 km recorded`
      ],
      ["Sails", state.sails === "furled" ? "Furled" : "Set"],
      ["CE adoption", "Not placed by CE yet; Model Viewer only"]
    ],
    wikipedia: "Smack (ship)",
    lowQuality: "Low — hull, spars, sails and hold without rigging or fittings"
  });
}
