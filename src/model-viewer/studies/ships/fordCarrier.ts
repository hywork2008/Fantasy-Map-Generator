import { createFordCarrier, FORD_CARRIER } from "@/buildings/ships/fordCarrier";
import { addModelStudy } from "../modelStudy";
import type { Viewer } from "../studyView";

export function addFordCarrier(viewer: Viewer, ships: HTMLElement): void {
  addModelStudy(viewer, ships, {
    id: "ford-carrier",
    button: "Gerald R. Ford-class · US nuclear aircraft carrier, 2017–",
    titles: ["Carrier side elevation", "Flight deck plan"],
    info: FORD_CARRIER,
    create: createFordCarrier,
    size: [FORD_CARRIER.length, FORD_CARRIER.beam, FORD_CARRIER.height],
    ground: false,
    camera: [150, 70, 140],
    target: [0, 15, 0],
    facts: [
      ["Period", "United States Navy, lead ship USS Gerald R. Ford (CVN-78) in service from 2017"],
      [
        "Dimensions",
        `${FORD_CARRIER.length} m overall × ${FORD_CARRIER.beam} m flight deck (${FORD_CARRIER.waterlineBeam} m at the waterline); ${FORD_CARRIER.draft} m draft; ${FORD_CARRIER.height} m keel to mast top; flight deck ${FORD_CARRIER.flightDeckHeight} m above the waterline`
      ],
      [
        "Flight deck",
        "9° angled landing area, four EMALS catapults (two bow, two waist), three arresting wires, three elevators"
      ],
      ["Propulsion", "Two Bechtel A1B reactors, four shafts"],
      ["Self-defence", "Two Mk 29 ESSM and two Mk 49 RAM launchers, three Phalanx CIWS"],
      ["Radar", "Dual Band Radar on the island: AN/SPY-3 (X band) and AN/SPY-4 (S band)"],
      ["CE adoption", "Not placed by CE; Model Viewer only"]
    ],
    wikipedia: "Gerald R. Ford-class aircraft carrier",
    lowQuality: "Low — plain deck, island and hull without markings or weapons"
  });
}
