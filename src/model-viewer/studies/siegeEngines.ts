import { BATTERING_RAM, createBatteringRam } from "@/buildings/siege/batteringRam";
import { createSiegeTower, SIEGE_TOWER } from "@/buildings/siege/siegeTower";
import { createTractionTrebuchet, TRACTION_TREBUCHET } from "@/buildings/siege/tractionTrebuchet";
import { addModelStudy } from "./modelStudy";
import type { Viewer } from "./studyView";
import { addTrebuchet } from "./trebuchet";

export function addSiegeEngines(viewer: Viewer): void {
  const engines = viewer.catalogue.category("Siege engines");
  addTrebuchet(viewer, engines);
  addModelStudy(viewer, engines, {
    id: "batteringRam",
    button: "Battering ram · Medieval European covered ram",
    titles: ["Battering ram side elevation", "Battering ram plan"],
    info: BATTERING_RAM,
    create: () => createBatteringRam(),
    size: [BATTERING_RAM.length, BATTERING_RAM.width, BATTERING_RAM.height],
    camera: [8, 5, 9],
    target: [0.3, 1.65, 0],
    facts: [
      ["Style", "Medieval Europe · Covered siege ram"],
      ["Ram", "Suspended oak log, rope cradles, iron bindings, blunt iron head and crew hand grips"],
      ["Protection", "Hide-covered timber roof, braced open frame and four iron-bound wooden wheels"]
    ],
    wikipedia: "Battering ram"
  });
  addModelStudy(viewer, engines, {
    id: "siegeTower",
    button: "Siege tower · Medieval European belfry",
    titles: ["Siege tower side elevation", "Siege tower plan"],
    info: SIEGE_TOWER,
    create: () => createSiegeTower(),
    size: [SIEGE_TOWER.length, SIEGE_TOWER.width, SIEGE_TOWER.height],
    camera: [16, 12, 18],
    target: [1, 5.2, 0],
    facts: [
      ["Style", "Medieval Europe · Timber belfry"],
      ["Structure", "Asymmetric timber frame, raked open rear, four decks and rear-set roof access"],
      ["Protection", "Hide panels, arrow slits and a clear 1.5 m deep forward archer strip"],
      [
        "Equipment",
        "Four iron-bound wheels, flush assault bridge and one overhead windlass with linked drums and a wall-side hand-rope loop"
      ]
    ],
    wikipedia: "Siege tower"
  });
  addModelStudy(viewer, engines, {
    id: "tractionTrebuchet",
    button: "Traction trebuchet · Man-powered mangonel, 6th–13th century",
    titles: ["Siege engine side elevation", "Siege engine plan"],
    info: TRACTION_TREBUCHET,
    create: createTractionTrebuchet,
    camera: [7, 4.5, 8],
    target: [0, 1.8, 0],
    facts: [
      ["Period", "Byzantine, Avar, Frankish and Islamic sieges, late 6th century to the 13th"],
      [
        "Dimensions",
        `Beam ${TRACTION_TREBUCHET.beamLength.toFixed(2)} m (16 ft) divided 6 : 1 (${TRACTION_TREBUCHET.longArm.toFixed(2)} + ${TRACTION_TREBUCHET.shortArm.toFixed(2)} m); uprights ${TRACTION_TREBUCHET.uprightHeight.toFixed(2)} m; base struts ${TRACTION_TREBUCHET.sills[0].toFixed(2)} and ${TRACTION_TREBUCHET.sills[1].toFixed(2)} m; sling ${TRACTION_TREBUCHET.slingLength.toFixed(2)} m`
      ],
      ["Crew", `Twelve to twenty pullers on ${TRACTION_TREBUCHET.ropes} ropes and one shooter at the sling`],
      ["Performance", "2.5–4.7 kg stones to 80–105 m, a little over four shots a minute (Tarver's reconstruction)"]
    ],
    wikipedia: "Mangonel",
    lowQuality: "Low — four ropes, no windings, rings or fittings"
  });
}
