import * as THREE from "three";
import type { BuildingAppearanceProfile } from "@/buildings/appearance/types";
import type { Author } from "@/buildings/authors";
import { ModelKit } from "@/buildings/medieval/modelKit";
import { createEarlyFieldCannonModel } from "@/buildings/siege/earlyFieldCannon";
import {
  addCurtainWing,
  block,
  CURTAIN_FIELD,
  CURTAIN_TOWN,
  ladder,
  merlonSpans,
  planPrism,
  plinth,
  type Range,
  WALK
} from "./opusWallKit";
import type { TownWallModel } from "./townWalls";

/**
 * Early-gunpowder D-shaped tower for a town curtain: a semicircular field face
 * that deflects stone and iron shot and leaves no corner for miners, on a solid
 * base behind a battered talus. Two vaulted casemates carry gunports, the lowest
 * pair firing along the curtain; an open gun platform tops the tower.
 *
 * Metres. +Z is the field, −Z the town. The curtain walk is 8 m, as CE's stone curtain.
 */
export const ARTILLERY_TOWER_AUTHOR: Author = "Claude Opus 5.5";

/** Outer radius of the field face and the z of its centre. */
export const DRUM_RADIUS = 5.5;
export const DRUM_CENTRE = 2.5;
const INNER = 2.4;
const WING = 11;
/** Solid masonry below the lower casemate, against mining. */
const SOLID_TOP = 1.8;
const TALUS_TOP = 2.4;
const TALUS_OUT = 1;
const VAULT = 7.6;
const UPPER_TOP = 11.2;
export const GUN_PLATFORM = 11.6;
const PARAPET_T = 1.6;
const SILL = GUN_PLATFORM + 0.7;
const PARAPET_TOP = 13.4;
/** Gun embrasures in the platform parapet, as angles from the tower axis. */
const EMBRASURES = [-50, 0, 50].map(degrees => (degrees * Math.PI) / 180);
const THROAT = 0.4;
const MOUTH = 0.9;
/** Archers' parapet: corbels from just below the platform carry it clear of the drum. */
export const MACHICOLATION_GAP = 0.35;
const ARCHER_PARAPET_T = 0.5;
const CORBEL_TIER = 0.4;
const CORBEL_REACH = [0.35, 0.6, 0.85] as const;
const CORBEL_BASE = GUN_PLATFORM - 1;
const PARAPET_BASE = CORBEL_BASE + CORBEL_TIER * CORBEL_REACH.length;
const BREAST = GUN_PLATFORM + 1.4;
export const MERLON_TOP = BREAST + 1.6;
const DOOR_Z: Range = [-0.55, 0.45];
const DOOR_TOP = 10.3;
/** Ground door from the town into the lower casemate. */
const GROUND_DOOR_TOP = 4;
/** Ladder hatches: through the vault on the west, through the platform on the east. */
const HATCH_Z: Range = [0.2, 1.2];
const ARC_STEPS = 32;

type Point = readonly [number, number];

/** Plan point on the drum at angle `phi` from the +Z axis, positive toward +X. */
const onDrum = (radius: number, phi: number): Point => [radius * Math.sin(phi), DRUM_CENTRE + radius * Math.cos(phi)];

function arc(radius: number, from: number, to: number): Point[] {
  const steps = Math.max(2, Math.ceil((ARC_STEPS * Math.abs(to - from)) / Math.PI));
  return Array.from({ length: steps + 1 }, (_, i) => onDrum(radius, from + ((to - from) * i) / steps));
}

/** The whole D in plan, closed straight across at `back`. */
function dOutline(radius: number, back: number): Point[] {
  return [[radius, back], ...arc(radius, Math.PI / 2, -Math.PI / 2), [-radius, back]];
}

/** The masonry ring of a storey, cut straight across at `cut` so the town side can be built in blocks. */
function horseshoe(cut: number): Point[] {
  return [
    [DRUM_RADIUS, cut],
    ...arc(DRUM_RADIUS, Math.PI / 2, -Math.PI / 2),
    [-DRUM_RADIUS, cut],
    [-INNER, cut],
    ...arc(INNER, -Math.PI / 2, Math.PI / 2),
    [INNER, cut]
  ];
}

const hatch = (x0: number, x1: number): Point[] => [
  [x0, HATCH_Z[0]],
  [x1, HATCH_Z[0]],
  [x1, HATCH_Z[1]],
  [x0, HATCH_Z[1]]
];

