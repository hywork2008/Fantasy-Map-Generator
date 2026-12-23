import * as THREE from "three";
import type { Author } from "@/buildings/authors";
import type { ModelMaterialSpec } from "@/buildings/materials/types";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import { MINING_WORKS, type MiningWorksKind } from "./miningWorksProfile";
import { ModelKit, type Position, type Surface } from "./modelKit";

/**
 * The works of a mining town (docs/plan/ce-meshless-mining-town.md §7), designed from Agricola's De re metallica (1556,
 * the Hoover translation): the shed over the shaft with the miners' house apart from it (Book V), the horse whim under a
 * cone of sixteen beams on a circle fifty feet across (Book VI), and six furnaces along one wall fifty-two feet long
 * (Book IX). The yards' layout and the dressing floor are illustrative, not a survey of one mine.
 */
export const MINING_WORKS_AUTHOR: Author = "Claude Opus 5.6";
export type MiningWorksQuality = "low" | "high";

/** The whim's circle: fifty feet across, sixteen beams. */
const WHIM_RADIUS = 7.4;
const WHIM_BEAMS = 16;
const WHIM_EAVE = 2.3;
const WHIM_HEIGHT = 9.2;

/** The yard's trodden ground, which gives every quality tier the same envelope. */
function yard(k: ModelKit, kind: MiningWorksKind) {
  const { width, depth } = MINING_WORKS[kind];
  k.box("work-yard", [0, 0.05, 0], [width, 0.1, depth], "earth");
}

/** A tip of broken rock, ore or slag. */
function heap(k: ModelKit, name: string, x: number, z: number, radius: number, height: number, surface: Surface) {
  k.cylinder(name, [x, 0.1 + height / 2, z], radius, height, surface, radius * 0.28, 9);
}

/** Loose pieces round the foot of a tip (High). */
function scatter(k: ModelKit, name: string, x: number, z: number, radius: number, surface: Surface, count: number) {
  for (let i = 0; i < count; i++) {
    const a = (i * 2.399) % (Math.PI * 2),
      r = radius * (0.82 + ((i * 7) % 5) * 0.03),
      size = 0.16 + ((i * 3) % 4) * 0.05,
      stone = k.box(name, [x + Math.cos(a) * r, 0.1 + size / 2, z + Math.sin(a) * r], [size, size, size], surface);
    stone.rotation.y = a;
  }
}

