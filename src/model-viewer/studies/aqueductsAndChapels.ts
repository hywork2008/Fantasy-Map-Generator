import { createPontDuGard, PONT_DU_GARD, pontDuGardElevation } from "@/buildings/aqueducts/pontDuGard";
import { createStGeorgesChapel, ST_GEORGES_CHAPEL } from "@/buildings/chapels/stGeorgesChapel";
import { meshProjection } from "@/buildings/meshProjection";
import { addModelStudy } from "./modelStudy";
import type { Viewer } from "./studyView";

export function addAqueducts(viewer: Viewer): void {
  const aqueducts = viewer.catalogue.category("Aqueduct assemblies");
  const width = PONT_DU_GARD.bays * PONT_DU_GARD.pitch;
  addModelStudy(viewer, aqueducts, {
    id: "pont-du-gard",
    button: "Pont du Gard · Roman aqueduct",
    titles: ["Aqueduct elevation", "Water channel plan"],
    info: {
      name: PONT_DU_GARD.name,
      note: "Simplified imagined intact aqueduct inspired by Pont du Gard. Repeated bays share geometry; dimensions are illustrative. The upper channel is open for inspection."
    },
    create: () => createPontDuGard(),
    plans: () => [
      pontDuGardElevation(),
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -4 ${width + 6} 8"><rect width="${width}" y="-1.5" height="3" fill="#d9c7a3" stroke="#827358" stroke-width="0.15"/><rect width="${width}" y="-1.05" height="2.1" fill="#a7b6b6"/></svg>`
    ],
    size: [width, 6, PONT_DU_GARD.height],
    camera: [width * 0.45, 70, width * 0.95],
    target: [0, 24, 0],
    facts: [
      ["Period", "Roman antiquity"],
      ["Dimensions", `${width} × 6 × ${PONT_DU_GARD.height} m`],
      ["Assembly", "6 large bays on each lower tier; 24 small arches on the upper tier"]
    ],
    wikipedia: "Pont du Gard",
    factsAfterNote: [["Omitted", "Modern road bridge, damage, weathering, terrain and individual masonry blocks"]]
  });
}

export function addChapels(viewer: Viewer): void {
  const chapels = viewer.catalogue.category("Chapel assemblies");
  addModelStudy(viewer, chapels, {
    id: "st-georges-chapel",
    button: "St George's Chapel · Windsor Castle",
    titles: ["Chapel roof plan", "South elevation"],
    info: ST_GEORGES_CHAPEL,
    create: () => createStGeorgesChapel(),
    plans: model => [meshProjection(model, "top"), meshProjection(model, "side")],
    size: [ST_GEORGES_CHAPEL.width, ST_GEORGES_CHAPEL.depth, ST_GEORGES_CHAPEL.height],
    camera: [-80, 52, 85],
    target: [-2, 10, 0],
    facts: [["Style", "English Perpendicular Gothic"]],
    wikipedia: "St George's Chapel, Windsor Castle",
    source: { title: "College of St George · Nave and west window", url: ST_GEORGES_CHAPEL.source }
  });
}
