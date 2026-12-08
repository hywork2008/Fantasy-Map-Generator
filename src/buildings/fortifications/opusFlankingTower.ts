import * as THREE from "three";
import type { BuildingAppearanceProfile } from "@/buildings/appearance/types";
import type { Author } from "@/buildings/authors";
import { ModelKit, type Surface } from "@/buildings/medieval/modelKit";
import {
  addCurtainWing,
  block,
  CURTAIN_FIELD,
  CURTAIN_TOWN,
  ladder,
  loop,
  merlonSpans,
  plinth,
  type Range,
  WALK
} from "./opusWallKit";
import { townWallRoofPalette } from "./townWallRoof";
import type { TownWallModel } from "./townWalls";

/**
 * Late-medieval flanking tower for a town curtain, designed before gun-ports:
 * a rectangular, open-gorge tower that projects well beyond the curtain so that
 * loops in its side faces sweep the foot of the wall, and a machicolated,
 * roofed fighting platform drops missiles on attackers at the tower's own foot.
 *
 * Metres. +Z is the field, −Z the town. The curtain walk is 8 m, as CE's stone curtain.
 */
export const FLANKING_TOWER_AUTHOR: Author = "Claude Opus 5.5";

/** Half length of the curtain shown on each side of the tower axis. */
const WING = 9;
const HALF_W = 3.5;
/** Field face of the tower: it stands 5.5 m proud of the curtain. */
export const TOWER_FRONT = 6.5;
const INNER_HALF_W = 2.1;
const INNER_FRONT = 4.9;
/** Top of the masonry shaft and level of the fighting platform. */
const PLATFORM = 12;
const CORBEL_BASE = 11;
const CORBEL_TIER = 0.4;
const CORBEL_REACH = [0.35, 0.6, 0.85] as const;
/** Open slot between the shaft face and the inner face of the corbelled parapet. */
export const MACHICOLATION_GAP = 0.35;
const PARAPET_T = 0.5;
const OUTSET = MACHICOLATION_GAP + PARAPET_T;
const PARAPET_BASE = CORBEL_BASE + CORBEL_TIER * CORBEL_REACH.length;
const BREAST = 13.3;
export const TOWER_EAVE = 14.9;
const ROOF_RISE = 4.4;
const OVERHANG = 0.3;
/** Wall-walk door through each side wall of the tower. */
const DOOR_Z: readonly [number, number] = [-0.55, 0.45];
const DOOR_TOP = 10.3;

/** Timber floor on joists, leaving a ladder hatch. */
function addFloor(kit: ModelKit, top: number, hatchX: Range, hatchZ: Range) {
  const x: Range = [-INNER_HALF_W, INNER_HALF_W];
  const z: Range = [CURTAIN_TOWN, INNER_FRONT];
  const y: Range = [top - 0.08, top];
  block(kit, "floor-boards", [x[0], hatchX[0]], y, z, "wood");
  block(kit, "floor-boards", [hatchX[1], x[1]], y, z, "wood");
  block(kit, "floor-boards", hatchX, y, [z[0], hatchZ[0]], "wood");
  block(kit, "floor-boards", hatchX, y, [hatchZ[1], z[1]], "wood");
  for (const jz of [-0.6, 0.6, 1.8, 3.0, 4.6]) {
    if (jz > hatchZ[0] - 0.15 && jz < hatchZ[1] + 0.15) continue;
    block(kit, "floor-joist", [-HALF_W + 0.6, HALF_W - 0.6], [top - 0.36, top - 0.08], [jz - 0.12, jz + 0.12], "oak");
  }
  // Trimmer carrying the cut joists at the hatch.
  block(
    kit,
    "floor-joist",
    [-HALF_W + 0.6, HALF_W - 0.6],
    [top - 0.36, top - 0.08],
    [hatchZ[0] - 0.24, hatchZ[0]],
    "oak"
  );
}

function addLadder(kit: ModelKit, x: number, bottom: number, top: number) {
  ladder(kit, x, bottom, top, INNER_FRONT - 0.85, INNER_FRONT - 0.15);
}

