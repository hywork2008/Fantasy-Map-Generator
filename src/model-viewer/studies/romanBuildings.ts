import { AMPHITHEATRE, createAmphitheatre } from "@/buildings/roman/amphitheatre";
import { createForumBaths, FORUM_BATHS } from "@/buildings/roman/forumBaths";
import { createInsula, INSULA } from "@/buildings/roman/insula";
import { addModelStudy } from "./modelStudy";
import type { Viewer } from "./studyView";

const { plan } = FORUM_BATHS;
const { arena, outer, rows, terrace } = AMPHITHEATRE;
const roomSize = (room: { x0: number; x1: number; z0: number; z1: number }) =>
  `${(room.x1 - room.x0).toFixed(1)} × ${(room.z1 - room.z0).toFixed(1)} m`;

export function addRomanBuildings(viewer: Viewer): void {
  const roman = viewer.catalogue.category("Roman buildings");
  addModelStudy(viewer, roman, {
    id: "roman-insula",
    button: "Insula · Roman apartment block, Ostia c. AD 130",
    titles: ["Street elevation", "Roof plan"],
    info: INSULA,
    create: createInsula,
    size: [INSULA.length, INSULA.depth, INSULA.ridge],
    camera: [-38, 22, -40],
    target: [0, 7, 0],
    facts: [
      ["Period", "Ostia, Hadrianic, about AD 130; altered into the 3rd century"],
      [
        "Dimensions",
        `${INSULA.length} × ${INSULA.depth} m block round a courtyard; ${INSULA.floors.length} storeys (${INSULA.floors.join(" + ")} m), eaves ${INSULA.eaves.toFixed(1)} m under Trajan's limit of ${INSULA.heightLimit.toFixed(2)} m (60 Roman feet)`
      ],
      [
        "Ground floor",
        `${INSULA.shops} shops with mezzanine windows, two passages to the courtyard, stairs from the street; walls about ${INSULA.wall} m thick`
      ]
    ],
    wikipedia: "Insula (building)",
    lowQuality: "Low — massing, openings, balcony and tiled roofs"
  });
  addModelStudy(viewer, roman, {
    id: "forum-baths",
    button: "Thermae · Pompeii Forum Baths, men's section, c. 80 BC",
    titles: ["South elevation", "Roof plan"],
    info: FORUM_BATHS,
    create: createForumBaths,
    camera: center => [center.x - 22, 18, center.z + 26],
    target: center => [center.x, 3.5, center.z],
    facts: [
      ["Period", "Built soon after 80 BC; the only baths working at Pompeii in AD 79"],
      [
        "Rooms",
        `Apodyterium ${roomSize(plan.apodyterium)}; round frigidarium ${(2 * plan.frigidarium.radius).toFixed(1)} m across; tepidarium ${roomSize(plan.tepidarium)}; caldarium ${roomSize(plan.caldarium)} with apse and alveus; furnace room with three boilers`
      ],
      ["Source", `Room sizes measured from ${FORUM_BATHS.scale}; heights, vaults and roofs proportioned`]
    ],
    wikipedia: "Thermae",
    lowQuality: "Low — room masses, tiled roofs and doorways"
  });
  // The model carries its own ground round the building; the viewer's disc would cover the sunken arena.
  addModelStudy(viewer, roman, {
    id: "amphitheatre",
    button: "Amphitheatre · Pompeii, c. 70 BC",
    titles: ["Side elevation", "Plan"],
    info: AMPHITHEATRE,
    create: createAmphitheatre,
    ground: false,
    camera: [-95, 70, 105],
    target: [0, -2, 0],
    facts: [
      ["Period", "Built about 70 BC by Valgus and Porcius; the oldest stone amphitheatre known"],
      [
        "Size",
        `${outer.length} × ${outer.width} m overall; arena ${arena.length} × ${arena.width} m, ${-AMPHITHEATRE.arenaFloor} m below the ground; terrace ${terrace.toFixed(1)} m above it`
      ],
      [
        "Seating",
        `${rows.ima + rows.media + rows.summa} rows (${rows.ima} + ${rows.media} + ${rows.summa}); about ${Math.round(AMPHITHEATRE.seatingLength / AMPHITHEATRE.seatPerPerson / 100) * 100} places at ${AMPHITHEATRE.seatPerPerson} m each, against the recorded ${AMPHITHEATRE.recordedCapacity.toLocaleString("en")}`
      ],
      ["Source", `Ring widths measured from ${AMPHITHEATRE.scale}; row height, corridors and boxes proportioned`]
    ],
    wikipedia: "Amphitheatre",
    lowQuality: "Low — seating, arena wall, gallery, terrace, piers and stairways"
  });
}