/** Keyhole gunport on the drum: a round gun hole under a sighting slit. */
function gunport(kit: ModelKit, name: string, phi: number, y: number) {
  const [x, z] = onDrum(DRUM_RADIUS + 0.01, phi);
  const slit = kit.box(name, [x, y + 0.55, z], [0.12, 0.8, 0.1], "dark");
  slit.rotation.y = phi;
  const hole = kit.cylinder(name, [x, y, z], 0.22, 0.1, "dark", 0.22, 12);
  hole.rotation.order = "YXZ";
  hole.rotation.set(Math.PI / 2, phi, 0);
}

/** Cross-shaped arrow loop on the drum, for a garrison of archers and crossbowmen. */
function arrowLoop(kit: ModelKit, name: string, phi: number, y: number) {
  const [x, z] = onDrum(DRUM_RADIUS + 0.01, phi);
  kit.box(name, [x, y, z], [0.14, 1.6, 0.1], "dark").rotation.y = phi;
  kit.box(name, [x, y, z], [0.64, 0.14, 0.1], "dark").rotation.y = phi;
}

/** Cross-shaped arrow loop on a straight flank, shooting along the curtain face. */
function flankLoop(kit: ModelKit, sign: number, z: number, y: number) {
  const x = sign * (DRUM_RADIUS + 0.01);
  kit.box("flanking-loop", [x, y, z], [0.1, 1.6, 0.14], "dark");
  kit.box("flanking-loop", [x, y, z], [0.1, 0.14, 0.64], "dark");
}

/** Keyhole gunport on a straight flank, firing along the curtain face. */
function flankGunport(kit: ModelKit, sign: number, z: number, y: number) {
  const x = sign * (DRUM_RADIUS + 0.01);
  kit.box("flanking-gunport", [x, y + 0.55, z], [0.1, 0.8, 0.12], "dark");
  const hole = kit.cylinder("flanking-gunport", [x, y, z], 0.22, 0.1, "dark", 0.22, 12);
  hole.rotation.z = Math.PI / 2;
}

function addTalus(kit: ModelKit) {
  const r = DRUM_RADIUS;
  const profile = [
    new THREE.Vector2(r - 0.3, 0),
    new THREE.Vector2(r + TALUS_OUT, 0),
    new THREE.Vector2(r, TALUS_TOP),
    new THREE.Vector2(r - 0.3, TALUS_TOP),
    new THREE.Vector2(r - 0.3, 0)
  ];
  const talus = new THREE.LatheGeometry(profile, ARC_STEPS, -Math.PI / 2, Math.PI);
  talus.translate(0, 0, DRUM_CENTRE);
  kit.add("battered-talus", talus, "stone");
  for (const sign of [-1, 1]) {
    const outer = sign * r;
    const toe = sign * (r + TALUS_OUT);
    const inner = sign * (r - 0.3);
    const section: [number, number][] = [
      [inner, 0],
      [toe, 0],
      [outer, TALUS_TOP],
      [inner, TALUS_TOP]
    ];
    plinth(kit, "z", sign > 0 ? section : section.reverse(), CURTAIN_FIELD, DRUM_CENTRE);
  }
  // Rounded cordon marking the top of the talus.
  const cordon = new THREE.TorusGeometry(r, 0.16, 8, ARC_STEPS, Math.PI);
  cordon.rotateX(Math.PI / 2);
  cordon.translate(0, TALUS_TOP + 0.05, DRUM_CENTRE);
  kit.add("cordon", cordon, "stone");
  for (const sign of [-1, 1])
    kit.beam(
      "cordon",
      [sign * r, TALUS_TOP + 0.05, CURTAIN_FIELD],
      [sign * r, TALUS_TOP + 0.05, DRUM_CENTRE],
      0.32,
      "stone",
      true
    );
}