/** Corbel in three stepped courses under the machicolated parapet. */
function addCorbel(kit: ModelKit, face: "front" | "east" | "west" | "east-corner" | "west-corner", along: number) {
  for (const [k, reach] of CORBEL_REACH.entries()) {
    const y: Range = [CORBEL_BASE + k * CORBEL_TIER, CORBEL_BASE + (k + 1) * CORBEL_TIER];
    if (face === "front")
      block(kit, "corbel", [along - 0.25, along + 0.25], y, [TOWER_FRONT - 0.15, TOWER_FRONT + reach]);
    else if (face === "east") block(kit, "corbel", [HALF_W - 0.15, HALF_W + reach], y, [along - 0.25, along + 0.25]);
    else if (face === "west") block(kit, "corbel", [-HALF_W - reach, -HALF_W + 0.15], y, [along - 0.25, along + 0.25]);
    else {
      const x: Range = face === "east-corner" ? [HALF_W - 0.5, HALF_W + reach] : [-HALF_W - reach, -HALF_W + 0.5];
      block(kit, "corbel", x, y, [TOWER_FRONT - 0.5, TOWER_FRONT + reach]);
    }
  }
}

/** Crenel shutter hung from the merlon head and propped outward. */
function addShutter(kit: ModelKit, face: "front" | "east" | "west", from: number, to: number) {
  const height = 1.15;
  const tilt = 0.35;
  const width = to - from - 0.08;
  const mid = (from + to) / 2;
  const hingeY = TOWER_EAVE - 0.05;
  const drop = (height / 2) * Math.cos(tilt);
  const swing = (height / 2) * Math.sin(tilt);
  if (face === "front") {
    const mesh = kit.box(
      "crenel-shutter",
      [mid, hingeY - drop, TOWER_FRONT + OUTSET + 0.05 + swing],
      [width, height, 0.06]
    );
    mesh.rotation.x = -tilt;
  } else {
    const sign = face === "east" ? 1 : -1;
    const mesh = kit.box(
      "crenel-shutter",
      [sign * (HALF_W + OUTSET + 0.05 + swing), hingeY - drop, mid],
      [0.06, height, width]
    );
    mesh.rotation.z = sign * tilt;
  }
}

