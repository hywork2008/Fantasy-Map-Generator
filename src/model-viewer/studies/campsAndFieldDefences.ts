import { createPavise, PAVISE } from "@/buildings/arms/pavise";
import { createTudorLodging, TUDOR_LODGING } from "@/buildings/camps/tudorLodging";
import { addModelStudy } from "./modelStudy";
import type { Viewer } from "./studyView";

const { round, hall, passage } = TUDOR_LODGING;

export function addCamps(viewer: Viewer): void {
  const camps = viewer.catalogue.category("Camps");
  addModelStudy(viewer, camps, {
    id: "tudor-lodging",
    button: "Tudor royal field lodging · Hall, round house and passage (1547)",
    titles: ["Lodging side elevation", "Lodging plan"],
    info: TUDOR_LODGING,
    create: createTudorLodging,
    camera: center => [center.x + 16, 10, center.z + 14],
    target: center => [center.x, 3, center.z],
    facts: [
      ["Period", "Henry VIII's field lodgings, inventory of 1547; camps such as Boulogne 1544"],
      [
        "Round house",
        `${round.gores} gores, roof ${round.roofDepth.toFixed(2)} m deep; ${round.breadths} wall breadths, walls ${round.wall.toFixed(2)} m; about ${(2 * round.radius).toFixed(1)} m across, peak ${round.peak.toFixed(1)} m`
      ],
      [
        "Hall",
        `${hall.roofBreadths} roof breadths, ${hall.goresPerEnd} gores to each end, roof ${hall.roofDepth.toFixed(2)} m deep; ${hall.wallBreadths} wall breadths; about ${(hall.straight + 2 * hall.radius).toFixed(1)} × ${(2 * hall.radius).toFixed(1)} m, ridge ${hall.ridge.toFixed(1)} m`
      ],
      ["Passage", `Tresaunte of ${passage.roofBreadths} roof breadths, ${passage.length.toFixed(2)} m long`],
      ["Scale", "One breadth of canvas taken as about a yard, inferred from the tent drawings"]
    ],
    wikipedia: "Field of the Cloth of Gold",
    lowQuality: "Low — plain canvas shells, valances and vanes"
  });
}

export function addFieldDefences(viewer: Viewer): void {
  const defences = viewer.catalogue.category("Field defences");
  addModelStudy(viewer, defences, {
    id: "pavise",
    button: "Pavise · Bohemian standing shield, c. 1450",
    titles: ["Pavise side elevation", "Pavise plan"],
    info: PAVISE,
    create: createPavise,
    camera: [1.6, 1.1, 1.4],
    target: [-0.2, 0.55, 0],
    facts: [
      ["Period", "Central Europe, 15th century; after the Metropolitan Museum's Bohemian pavise of about 1450"],
      [
        "Dimensions",
        `${(PAVISE.height * 100).toFixed(2)} × ${(PAVISE.width * 100).toFixed(2)} cm, ${(PAVISE.curvature * 100).toFixed(1)} cm of curvature, about ${(PAVISE.thickness * 100).toFixed(1)} cm thick; ${PAVISE.recordedMass} kg recorded`
      ],
      ["Use", "Set up on its prop in front of a crossbowman while he spanned and loaded"]
    ],
    wikipedia: "Pavise",
    lowQuality: "Low — plain painted board and prop"
  });
}