function addShaft(kit: ModelKit, defence: TowerDefence) {
  const r = DRUM_RADIUS;
  planPrism(kit, "solid-base", dOutline(r, CURTAIN_TOWN), [], 0, SOLID_TOP);

  // Lower casemate: the ring, and a town wall with the ground door.
  const backFace = CURTAIN_TOWN + 0.8;
  planPrism(kit, "drum-wall", horseshoe(backFace), [], SOLID_TOP, VAULT);
  block(kit, "gorge-wall", [-r, -0.6], [SOLID_TOP, VAULT], [CURTAIN_TOWN, backFace]);
  block(kit, "gorge-wall", [0.6, r], [SOLID_TOP, VAULT], [CURTAIN_TOWN, backFace]);
  block(kit, "gorge-wall", [-0.6, 0.6], [GROUND_DOOR_TOP, VAULT], [CURTAIN_TOWN, backFace]);
  block(
    kit,
    "door-lintel",
    [-0.8, 0.8],
    [GROUND_DOOR_TOP - 0.05, GROUND_DOOR_TOP + 0.25],
    [CURTAIN_TOWN - 0.02, backFace]
  );
  for (const step of [1, 2, 3])
    block(kit, "town-steps", [-0.7, 0.7], [0, SOLID_TOP * (step / 3)], [CURTAIN_TOWN - 0.4 * (4 - step), CURTAIN_TOWN]);
  planPrism(kit, "casemate-vault", dOutline(r, CURTAIN_TOWN), [hatch(-2, -1)], VAULT, WALK);

  // Upper casemate at walk level, with the wall-walk passing through both flanks.
  planPrism(kit, "drum-wall", horseshoe(DOOR_Z[1]), [], WALK, UPPER_TOP);
  for (const sign of [-1, 1]) {
    const x: Range = sign > 0 ? [INNER, r] : [-r, -INNER];
    block(kit, "drum-wall", x, [WALK, UPPER_TOP], [CURTAIN_TOWN, DOOR_Z[0]]);
    block(kit, "drum-wall", x, [DOOR_TOP, UPPER_TOP], DOOR_Z);
    block(
      kit,
      "door-lintel",
      [x[0] - 0.02, x[1] + 0.02],
      [DOOR_TOP - 0.05, DOOR_TOP + 0.25],
      [DOOR_Z[0] - 0.2, DOOR_Z[1] + 0.2]
    );
  }
  block(kit, "gorge-wall", [-INNER, INNER], [WALK, UPPER_TOP], [CURTAIN_TOWN, backFace]);
  planPrism(kit, "gun-platform", dOutline(r, CURTAIN_TOWN), [hatch(1, 2)], UPPER_TOP, GUN_PLATFORM);

  // Smoke vents through the town wall of each casemate.
  if (defence === "guns")
    for (const [x, y] of [
      [-2, 6.6],
      [2, 6.6],
      [-1.2, 10.4],
      [1.2, 10.4]
    ] as const)
      block(
        kit,
        "smoke-vent",
        [x - 0.3, x + 0.3],
        [y - 0.25, y + 0.25],
        [CURTAIN_TOWN - 0.02, CURTAIN_TOWN + 0.04],
        "dark"
      );

  ladder(kit, -1.5, SOLID_TOP, WALK + 1, HATCH_Z[1] + 0.4, (HATCH_Z[0] + HATCH_Z[1]) / 2);
  ladder(kit, 1.5, WALK, GUN_PLATFORM + 1, HATCH_Z[1] + 0.6, (HATCH_Z[0] + HATCH_Z[1]) / 2);
}

const degrees = (value: number) => (value * Math.PI) / 180;

function addGunports(kit: ModelKit) {
  for (const phi of [-75, -38, 0, 38, 75]) gunport(kit, "gunport", degrees(phi), 3.4);
  for (const phi of [-58, -20, 20, 58]) gunport(kit, "gunport", degrees(phi), 9.3);
  // The straight flanks between the curtain and the drum sweep the foot of the curtain.
  for (const sign of [-1, 1]) flankGunport(kit, sign, (CURTAIN_FIELD + DRUM_CENTRE) / 2, 3.4);
}

/** The same openings as the gunports, cut as arrow loops for a tower without guns. */
function addArrowLoops(kit: ModelKit) {
  for (const phi of [-75, -38, 0, 38, 75]) arrowLoop(kit, "arrow-loop", degrees(phi), 3.9);
  for (const phi of [-58, -20, 20, 58]) arrowLoop(kit, "arrow-loop", degrees(phi), 9.6);
  for (const sign of [-1, 1]) flankLoop(kit, sign, (CURTAIN_FIELD + DRUM_CENTRE) / 2, 3.9);
}

