import { createMedievalLumberYard, MEDIEVAL_LUMBER_YARD } from "@/buildings/yards/medievalLumberYard";
import { addModelStudy } from "./modelStudy";
import type { Viewer } from "./studyView";

export function addWorkYards(viewer: Viewer): void {
  const yards = viewer.catalogue.category("Work yards");
  addModelStudy(viewer, yards, {
    id: "lumber-yard",
    button: "Medieval European lumber yard · Timber storage",
    titles: ["Yard front elevation", "Yard plan"],
    info: MEDIEVAL_LUMBER_YARD,
    create: () => createMedievalLumberYard(),
    size: [MEDIEVAL_LUMBER_YARD.width, MEDIEVAL_LUMBER_YARD.depth, MEDIEVAL_LUMBER_YARD.height],
    camera: [20, 15, 22],
    target: [0, 1.7, 0],
    facts: [
      ["Style", "Medieval Europe · Timber storage and hand-work yard"],
      ["Storage", "Sleeper-supported log pile, boards separated by drying stickers and stacked hewn beams"],
      ["Workshop", "Open braced timber shed, wooden roof, sawing trestles, frame saw and chopping block with axe"]
    ],
    wikipedia: "Lumber yard"
  });
}