function addTower(kit: ModelKit) {
  // Field wall and the two flank walls, pierced by the wall-walk doors.
  block(kit, "tower-front-wall", [-HALF_W, HALF_W], [0, PLATFORM], [INNER_FRONT, TOWER_FRONT]);
  for (const sign of [-1, 1]) {
    const x: Range = sign > 0 ? [INNER_HALF_W, HALF_W] : [-HALF_W, -INNER_HALF_W];
    block(kit, "tower-flank-wall", x, [0, PLATFORM], [CURTAIN_TOWN, DOOR_Z[0]]);
    block(kit, "tower-flank-wall", x, [0, PLATFORM], [DOOR_Z[1], INNER_FRONT]);
    block(kit, "tower-flank-wall", x, [0, WALK], DOOR_Z);
    block(kit, "tower-flank-wall", x, [DOOR_TOP, PLATFORM], DOOR_Z);
    block(
      kit,
      "door-lintel",
      [x[0] - 0.02, x[1] + 0.02],
      [DOOR_TOP - 0.05, DOOR_TOP + 0.25],
      [DOOR_Z[0] - 0.2, DOOR_Z[1] + 0.2]
    );
    // The flank plinth stops at the curtain plinth.
    const outer = sign * HALF_W;
    const toe = sign * (HALF_W + 0.5);
    plinth(
      kit,
      "z",
      sign > 0
        ? [
            [outer, 0],
            [toe, 0],
            [outer, 1.6]
          ]
        : [
            [outer, 0],
            [outer, 1.6],
            [toe, 0]
          ],
      CURTAIN_FIELD + 0.5,
      TOWER_FRONT
    );
    block(
      kit,
      "string-course",
      sign > 0 ? [HALF_W, HALF_W + 0.12] : [-HALF_W - 0.12, -HALF_W],
      [WALK - 0.3, WALK - 0.15],
      [CURTAIN_FIELD, TOWER_FRONT]
    );
  }
  plinth(
    kit,
    "x",
    [
      [TOWER_FRONT, 0],
      [TOWER_FRONT + 0.5, 0],
      [TOWER_FRONT, 1.6]
    ],
    -HALF_W - 0.5,
    HALF_W + 0.5
  );
  block(
    kit,
    "string-course",
    [-HALF_W - 0.12, HALF_W + 0.12],
    [WALK - 0.3, WALK - 0.15],
    [TOWER_FRONT, TOWER_FRONT + 0.12]
  );

  // Flanking loops look along the curtain's field face; front loops cover the approach.
  for (const sign of [-1, 1]) {
    const normal = sign > 0 ? "x+" : "x-";
    for (const z of [2.1, 4.3]) loop(kit, "flanking-loop", [sign * HALF_W, 2.9, z], normal);
    for (const z of [2.1, 4.3]) loop(kit, "flanking-loop", [sign * HALF_W, 5.9, z], normal);
    loop(kit, "flanking-loop", [sign * HALF_W, 9.8, 3.2], normal);
  }
  for (const [x, y] of [
    [0, 2.9],
    [-1.4, 5.9],
    [1.4, 5.9],
    [0, 9.8]
  ] as const)
    loop(kit, "field-loop", [x, y, TOWER_FRONT], "z+");

  // Open gorge below the walk: the lower storeys have no wall toward the town.
  addFloor(kit, 3.8, [0.9, 2.0], [3.4, INNER_FRONT]);
  addFloor(kit, WALK, [-2.0, -0.9], [3.4, INNER_FRONT]);
  addFloor(kit, PLATFORM, [0.9, 2.0], [3.4, INNER_FRONT]);
  addLadder(kit, 1.45, 0, 3.8 + 1);
  addLadder(kit, -1.45, 3.8, WALK + 1);
  addLadder(kit, 1.45, WALK, PLATFORM + 1);
  addGorgeFrame(kit, [-INNER_HALF_W, INNER_HALF_W], WALK, PLATFORM);

  // Machicolations: corbels carry the parapet clear of the shaft on the three field faces.
  for (const x of [-2.6, -1.3, 0, 1.3, 2.6]) addCorbel(kit, "front", x);
  addCorbel(kit, "east-corner", 0);
  addCorbel(kit, "west-corner", 0);
  for (const z of [5.2, 3.9, 2.6, 1.3, 0, -0.75]) {
    addCorbel(kit, "east", z);
    addCorbel(kit, "west", z);
  }
  // Behind the curtain the slot would only open onto the town's own walk; it is decked over.
  for (const sign of [-1, 1]) {
    const slot: Range = sign > 0 ? [HALF_W, HALF_W + MACHICOLATION_GAP] : [-HALF_W - MACHICOLATION_GAP, -HALF_W];
    block(kit, "slot-cover", slot, [PLATFORM - 0.2, PARAPET_BASE], [CURTAIN_TOWN, CURTAIN_FIELD]);
  }

  const outerFront = TOWER_FRONT + OUTSET;
  const outerX = HALF_W + OUTSET;
  block(kit, "machicolated-parapet", [-outerX, outerX], [PARAPET_BASE, BREAST], [outerFront - PARAPET_T, outerFront]);
  for (const sign of [-1, 1]) {
    const x: Range = sign > 0 ? [outerX - PARAPET_T, outerX] : [-outerX, -outerX + PARAPET_T];
    block(kit, "machicolated-parapet", x, [PARAPET_BASE, BREAST], [CURTAIN_TOWN, outerFront - PARAPET_T]);
  }
  const front = merlonSpans(-outerX, outerX, 1.1, 0.8);
  for (const [a, b] of front) {
    block(kit, "tower-merlon", [a, b], [BREAST, TOWER_EAVE], [outerFront - PARAPET_T, outerFront]);
  }
  for (let i = 0; i + 1 < front.length; i++) addShutter(kit, "front", front[i][1], front[i + 1][0]);
  const flank = merlonSpans(CURTAIN_TOWN, outerFront - PARAPET_T, 1.1, 0.8);
  for (const sign of [-1, 1]) {
    const x: Range = sign > 0 ? [outerX - PARAPET_T, outerX] : [-outerX, -outerX + PARAPET_T];
    // The platform is fought from the crenels and the slot, so the merlons are solid.
    for (const [a, b] of flank) block(kit, "tower-merlon", x, [BREAST, TOWER_EAVE], [a, b]);
    for (let i = 0; i + 1 < flank.length; i++)
      addShutter(kit, sign > 0 ? "east" : "west", flank[i][1], flank[i + 1][0]);
  }
  // Timber-framed town side of the fighting platform, under the roof.
  addGorgeFrame(kit, [-outerX + PARAPET_T, outerX - PARAPET_T], PLATFORM, TOWER_EAVE);

  // Hipped pyramid roof bearing on the merlon heads and the timber back wall.
  const roofX = outerX + OVERHANG;
  const roofZ0 = CURTAIN_TOWN - OVERHANG;
  const roofZ1 = outerFront + OVERHANG;
  const cone = new THREE.ConeGeometry(Math.SQRT2, ROOF_RISE, 4, 1, false);
  cone.rotateY(Math.PI / 4);
  cone.scale(roofX, 1, (roofZ1 - roofZ0) / 2);
  cone.translate(0, TOWER_EAVE + ROOF_RISE / 2, (roofZ0 + roofZ1) / 2);
  kit.add("tower-roof", cone, "tile");
  block(
    kit,
    "wall-plate",
    [-outerX, outerX],
    [TOWER_EAVE - 0.18, TOWER_EAVE],
    [CURTAIN_TOWN, CURTAIN_TOWN + 0.2],
    "oak"
  );
  kit.cylinder("roof-finial", [0, TOWER_EAVE + ROOF_RISE + 0.3, (roofZ0 + roofZ1) / 2], 0.05, 0.8, "iron", 0.05, 8);
  kit.sphere("roof-finial", [0, TOWER_EAVE + ROOF_RISE + 0.72, (roofZ0 + roofZ1) / 2], [0.12, 0.12, 0.12], "iron");
}