function addParapet(kit: ModelKit) {
  const outer = DRUM_RADIUS;
  const inner = DRUM_RADIUS - PARAPET_T;
  const band = (from: number, to: number, fromIn: number, toIn: number) => [
    ...arc(outer, from, to),
    ...arc(inner, toIn, fromIn)
  ];
  planPrism(kit, "parapet-sill", band(-Math.PI / 2, Math.PI / 2, -Math.PI / 2, Math.PI / 2), [], GUN_PLATFORM, SILL);
  // Embrasures are narrow at the throat and splay toward the field.
  const edges = [-Math.PI / 2, ...EMBRASURES, Math.PI / 2];
  for (let i = 0; i + 1 < edges.length; i++) {
    const [a, b] = [edges[i], edges[i + 1]];
    const startOut = i === 0 ? a : a + MOUTH / outer;
    const startIn = i === 0 ? a : a + THROAT / inner;
    const endOut = i + 2 === edges.length ? b : b - MOUTH / outer;
    const endIn = i + 2 === edges.length ? b : b - THROAT / inner;
    planPrism(kit, "parapet-merlon", band(startOut, endOut, startIn, endIn), [], SILL, PARAPET_TOP);
  }
  for (const sign of [-1, 1]) {
    const x: Range = sign > 0 ? [inner, outer] : [-outer, -inner];
    block(kit, "parapet-merlon", x, [GUN_PLATFORM, PARAPET_TOP], [CURTAIN_TOWN, DRUM_CENTRE]);
  }
  block(kit, "town-parapet", [-inner, inner], [GUN_PLATFORM, GUN_PLATFORM + 1], [CURTAIN_TOWN, CURTAIN_TOWN + 0.3]);
}

/**
 * Machicolated, crenellated parapet for archers: stepped corbels carry the parapet
 * clear of the drum, leaving a continuous slot for shooting and dropping stones
 * straight down onto attackers at the foot of the tower.
 */
function addMachicolations(kit: ModelKit) {
  const r = DRUM_RADIUS;
  const inner = r + MACHICOLATION_GAP;
  const outer = inner + ARCHER_PARAPET_T;
  // Corbels round the drum, then along the straight flanks back to the town side.
  const corbelCount = 14;
  for (let i = 0; i < corbelCount; i++) {
    const phi = -Math.PI / 2 + (Math.PI * (i + 0.5)) / corbelCount;
    for (const [k, reach] of CORBEL_REACH.entries()) {
      const [x, z] = onDrum(r + (reach - 0.15) / 2, phi);
      const y = CORBEL_BASE + (k + 0.5) * CORBEL_TIER;
      kit.box("corbel", [x, y, z], [0.5, CORBEL_TIER, reach + 0.15], "stone").rotation.y = phi;
    }
  }
  for (const sign of [-1, 1])
    for (const z of [1.9, 0.6, -0.7])
      for (const [k, reach] of CORBEL_REACH.entries()) {
        const x: Range = sign > 0 ? [r - 0.15, r + reach] : [-r - reach, -r + 0.15];
        block(
          kit,
          "corbel",
          x,
          [CORBEL_BASE + k * CORBEL_TIER, CORBEL_BASE + (k + 1) * CORBEL_TIER],
          [z - 0.25, z + 0.25]
        );
      }
  // Behind the curtain the slot would only open onto the town's own walk; it is decked over.
  for (const sign of [-1, 1]) {
    const slot: Range = sign > 0 ? [r, inner] : [-inner, -r];
    block(kit, "slot-cover", slot, [GUN_PLATFORM - 0.2, PARAPET_BASE], [CURTAIN_TOWN, CURTAIN_FIELD]);
  }

  const band = (from: number, to: number) => [...arc(outer, from, to), ...arc(inner, to, from)];
  planPrism(kit, "machicolated-parapet", band(-Math.PI / 2, Math.PI / 2), [], PARAPET_BASE, BREAST);
  for (const sign of [-1, 1]) {
    const x: Range = sign > 0 ? [inner, outer] : [-outer, -inner];
    block(kit, "machicolated-parapet", x, [PARAPET_BASE, BREAST], [CURTAIN_TOWN, DRUM_CENTRE]);
  }
  // Merlons are laid out by arc length on the outer face. Archers on the open top shoot
  // through the crenels and the slot, so the merlons are solid.
  const length = Math.PI * outer;
  for (const [a, b] of merlonSpans(0, length, 1.1, 0.8)) {
    const from = -Math.PI / 2 + a / outer;
    const to = -Math.PI / 2 + b / outer;
    planPrism(kit, "tower-merlon", band(from, to), [], BREAST, MERLON_TOP);
  }
  for (const sign of [-1, 1]) {
    const x: Range = sign > 0 ? [inner, outer] : [-outer, -inner];
    for (const [a, b] of merlonSpans(CURTAIN_TOWN, DRUM_CENTRE - 0.8, 1.1, 0.8))
      block(kit, "tower-merlon", x, [BREAST, MERLON_TOP], [a, b]);
  }
  block(kit, "town-parapet", [-r, r], [GUN_PLATFORM, GUN_PLATFORM + 1], [CURTAIN_TOWN, CURTAIN_TOWN + 0.3]);
}