function shaftWhim(k: ModelKit, high: boolean) {
  const cx = -4.6,
    cz = -1.6,
    shaftX = 8.4,
    shaftZ = -1.6;
  // The cone's roof stands open on the side facing the shaft, where the ropes run out.
  const opening = Math.PI / 5,
    roof = k.add(
      "whim-cone-roof",
      new THREE.CylinderGeometry(
        0.5,
        WHIM_RADIUS,
        WHIM_HEIGHT - WHIM_EAVE,
        32,
        1,
        true,
        Math.PI / 2 + opening / 2,
        Math.PI * 2 - opening
      ),
      "wood"
    );
  roof.position.set(cx, (WHIM_EAVE + WHIM_HEIGHT) / 2, cz);
  k.cylinder("whim-cone-cap", [cx, WHIM_HEIGHT + 0.15, cz], 0.62, 0.5, "wood", 0.1, 12);
  for (let i = 0; i < WHIM_BEAMS; i++) {
    const a = ((i + 0.5) / WHIM_BEAMS) * Math.PI * 2,
      foot: Position = [cx + Math.cos(a) * (WHIM_RADIUS - 0.2), 0.1, cz + Math.sin(a) * (WHIM_RADIUS - 0.2)],
      eave: Position = [foot[0], WHIM_EAVE + 0.1, foot[2]];
    k.beam("whim-post", foot, eave, 0.28);
    if (high) {
      k.beam("whim-rafter", [foot[0], WHIM_EAVE, foot[2]], [cx, WHIM_HEIGHT - 0.25, cz], 0.16);
      k.box("whim-ground-sill", [foot[0], 0.18, foot[2]], [0.45, 0.16, 0.45]);
    }
  }
  k.cylinder("horse-walk", [cx, 0.13, cz], WHIM_RADIUS - 0.7, 0.06, "straw", WHIM_RADIUS - 0.7, 24);
  k.cylinder("whim-axle", [cx, WHIM_HEIGHT / 2, cz], 0.24, WHIM_HEIGHT - 0.4, "oak");
  k.cylinder("whim-drum", [cx, 5, cz], 1.25, 2.1, "wood", 1.25, 16);
  // Two double cross-beams on the axle, a horse to each end.
  for (const s of [-1, 1]) {
    k.beam("whim-sweep", [cx, 1.5, cz], [cx + s * 4.6, 1.5, cz + s * 3.4], 0.18);
    k.beam("whim-strut", [cx, 3.6, cz], [cx + s * 3.4, 1.55, cz + s * 2.5], 0.13);
  }
  // The drawing-ropes, from the drum to the pulleys over the shaft.
  for (const s of [-1, 1]) {
    k.beam("drawing-rope", [cx, 5 + s * 0.5, cz + s * 1.2], [shaftX, 3.7, shaftZ + s * 0.6], 0.06, "cloth", true);
    k.beam("rope-rail", [cx + 3, 3.5 + s * 0.35, cz + s * 0.9], [shaftX - 2.6, 3.4, shaftZ + s * 0.7], 0.14);
  }
  // The shed over the shaft, open at its working sides.
  k.hall(shaftX, shaftZ, 5.4, 5.6, 4, 1.9, { open: true, roof: "wood" });
  k.box("shaft-mouth", [shaftX, 0.2, shaftZ], [2.4, 0.12, 1.4], "dark");
  for (const s of [-1, 1]) {
    k.box("shaft-collar", [shaftX, 0.45, shaftZ + s * 0.85], [2.9, 0.5, 0.24]);
    k.box("shaft-collar", [shaftX + s * 1.35, 0.45, shaftZ], [0.24, 0.5, 1.5]);
    k.cylinder("ore-bucket", [shaftX + s * 0.55, 0.85, shaftZ + s * 0.3], 0.36, 0.75, "wood", 0.42, 10);
  }
  // The house of the foreman and workmen, set apart from the shaft.
  k.hall(8.2, 6, 7, 4.6, 2.7, 2, { roof: "wood", wall: "wood", door: 1.2 });
  heap(k, "waste-rock-tip", 9.4, -7.1, 2.7, 2, "stone");
  heap(k, "waste-rock-tip", -10.2, 7.2, 2.4, 1.6, "stone");
  heap(k, "won-ore", 2.6, 7.6, 1.5, 0.95, "copper");
  if (high) {
    k.chimney(10.8, 5.4, 5.3);
    scatter(k, "waste-rock", 9.4, -7.1, 2.7, "stone", 12);
    scatter(k, "waste-rock", -10.2, 7.2, 2.4, "stone", 12);
    scatter(k, "ore-lump", 2.6, 7.6, 1.5, "copper", 8);
    for (const x of [-3.4, -2.2]) {
      k.box("barrow-tray", [x, 0.62, 7.6], [0.7, 0.35, 1], "wood");
      k.cylinder("barrow-wheel", [x, 0.32, 8.3], 0.2, 0.08, "oak").rotation.z = Math.PI / 2;
      for (const s of [-1, 1]) k.beam("barrow-shaft", [x + s * 0.25, 0.5, 8.3], [x + s * 0.3, 0.6, 6.5], 0.06);
    }
    for (let i = 0; i < 5; i++) k.beam("mine-prop", [-7.6 + i * 0.24, 0.25, 6.4], [-7.6 + i * 0.24, 0.25, 9.2], 0.2);
  }
}

