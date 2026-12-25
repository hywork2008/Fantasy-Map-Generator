import { BOMBARD, createBombard } from "@/buildings/siege/bombard";
import { createEarlyFieldCannon, EARLY_FIELD_CANNON } from "@/buildings/siege/earlyFieldCannon";
import { addModelStudy } from "./modelStudy";
import type { Viewer } from "./studyView";

export function addArtillery(viewer: Viewer): void {
  const artillery = viewer.catalogue.category("Artillery");
  addModelStudy(viewer, artillery, {
    id: "earlyFieldCannon",
    button: "Early field cannon · Europe c. 1500",
    titles: ["Field cannon side elevation", "Field cannon plan"],
    info: EARLY_FIELD_CANNON,
    create: () => createEarlyFieldCannon(),
    size: [EARLY_FIELD_CANNON.length, EARLY_FIELD_CANNON.width, EARLY_FIELD_CANNON.height],
    camera: [4.6, 3.1, 5.2],
    target: [-0.2, 0.8, 0],
    facts: [
      ["Period", "Late medieval / Age of Discovery · Europe, circa 1500"],
      ["Type", "Muzzle-loading land artillery on a two-wheeled field carriage"],
      ["Barrel", "Tapered bronze tube, open muzzle, reinforcing mouldings, trunnions and cascabel"],
      ["Carriage", "Iron-bound oak wheels, timber cheeks, ground-resting trail and wooden elevation quoin"]
    ],
    wikipedia: "History of cannon"
  });
  addModelStudy(viewer, artillery, {
    id: "bombard",
    button: "Great bombard · Siege emplacement after Mons Meg, 1449",
    titles: ["Bombard side elevation", "Emplacement plan"],
    info: BOMBARD,
    create: createBombard,
    camera: [8, 4.5, 9],
    target: [0.5, 1.2, 0],
    facts: [
      ["Period", "Late medieval siege artillery; gun after Mons Meg, tested at Mons for Philip the Good in 1449"],
      [
        "Gun",
        `${BOMBARD.gunLength} m overall, ${BOMBARD.barrelLength} m barrel of ${BOMBARD.staves} wrought-iron staves and shrunk-on hoops, screwed-in chamber; ${(BOMBARD.bore * 1000).toFixed(0)} mm (20 in) bore; barrel about ${BOMBARD.barrelOuter.toFixed(2)} m across (from the 6.6 t mass)`
      ],
      ["Shot", `Granite ball of about ${BOMBARD.ballMass.toFixed(0)} kg; one to seven shots a day under about 500 m`],
      [
        "Emplacement",
        "Timber bed on sleepers, saddles and elevation wedge, recoil block with raking shores, pivoting plank shield raised to fire"
      ]
    ],
    wikipedia: "Mons Meg",
    lowQuality: "Low — four hoops, plain shield, no lashings or kit"
  });
}