/** A field gun on the platform, run out to the axial embrasure. */
function addGun(kit: ModelKit) {
  const gun = createEarlyFieldCannonModel();
  gun.group.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(gun.group);
  const muzzleAt = DRUM_CENTRE + DRUM_RADIUS - PARAPET_T - 0.1;
  // The gun's muzzle faces +X; turned a quarter right it faces the field (+Z).
  kit.attach(gun, [(bounds.min.z + bounds.max.z) / 2, GUN_PLATFORM - bounds.min.y, muzzleAt - bounds.max.x]);
  gun.group.rotation.y = -Math.PI / 2;
}

/** Who holds the tower: gunners on an open gun platform, or archers behind machicolations. */
export type TowerDefence = "guns" | "archers";

export function createArtilleryTower(
  _profile: BuildingAppearanceProfile = "legacy",
  defence: TowerDefence = "guns",
  wings = true
) {
  const kit = new ModelKit("town-artillery-tower");
  if (wings) {
    addCurtainWing(kit, -WING, -DRUM_RADIUS);
    addCurtainWing(kit, DRUM_RADIUS, WING);
  }
  addTalus(kit);
  addShaft(kit, defence);
  if (defence === "guns") {
    addGunports(kit);
    addParapet(kit);
    addGun(kit);
  } else {
    addArrowLoops(kit);
    addMachicolations(kit);
  }
  return kit.finish();
}

/**
 * The archers' tower without curtain wings, as CE strings it along a late-medieval circuit.
 * Same frame as the study: the curtain centre line on z = 0, the drum toward +Z, the walk at 8 m.
 */
export function createDrumTowerPart() {
  return createArtilleryTower("legacy", "archers", false);
}

export const ARTILLERY_TOWER: TownWallModel = {
  id: "town-artillery-tower",
  task: "W06",
  name: "D-shaped drum tower",
  part: "Tower",
  author: ARTILLERY_TOWER_AUTHOR,
  period: "Late medieval Europe · archers c. 1250–1450, guns c. 1420–1530",
  scope:
    "BV study in metres. CE strings the archers' form, without its curtain wings and scaled to the tower footprint, along stone curtains of late-medieval towns. +Z faces the field, −Z the town. Curtain wings are cut through a longer circuit at 8 m walk height, as CE's stone curtain. Defence chooses gunners or archers; the gunners' piece is the Codex early field cannon, reused unchanged.",
  size: [22.1, 11.3, 14.7],
  note: "A D-shaped tower projecting 7 m beyond the curtain. The semicircular field face has no flat wall to take a square blow from trebuchet stones or gunshot, and no corner for miners to work at; its 3.1 m masonry stands on a solid base behind a battered talus with a rounded cordon. The wall-walk passes through the upper of two vaulted chambers. With guns, the chambers are casemates with keyhole gunports and smoke vents, the lower ports in the short straight flanks firing along the foot of the curtain, and an open gun platform stands behind a 1.6 m parapet with three splayed embrasures. With archers, the same openings are cross-shaped arrow loops, and stepped corbels carry a crenellated parapet 0.85 m clear of the drum: the open slot between them is a continuous machicolation for shooting and dropping stones onto attackers at the tower's foot. Ladders reach each level through hatches, and the lower chamber has its own door and steps from the town. Proportions are interpretive, not a survey of one tower.",
  sources: [
    { title: "Wikipedia · Fortified tower", url: "https://en.wikipedia.org/wiki/Fortified_tower" },
    { title: "Wikipedia · Gunport", url: "https://en.wikipedia.org/wiki/Gunport" },
    { title: "Wikipedia · Machicolation", url: "https://en.wikipedia.org/wiki/Machicolation" },
    { title: "Wikipedia · Artillery fort", url: "https://en.wikipedia.org/wiki/Artillery_fort" }
  ],
  create: profile => createArtilleryTower(profile),
  viewLabel: "Defence",
  baseView: "Gunners · gun platform",
  views: [{ name: "Archers · machicolations", create: profile => createArtilleryTower(profile, "archers") }]
};
