import { createBlenderWindmill } from "@/buildings/mills/blenderMills";
import { createBlenderWaterMill } from "@/buildings/mills/blenderWaterMill";
import { createPostMill, POST_MILL } from "@/buildings/mills/postMill";
import { createTowerMill, TOWER_MILL } from "@/buildings/mills/towerMill";
import { createLowBankWaterMill, createWaterMill, LOW_BANK_WATER_MILLS, WATER_MILL } from "@/buildings/mills/waterMill";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { fact } from "../page/facts";
import { addModelStudy } from "./modelStudy";
import type { Viewer } from "./studyView";

export function addMills(viewer: Viewer): void {
  const mills = viewer.catalogue.category("Mills");
  addModelStudy(viewer, mills, {
    id: "postMill",
    button: "Medieval windmill · Timber post mill",
    titles: ["Windmill front elevation", "Windmill plan"],
    info: POST_MILL,
    create: () => createPostMill(),
    size: [POST_MILL.width, POST_MILL.depth, POST_MILL.height],
    camera: [17, 12, 24],
    target: [0, 6, 0],
    facts: [
      ["Style", "Medieval Europe · Timber post mill"],
      ["Sails", `Four canvas-covered lattice sails; ${POST_MILL.sailRadius * 2} m stock diameter`],
      ["Structure", "Timber milling house on a braced central post; rear stair and tailpole"]
    ],
    wikipedia: "Post mill"
  });
  addModelStudy(viewer, mills, {
    id: "towerMill",
    button: "Stone windmill · Tower mill",
    titles: ["Tower windmill front elevation", "Tower windmill plan"],
    info: TOWER_MILL,
    create: () => createTowerMill(),
    size: [TOWER_MILL.width, TOWER_MILL.depth, TOWER_MILL.height],
    camera: [21, 16, 30],
    target: [0, 9, 0],
    facts: [
      ["Style", "European stone tower mill"],
      ["Tower", `${TOWER_MILL.towerHeight} m high; ${TOWER_MILL.baseRadius * 2} m diameter at the base`],
      ["Sails", "Four canvas-covered lattice sails on a timber cap"]
    ],
    wikipedia: "Tower mill"
  });
  addModelStudy(viewer, mills, {
    id: "waterMill",
    button: "Medieval watermill · Timber and stone",
    titles: ["Watermill front elevation", "Watermill plan"],
    info: WATER_MILL,
    create: () => createWaterMill(),
    size: [WATER_MILL.width, WATER_MILL.depth, WATER_MILL.height],
    camera: [20, 13, 25],
    target: [0, 4, 0.8],
    facts: [
      ["Style", "Medieval Europe · Stone and half-timbered grain mill"],
      ["Wheel", `Wooden overshot wheel; ${WATER_MILL.wheelRadius * 2} m diameter; 24 buckets`],
      ["Water supply", "Raised timber flume with sluice gate; lower millrace and axle bearing pier"]
    ],
    wikipedia: "Watermill"
  });
  for (const spec of LOW_BANK_WATER_MILLS)
    addModelStudy(viewer, mills, {
      id: spec.id,
      button: spec.name,
      titles: ["Low-bank watermill elevation", "Low-bank watermill plan and flow"],
      info: {
        name: spec.name,
        note: "Imagined low-bank study for CE sites with ground 0–1 m above the river. The house stays on the land side (-Z), the wheel on the river side (+Z). Surface chevrons show downstream. Bank and river context appear only in this BV preview; the placeable model omits them. Static exterior; illustrative dimensions."
      },
      create: () => createLowBankWaterMill(spec, true),
      size: [18, 13, WATER_MILL.height],
      // This study includes its own bank section so the river below y=0 remains visible.
      ground: false,
      camera: [20, 13, 25],
      target: [0, 3, 2],
      facts: [
        ["Wheel", `Undershot paddle wheel; ${WATER_MILL.wheelRadius * 2} m diameter; 16 paddles`],
        ["Ground / river", `Ground y=0 m; river y=-${spec.bankDrop} m; paddle immersion about 0.35 m`],
        ["Flow", spec.flow === 1 ? "Upstream -X → downstream +X" : "Upstream +X → downstream -X"],
        ["Water supply", "Low intake and partly raised sluice upstream; open tailrace downstream"]
      ],
      wikipedia: "Watermill"
    });
  // The Blender-built mills CE adopts (docs/plan/mv-blender-models.md §46, §48), as the Claude Opus 5.5 edition.
  const blender = (id: string, title: string, create: () => CityStructureMeshes, note: string, aim: [number, number]) =>
    viewer.authors.register(id, {
      author: "Claude Opus 5.5",
      show: () => {
        viewer.view.begin({ titles: [`${title} elevation`, `${title} plan`] });
        viewer.layout.roofHost.replaceChildren();
        viewer.layout.levelHost.replaceChildren();
        viewer.view.show(create(), true);
        viewer.stage.frame([18, 14, aim[1] * 2]);
        viewer.stage.aim([20, 13, 25], [0, aim[0], 0]);
        viewer.view.appendFacts(
          fact("Model", title),
          fact("Structure", note),
          fact("Built", "Blender 5.3.1, bpy scripts assets-src/models/windmill.py and watermill.py"),
          fact("CE adoption", "Drawn by CE for its mills")
        );
      }
    });
  blender(
    "postMill",
    "Post mill",
    () => createBlenderWindmill("post"),
    "Weatherboarded buck on a post with crosstrees and quarterbars; tailpole and ladder; four common sails",
    [6, 8]
  );
  blender(
    "towerMill",
    "Tower mill",
    () => createBlenderWindmill("tower"),
    "Tapering stone tower with a turning cap, tailpole and four common sails",
    [9, 11]
  );
  for (const spec of LOW_BANK_WATER_MILLS)
    blender(
      spec.id,
      spec.name,
      () => createBlenderWaterMill(spec),
      "Stone mill house with a framed upper floor; undershot wheel, shaft, race walls and sluice fitted to the bank",
      [3, 5]
    );
}