function oreDressing(k: ModelKit, high: boolean) {
  // The sorting shed, open to the light its pickers work by.
  k.hall(-4, -3.4, 13, 6.6, 3, 2, { open: true, roof: "wood" });
  for (const x of [-7.6, -4, -0.4]) {
    k.table(x, -3.4, 2.8, 1.3, 0.85);
    heap(k, "ore-on-the-floor", x, -5.6, 0.8, 0.5, "stone");
  }
  // Breaking floor: blocks where the ore is struck small by hand.
  for (let i = 0; i < 5; i++) {
    const x = -9.4 + i * 2.1;
    k.cylinder("breaking-block", [x, 0.4, 2.4], 0.36, 0.6, "oak", 0.36, 10);
    k.box("breaking-iron", [x, 0.76, 2.4], [0.42, 0.12, 0.42], "iron");
  }
  // Washing: three sloping sluices fed from one launder, their tails running to the settling ponds.
  k.beam("feed-launder", [3.6, 2.1, -7.4], [10.6, 1.9, -7.4], 0.34, "wood");
  for (const x of [4.2, 6.9, 9.6]) {
    k.beam("launder-trestle", [x, 0.1, -7.4], [x, 1.9, -7.4], 0.16);
    const bed = k.box("washing-sluice", [x, 0.95, -3.8], [1.1, 0.12, 6], "wood"),
      wash = k.box("sluice-water", [x, 1.04, -3.8], [0.86, 0.04, 5.9], "water");
    bed.rotation.x = wash.rotation.x = 0.17;
    for (const s of [-1, 1]) {
      k.box("sluice-board", [x + s * 0.56, 1.06, -3.8], [0.07, 0.34, 6]).rotation.x = 0.17;
      k.box("sluice-leg", [x + s * 0.4, 0.62, -6.2], [0.12, 1.1, 0.12]);
    }
    k.box("settling-pond-rim", [x, 0.19, 1.5], [2.3, 0.22, 3.4], "wood");
    k.box("settling-pond", [x, 0.29, 1.5], [2, 0.06, 3.1], "water");
  }
  heap(k, "raw-ore", -9, 6.4, 2, 1.4, "stone");
  heap(k, "dressed-ore", 4.2, 6.2, 1.4, 0.9, "copper");
  heap(k, "washed-sand", 9.4, 6.1, 1.9, 1.1, "clay");
  if (high) {
    scatter(k, "ore-lump", -9, 6.4, 2, "stone", 12);
    for (let i = 0; i < 5; i++) {
      const x = -9.4 + i * 2.1;
      k.beam("hammer-haft", [x + 0.5, 0.15, 2.7], [x + 0.4, 0.85, 2.4], 0.05, "wood", true);
      k.box("hammer-head", [x + 0.4, 0.88, 2.4], [0.26, 0.12, 0.12], "iron");
    }
    for (const x of [-7.6, -4, -0.4])
      for (const s of [-1, 1]) k.vessel("ore-tray", [x + s * 0.7, 0.91, -3.4], 0.32, 0.18, "wood");
    for (const x of [-3, -2]) k.vessel("carrying-tub", [x, 0.1, 6.4], 0.4, 0.6, "wood");
    for (const x of [4.2, 6.9, 9.6])
      for (let i = 0; i < 4; i++)
        k.box("sluice-riffle", [x, 1.06, -5.6 + i * 1.2], [0.86, 0.1, 0.06]).rotation.x = 0.17;
  }
}