/** Close-studded timber wall with plaster infill on the town face of a storey. */
function addGorgeFrame(kit: ModelKit, x: Range, bottom: number, top: number) {
  const z: Range = [CURTAIN_TOWN, CURTAIN_TOWN + 0.2];
  block(kit, "gorge-infill", x, [bottom, top], [z[0] + 0.05, z[1] - 0.05], "plaster");
  block(kit, "gorge-sill", x, [bottom, bottom + 0.2], [z[0] - 0.02, z[1]], "oak");
  block(kit, "gorge-head", x, [top - 0.2, top], [z[0] - 0.02, z[1]], "oak");
  const bays = Math.max(2, Math.round((x[1] - x[0]) / 1.1));
  for (let i = 0; i <= bays; i++) {
    const px = x[0] + 0.1 + ((x[1] - x[0] - 0.2) * i) / bays;
    block(kit, "gorge-post", [px - 0.1, px + 0.1], [bottom + 0.2, top - 0.2], [z[0] - 0.02, z[1]], "oak");
  }
  const mid = (bottom + top) / 2;
  block(kit, "gorge-rail", x, [mid - 0.08, mid + 0.08], [z[0] - 0.03, z[0] + 0.05], "oak");
}

export function createFlankingTower(profile: BuildingAppearanceProfile = "legacy") {
  const colors: Partial<Record<Surface, number>> = {};
  if (profile !== "legacy") colors.tile = townWallRoofPalette(profile)[1];
  const kit = new ModelKit("town-flanking-tower", colors);
  addCurtainWing(kit, -WING, -HALF_W);
  addCurtainWing(kit, HALF_W, WING);
  addTower(kit);
  return kit.finish();
}

export const FLANKING_TOWER: TownWallModel = {
  id: "town-flanking-tower",
  task: "W05",
  name: "Machicolated flanking tower",
  part: "Tower",
  author: FLANKING_TOWER_AUTHOR,
  period: "Late medieval Europe · c. 1300–1450, before gun-ports",
  scope:
    "BV study in metres; not placed in CE. +Z faces the field, −Z the town. Curtain wings are cut through a longer circuit at 8 m walk height, as CE's stone curtain.",
  size: [18.2, 9.3, 20.2],
  note: "A rectangular mural tower standing 5.5 m proud of the curtain so that cross-shaped loops in its flanks sweep the foot of the wall on both sides, with further loops covering the approach. Three-course stone corbels carry the parapet 0.85 m clear of the shaft: the open slot between them is a continuous machicolation for dropping stones on attackers who reach the tower base. The crenels have hinged timber shutters, and a hipped tiled roof covers the platform. The gorge is open to the town below the wall-walk, so a captured tower gives the enemy no cover; above it a timber-framed wall closes the chamber the wall-walk passes through. Ladders link the floors through hatches. Proportions are interpretive, not a survey of one tower.",
  sources: [
    { title: "Wikipedia · Machicolation", url: "https://en.wikipedia.org/wiki/Machicolation" },
    { title: "Wikipedia · Battlement", url: "https://en.wikipedia.org/wiki/Battlement" },
    { title: "Wikipedia (de) · Schalenturm (open-gorge tower)", url: "https://de.wikipedia.org/wiki/Schalenturm" }
  ],
  create: profile => createFlankingTower(profile)
};
