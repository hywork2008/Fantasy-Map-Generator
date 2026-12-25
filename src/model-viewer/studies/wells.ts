import { type BlenderModelData, blenderModelMeshes } from "@/buildings/blender/blenderModel";
import medievalWellBlender from "@/buildings/blender/models/well.medieval.json";
import { createMedievalWell, MEDIEVAL_WELL } from "@/buildings/wells/medievalWell";
import {
  createPublicWaterBasin,
  PUBLIC_WATER_BASIN_NOTE,
  PUBLIC_WATER_BASINS,
  WATER_BASIN_KINDS
} from "@/buildings/wells/publicWaterBasin";
import { fact } from "../page/facts";
import { addModelStudy } from "./modelStudy";
import type { Viewer } from "./studyView";

export function addWells(viewer: Viewer): void {
  const wells = viewer.catalogue.category("Wells");
  addModelStudy(viewer, wells, {
    id: "medievalWell",
    button: "Medieval European well · Stone and timber",
    titles: ["Well front elevation", "Well roof plan"],
    info: MEDIEVAL_WELL,
    create: () => createMedievalWell(),
    size: [MEDIEVAL_WELL.width, MEDIEVAL_WELL.depth, MEDIEVAL_WELL.height],
    camera: [5.2, 4.2, 6.8],
    target: [0, 1.75, 0],
    facts: [
      ["Style", "Medieval Europe · Roofed village well"],
      ["Structure", "Open masonry curb, braced oak posts and a timber-shingled gable roof"],
      ["Lifting gear", "Hand-cranked wooden windlass, rope and iron-bound wooden bucket"]
    ],
    wikipedia: "Water well"
  });
  viewer.authors.register("medievalWell", { author: "Claude Opus 5.5", show: () => showBlenderWell(viewer) });
  for (const kind of WATER_BASIN_KINDS) {
    const spec = PUBLIC_WATER_BASINS[kind];
    addModelStudy(viewer, wells, {
      id: kind,
      button: spec.name,
      titles: ["Waterworks front elevation", "Waterworks top view"],
      info: { name: spec.name, note: PUBLIC_WATER_BASIN_NOTE },
      create: () => createPublicWaterBasin(kind),
      size: [spec.width, spec.depth, spec.height],
      camera: [5.5, 4.7, 6.5],
      target: [0, spec.height * 0.4, 0],
      facts: [["Ground contact", "Base Y = 0 m"]],
      wikipedia: "Fountain"
    });
  }
}

/** The Blender-built late medieval draw well that CE adopts (docs/plan/mv-blender-models.md). */
function showBlenderWell({ layout, stage, view }: Viewer): void {
  view.begin({ titles: ["Well front elevation", "Well roof plan"] });
  layout.roofHost.replaceChildren();
  layout.levelHost.replaceChildren();
  const data = medievalWellBlender as unknown as BlenderModelData;
  view.show(blenderModelMeshes(data), true);
  const [x0, y0, z0] = data.bounds.min,
    [x1, y1, z1] = data.bounds.max;
  stage.frame([x1 - x0, z1 - z0, y1 - y0]);
  stage.aim([5.2, 4.2, 6.8], [0, 1.5, 0]);
  view.appendFacts(
    fact("Model", "Late medieval town draw well"),
    fact("Structure", "Coursed stone curb round a 1.2 m shaft, two braced oak posts, cleft-oak shingles"),
    fact(
      "Lifting gear",
      "Windlass drum on an axle with an iron crank, rope and staved bucket; a second bucket on the curb"
    ),
    fact("Built", `Blender ${data.blender}, bpy script assets-src/models/well.py; ${data.triangles} triangles`),
    fact("CE adoption", "Drawn by CE for every town well"),
    fact(
      "Sources",
      "Shaft sizes after Berlin-Mitte excavations (Landesdenkmalamt Berlin 2008); roofed well-heads such as Northamptonshire HER MNN108660",
      "Water well"
    )
  );
}