function smeltingHouse(k: ModelKit, high: boolean) {
  const x = -3.4,
    z = -2.6,
    w = 15.6,
    d = 13.4;
  k.hall(x, z, w, d, 4.7, 4.2, { wall: "stone", roof: "tile", door: 2.6, windows: false });
  // The furnaces' fumes leave by a slot along the ridge over the row, and by two stacks at its ends.
  k.box("fume-louvre", [x, 9.2, z], [10.4, 1.1, 1.5], "dark");
  k.roof(x, z, 11, 2.4, 9.75, 0.7, "tile");
  for (const s of [-1, 1]) {
    k.box("furnace-stack", [x + s * 6.6, 5.2, z - 1.6], [1.5, 10.2, 1.5], "stone");
    k.box("stack-crown", [x + s * 6.6, 10.35, z - 1.6], [1.75, 0.3, 1.75], "stone");
  }
  for (const s of [-1, 1])
    for (const zz of [-3.4, 3.4]) k.box("vent-opening", [x + s * (w / 2 + 0.02), 3.2, z + zz], [0.1, 0.8, 1.5], "dark");
  // Slag tipped beside the house; ore and fluxes waiting at its door.
  heap(k, "slag-tip", 8.4, -5.2, 3.3, 2.6, "dark");
  heap(k, "slag-tip", 8.9, 1.2, 2.5, 1.7, "dark");
  heap(k, "ore-charge", -9.6, 7, 1.7, 1.1, "copper");
  heap(k, "flux", -5.9, 7.4, 1.3, 0.8, "stone");
  k.box("ingot-stack", [3.4, 0.35, 6.2], [1.9, 0.5, 0.9], "pewter");
  // The roasting stall, where the ore is burnt on wood before it is smelted.
  for (const s of [-1, 1]) k.box("roasting-wall", [8.6 + s * 1.9, 0.75, 7], [0.4, 1.3, 3.6], "stone");
  k.box("roasting-wall", [8.6, 0.75, 5.4], [3.4, 1.3, 0.4], "stone");
  k.box("roasting-bed", [8.6, 0.35, 7.1], [3.2, 0.5, 2.9], "ember");
  if (high) {
    scatter(k, "slag-lump", 8.4, -5.2, 3.3, "dark", 14);
    scatter(k, "slag-lump", 8.9, 1.2, 2.5, "dark", 9);
    // Six furnaces along the second wall, seen through the doorway.
    for (let i = 0; i < 6; i++) {
      const fx = x - 6 + i * 2.4;
      k.box("smelting-furnace", [fx, 1.2, z - 1.6], [1.2, 2.2, 1.1], "stone");
      k.box("furnace-mouth", [fx, 0.6, z - 1.03], [0.4, 0.5, 0.06], "ember");
    }
    for (let i = 0; i < 4; i++) k.box("cast-ingot", [2.75 + i * 0.44, 0.68, 6.2], [0.32, 0.16, 0.8], "pewter");
    for (const s of [-1, 1])
      for (const zz of [-4.4, 0, 4.4])
        k.box("wall-buttress", [x + s * (w / 2 + 0.25), 1.7, z + zz], [0.5, 3.4, 0.9], "stone");
    k.vessel("quenching-tub", [0.6, 0.1, 5.9], 0.55, 0.75, "wood", true);
  }
}

function charcoalBarn(k: ModelKit, high: boolean) {
  k.hall(-0.8, -1.4, 12, 7.6, 3.9, 2.8, { wall: "wood", roof: "thatch", door: 2.7, windows: false });
  // Vents under the eaves keep fresh charcoal from heating.
  for (const x of [-5.6, -3.6, 2, 4]) k.box("eaves-vent", [x, 3.3, 2.44], [1, 0.35, 0.08], "dark");
  heap(k, "charcoal-spill", 5.9, 4, 1.2, 0.7, "dark");
  heap(k, "charcoal-spill", -5.8, 4, 1, 0.55, "dark");
  if (high) {
    for (let i = 0; i < 11; i++) {
      const x = -6.5 + i * 1.14;
      if (Math.abs(x + 0.8) > 1.6) k.box("batten", [x, 1.6, 2.45], [0.08, 3, 0.06], "oak");
    }
    for (const x of [-3.6, -2.6]) {
      k.vessel("charcoal-basket", [x, 0.1, 4.2], 0.42, 0.65, "straw");
      k.cylinder("basket-load", [x, 0.72, 4.2], 0.32, 0.12, "dark");
    }
    k.beam("shovel-handle", [2.4, 0.2, 3.6], [2.4, 1.7, 2.6], 0.05, "wood", true);
    scatter(k, "charcoal-lump", 5.9, 4, 1.2, "dark", 9);
  }
}

const BUILD: Record<MiningWorksKind, (k: ModelKit, high: boolean) => void> = {
  "shaft-whim": shaftWhim,
  "ore-dressing": oreDressing,
  "smelting-house": smeltingHouse,
  "charcoal-barn": charcoalBarn
};

export function createMiningWorks(kind: MiningWorksKind, quality: MiningWorksQuality): CityStructureMeshes {
  const k = new ModelKit(`${kind}-${quality}`);
  yard(k, kind);
  BUILD[kind](k, quality === "high");
  return k.finish();
}

/** Stone masonry (m³) and sawn timber (m³) as a bill, by docs/model-viewer-materials-guide.md §3. */
function bill(stoneM3: number, timberM3: number, extra: ModelMaterialSpec["structure"] = {}) {
  return {
    stoneKg: Math.round(stoneM3 * 2200),
    limeKg: Math.round(stoneM3 * 75),
    woodM3: Math.round((stoneM3 * 0.35 + timberM3 * 0.2) * 10) / 10,
    timberM3,
    nailsKg: Math.round(timberM3 * 3),
    laborPersonDays: Math.round(stoneM3 * 22.3 + timberM3 * 8),
    ...extra
  };
}

export const MINING_WORKS_MATERIALS: Record<MiningWorksKind, ModelMaterialSpec> = {
  "shaft-whim": {
    // Whim: 16 beams of 12 m × 0.3 × 0.3 (17.3), axle, drum and sweeps (4), boarding of the cone 215 m² × 0.025 (5.4);
    // shed 30 m² (6.6), house 32 m² (8.5); 13 fathoms of shaft lining (9). Stone: the house's footing.
    structure: bill(8, 50.8, { ironKg: 180, earthworkM3: 40 }),
    furnishings: { timberM3: 1.2, toolsKg: 220, ironKg: 60 },
    structureMeta: {
      storeys: 1,
      footprintM2: MINING_WORKS["shaft-whim"].width * MINING_WORKS["shaft-whim"].depth,
      wallMaterial: "timber",
      roofKind: "conical-shingle",
      basisNote:
        "Yard area. Horse whim on a 15 m circle, shaft shed and miners' house after Agricola, Books V and VI; excludes the workings below the first 13 fathoms, ore and waste rock."
    }
  },
  "ore-dressing": {
    // Open shed 86 m² (19), launders, sluices and pond boxes (6).
    structure: bill(4, 25, { ironKg: 30, earthworkM3: 12 }),
    furnishings: { timberM3: 2, toolsKg: 180, ironKg: 160 },
    structureMeta: {
      storeys: 1,
      footprintM2: MINING_WORKS["ore-dressing"].width * MINING_WORKS["ore-dressing"].depth,
      wallMaterial: "open timber frame",
      roofKind: "gable-board",
      basisNote: "Yard area. Open sorting shed of 13 × 6.6 m, three washing sluices and settling ponds; excludes ore."
    }
  },
  "smelting-house": {
    // Walls 58 m × 0.6 × (4.7 + 0.8) × 0.85 = 163 m³, the second wall 15.4 × 0.75 × 4.4 = 51, two stacks 24, six
    // furnaces 18; roof trusses 209 m² × 0.14 = 29 m³ and the bellows frames 5.
    structure: bill(256, 34, { roofTileM2: 261, ironKg: 640 }),
    furnishings: { timberM3: 3, toolsKg: 320, ironKg: 240 },
    structureMeta: {
      storeys: 1,
      footprintM2: MINING_WORKS["smelting-house"].width * MINING_WORKS["smelting-house"].depth,
      wallMaterial: "stone",
      roofKind: "gable-tile",
      basisNote:
        "Yard area. Six furnaces on a wall 52 feet long after Agricola, Book IX, in a stone house of 15.6 × 13.4 m; excludes ore, fuel, slag and metal."
    }
  },
  "charcoal-barn": {
    // Frame 91 m² × 0.08 (7.3), boarding (3.5), trusses (12.8), doors (0.6).
    structure: bill(11, 24.2, { reedsM2: 114, ironKg: 40 }),
    furnishings: { toolsKg: 25 },
    structureMeta: {
      storeys: 1,
      footprintM2: MINING_WORKS["charcoal-barn"].width * MINING_WORKS["charcoal-barn"].depth,
      wallMaterial: "timber",
      roofKind: "gable-thatch",
      basisNote: "Yard area. Boarded barn of 12 × 7.6 m on a stone footing with cart doors; excludes charcoal."
    }
  }
};
