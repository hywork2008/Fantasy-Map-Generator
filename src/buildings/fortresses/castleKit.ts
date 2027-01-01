import * as THREE from "three";
import type { Author } from "@/buildings/authors";
import { ModelKit, type Surface } from "@/buildings/medieval/modelKit";
import { STAIR_RISER_METERS } from "@/city-editor/generators/roadGrading";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";

/** The AI model that made the castle kit and its samples (C5, 2026-11-27). */
export const CASTLE_KIT_AUTHOR: Author = "Claude Opus 5.5";

/**
 * Parametric castle parts and their assembly (docs/plan/ce-meshless-castle-overhaul.md §7, C5). Every part is sized
 * by its arguments, so one kit draws a castle of any plan: the meshless CE castle (C6) and the viewer's samples.
 *
 * Parts that meet simply overlap: a curtain runs into a tower, a range stands against a curtain, a tower stands on a
 * bastion's corner. Seen from outside they read as one built mass, so no part is cut to fit another.
 *
 * Coordinates are metres on the ground plane, `[x, z]`, Y up.
 */
export type KitPoint = readonly [number, number];

export type KitMaterial = "stone" | "timber";
export interface KitWall {
  /** Centre line; `closed` joins its last point to its first. */
  line: readonly KitPoint[];
  closed: boolean;
  thicknessMeters: number;
  heightMeters: number;
  material: KitMaterial;
  /** Ground under its foot above the assembly's (an elevated inner ward). */
  baseMeters?: number;
  /** Foundation skirt depth extending downward below `y = 0` so walls never float on slopes (Phase F3). */
  skirtMeters?: number;
  /**
   * The skirt's depth under each stretch, `line[i]` to `line[i + 1]`, where the ground falls away more on some sides
   * than others (design doc 1 §4.3); a stretch without one takes `skirtMeters`.
   */
  segmentSkirtMeters?: readonly number[];
  /**
   * Where another wall's walk joins this one from outside (a town wall meeting the castle's curtain): the parapet and
   * merlons are left out over `widthMeters` centred on `at`, so the two walks run into each other.
   */
  walkOpenings?: readonly KitWalkOpening[];
  /** The side it faces away from, where that is not the castle's own middle (a hill castle's wards). */
  inside?: KitPoint;
  /** A Japanese castle's low earth bank in place of its dry-stone rampart. */
  bank?: boolean;
  /** A board fence along its head in place of a plastered wall. */
  boards?: boolean;
}
export interface KitWalkOpening {
  at: KitPoint;
  widthMeters: number;
}
export interface KitTower {
  kind: "drum" | "square" | "gun" | "watch";
  at: KitPoint;
  /** Radius, or half the side of a square tower. */
  radiusMeters: number;
  heightMeters: number;
  /** Ground under its foot above the assembly's (a tower on a motte). */
  baseMeters?: number;
  /** Foundation skirt depth extending downward below `y = 0` so towers never float on slopes (Phase F3). */
  skirtMeters?: number;
  /** The Blender-built part that draws it whole where parts can load. */
  modelPart?: string;
}
export interface KitBastion {
  /** Tip, right shoulder, right flank, left flank, left shoulder (`createBastionPolygon`); the gorge closes the flanks. */
  outline: readonly KitPoint[];
  heightMeters: number;
  /** Ground under its foot above the assembly's, and the masonry below it, where the castle stands on a slope. */
  baseMeters?: number;
  skirtMeters?: number;
}
export interface KitBuilding {
  kind: "keep" | "hall" | "chapel" | "barracks" | "service" | "residence" | "timber-keep";
  /** A rectangle: its first side runs along the building's length. */
  outline: readonly KitPoint[];
  heightMeters: number;
  roof: "gable" | "lean-to" | "battlements" | "timber-deck" | "well";
  /** For a lean-to: the side its roof rises to (the curtain it stands against). */
  highSide?: KitPoint;
  /** Ground under its foot above the assembly's (a keep on a motte). */
  baseMeters?: number;
  /** Fort interior facility catalog ID for Phase F5 drop-in replacement (Phase F4). */
  fortFacilityId?: string;
  /** The Blender-built part that draws it where parts can load (`fortFacilityManifest.json`): a town castle's. */
  modelPart?: string;
  /** Foundation skirt depth extending below `y = 0` (Phase F4, Design Doc 2 §4.2 & §5). */
  skirtMeters?: number;
  /** Optional fallback hex color strings for body and roof (Phase F4, Design Doc 2 §5). */
  bodyColor?: string;
  roofColor?: string;
}
export interface KitGate {
  at: KitPoint;
  /** Direction of the wall at the gate (radians in the ground plane). */
  wallAngle: number;
  widthMeters: number;
  /** A low door in the wall alone, with no gatehouse over it. */
  postern?: boolean;
  /** The wall's height and thickness there. */
  wallHeightMeters: number;
  wallThicknessMeters: number;
  material: KitMaterial;
  /** Ground under its foot above the assembly's (an elevated inner ward gate). */
  baseMeters?: number;
  /** Foundation skirt depth extending downward below `y = 0` (Phase F3). */
  skirtMeters?: number;
  /** The way its front looks (unit), where that is not away from the castle's inside. */
  front?: KitPoint;
  /** A Japanese castle's light outer gate, with no turret over it. */
  light?: boolean;
  /** The Blender-built part that draws a light gate, in place of the tiled one. */
  modelPart?: string;
}
/** The walled court inside a Japanese castle's gate: its walls, and its gates with the castle's own first. */
export interface KitGateCourt {
  walls: KitWall[];
  gates: KitGate[];
  /** A point in the court, which its walls face. */
  centre: KitPoint;
}
export interface KitOutwork {
  kind: "barbican" | "ravelin";
  /** Closed outline of the forecourt's walls (centre line). */
  outline: readonly KitPoint[];
  /** Openings on its walls: the inner (at the castle gate) first, then the outer. */
  passages: readonly KitPoint[];
  widthMeters: number;
  /** Ground under its foot relative to the castle assembly origin (Phase F3). */
  baseMeters?: number;
  /** Foundation skirt depth below its foot (Phase F3). */
  skirtMeters?: number;
}
export interface KitMotte {
  center: KitPoint;
  baseRadiusMeters: number;
  summitRadiusMeters: number;
  heightMeters: number;
}
/** A bridge or ramp from `from` (at `fromMeters`) up/across to `to` (at `toMeters`). */
export interface KitBridge {
  from: KitPoint;
  fromMeters: number;
  to: KitPoint;
  toMeters: number;
  widthMeters: number;
  material?: KitMaterial;
  /**
   * Structural variant: ramp (default), tall Corvin-style viaduct, stone arch bridge, drawbridge (Phase F3), or a
   * flight of steps too steep for a ramp (an inner ward's way up, `FortInnerRamp`).
   */
  kind?: "ramp" | "viaduct" | "stone-arch" | "drawbridge" | "stair";
  /** Foundation elevation of viaduct/abutment piers below `y = 0` of assembly (Phase F3). */
  pierFloorMeters?: number;
}
export interface CastleKitInput {
  id: string;
  /** The tradition its walls, towers and gates are built in, where parts can load: `shiro` is a Japanese castle's. */
  works?: "shiro";
  /** Drawn where parts can load; the kit's own solids leave it out. */
  gateCourt?: KitGateCourt;
  /** A point inside the castle: battlements face away from it. */
  inside: KitPoint;
  walls: KitWall[];
  towers: KitTower[];
  bastions: KitBastion[];
  buildings: KitBuilding[];
  gates: KitGate[];
  /**
   * Outworks before the gate: a barbican (a walled forecourt) or a ravelin's covered way (an earthen one). Its walls
   * close the forecourt but for its two passages, the inner one at the castle's gate and the outer one where the road
   * comes in, so the road runs through it.
   */
  outworks: KitOutwork[];
  /** The mound as a solid: left out where the ground itself is raised (CE's earthworks). */
  motte?: KitMotte;
  bridges?: KitBridge[];
}

const STONE: Surface = "stone";
const MERLON = { width: 0.9, height: 0.8, pitch: 1.8, depth: 0.45 };
const PARAPET_HEIGHT = 1.1;
const BASTION_PARAPET = { height: 1.2, thickness: 2.4 };

/** The castle of `input` from the kit's parts. */
export function createCastleAssembly(input: CastleKitInput): CityStructureMeshes {
  const kit = new ModelKit(`castle-${input.id}`, { earth: 0x8a7a58 });
  if (input.motte) motte(kit, input.motte);
  for (const bastion of input.bastions) raised(kit, bastion.baseMeters, () => bastionPart(kit, bastion));
  for (const outwork of input.outworks) raised(kit, outwork.baseMeters, () => outworkPart(kit, outwork));
  for (const wall of input.walls) raised(kit, wall.baseMeters, () => wallPart(kit, wall, input.inside, input.gates));
  for (const gate of input.gates) raised(kit, gate.baseMeters, () => gatePart(kit, gate));
  for (const tower of input.towers) raised(kit, tower.baseMeters, () => towerPart(kit, tower));
  for (const building of input.buildings) raised(kit, building.baseMeters, () => buildingPart(kit, building));
  for (const bridge of input.bridges ?? []) bridgePart(kit, bridge);
  return kit.finish();
}

/** One part alone, centred on the origin, for the viewer. */
export function createCastlePart(input: Partial<CastleKitInput> & { id: string }): CityStructureMeshes {
  return createCastleAssembly({
    inside: [0, 0],
    walls: [],
    towers: [],
    bastions: [],
    buildings: [],
    gates: [],
    outworks: [],
    ...input
  });
}

/** Lifts what `draw` adds by `base` metres. */
function raised(kit: ModelKit, base: number | undefined, draw: () => void) {
  const first = kit.pickables.length;
  draw();
  if (base) for (const mesh of kit.pickables.slice(first)) mesh.position.y += base;
}

const surfaceOf = (material: KitMaterial): Surface => (material === "timber" ? "oak" : STONE);

/** A box from `a` to `b` on the ground, `width` across, standing from `base` to `base + height`. */
function strip(
  kit: ModelKit,
  name: string,
  a: KitPoint,
  b: KitPoint,
  width: number,
  base: number,
  height: number,
  surface: Surface,
  extend = 0
) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (length < 1e-3) return undefined;
  const mesh = kit.box(
    name,
    [(a[0] + b[0]) / 2, base + height / 2, (a[1] + b[1]) / 2],
    [length + extend, height, width],
    surface
  );
  mesh.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
  return mesh;
}

/** Merlons along a line, set `offset` to one side of it (positive: left of a→b). */
function merlons(kit: ModelKit, a: KitPoint, b: KitPoint, offset: number, top: number, surface: Surface) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (length < MERLON.pitch) return;
  const ux = (b[0] - a[0]) / length,
    uz = (b[1] - a[1]) / length,
    count = Math.floor(length / MERLON.pitch),
    angle = -Math.atan2(uz, ux);
  for (let i = 0; i < count; i++) {
    const s = (i + 0.5) * (length / count),
      mesh = kit.box(
        "merlon",
        [a[0] + ux * s - uz * offset, top + MERLON.height / 2, a[1] + uz * s + ux * offset],
        [MERLON.width, MERLON.height, MERLON.depth],
        surface
      );
    mesh.rotation.y = angle;
  }
}

/**
 * The stretches of [s0, s1] along a→(ux, uz) that keep their parapet: the wall's walk openings near this line are cut
 * out of it. An opening counts when it lies within the wall's thickness of the line, up to half its width past an end
 * (an opening at a corner opens both stretches that meet there).
 */
export function parapetRuns(
  s0: number,
  s1: number,
  a: KitPoint,
  ux: number,
  uz: number,
  length: number,
  wall: Pick<KitWall, "thicknessMeters" | "walkOpenings">
): [number, number][] {
  const gaps = (wall.walkOpenings ?? [])
    .map(o => {
      const dx = o.at[0] - a[0],
        dz = o.at[1] - a[1],
        s = dx * ux + dz * uz,
        half = o.widthMeters / 2;
      return { s, half, off: Math.abs(-dx * uz + dz * ux) };
    })
    .filter(({ s, half, off }) => off < wall.thicknessMeters && s > -half && s < length + half)
    .map(({ s, half }): [number, number] => [s - half, s + half])
    .sort((p, q) => p[0] - q[0]);
  const runs: [number, number][] = [];
  let from = s0;
  for (const [g0, g1] of gaps) {
    if (g1 <= from) continue;
    if (g0 >= s1) break;
    if (g0 - from >= 0.2) runs.push([from, g0]);
    from = Math.max(from, g1);
  }
  if (s1 - from >= 0.2) runs.push([from, s1]);
  return runs;
}

function wallPart(kit: ModelKit, wall: KitWall, inside: KitPoint, gates: KitGate[]) {
  const surface = surfaceOf(wall.material),
    n = wall.line.length,
    last = wall.closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = wall.line[i],
      b = wall.line[(i + 1) % n],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 1e-3) continue;
    const ux = (b[0] - a[0]) / length,
      uz = (b[1] - a[1]) / length,
      // Left of a→b is outward when the castle's inside lies to the right.
      leftOut = -uz * (inside[0] - a[0]) + ux * (inside[1] - a[1]) < 0 ? 1 : -1;
    const skirt = wall.segmentSkirtMeters?.[i] ?? wall.skirtMeters;
    if (skirt && skirt > 0) {
      strip(
        kit,
        "curtain-skirt",
        a,
        b,
        wall.thicknessMeters + 0.9,
        -skirt,
        skirt + 0.1,
        STONE,
        wall.thicknessMeters + 0.8
      );
    }
    // A gate on this stretch leaves its passage open; the gate part spans it.
    const cuts = gates
      .map(g => ({ g, s: (g.at[0] - a[0]) * ux + (g.at[1] - a[1]) * uz }))
      .filter(
        ({ g, s }) =>
          Math.abs((g.baseMeters ?? 0) - (wall.baseMeters ?? 0)) < 0.5 &&
          s > 0 &&
          s < length &&
          Math.abs(-(g.at[0] - a[0]) * uz + (g.at[1] - a[1]) * ux) < wall.thicknessMeters
      )
      .sort((p, q) => p.s - q.s);
    let from = 0;
    const pieces: [number, number][] = [];
    for (const { g, s } of cuts) {
      // Every stretch runs on half a thickness: a gatehouse's piers hide that, a postern's doorway must stay clear of it.
      const half = g.widthMeters / 2 + (g.postern ? wall.thicknessMeters / 2 : 0);
      pieces.push([from, s - half]);
      from = s + half;
    }
    pieces.push([from, length]);
    for (const [s0, s1] of pieces) {
      if (s1 - s0 < 0.2) continue;
      const p: KitPoint = [a[0] + ux * s0, a[1] + uz * s0],
        q: KitPoint = [a[0] + ux * s1, a[1] + uz * s1];
      // Each stretch runs half the wall's thickness past its ends, so corners close without mitring.
      strip(kit, "curtain", p, q, wall.thicknessMeters, 0, wall.heightMeters, surface, wall.thicknessMeters);
      if (wall.material === "timber") {
        // A palisade's pointed stakes along its top.
        merlons(kit, p, q, 0, wall.heightMeters, surface);
        continue;
      }
      const edge = (wall.thicknessMeters / 2 - MERLON.depth / 2) * leftOut;
      for (const [t0, t1] of parapetRuns(s0, s1, a, ux, uz, length, wall)) {
        const pp: KitPoint = [a[0] + ux * t0, a[1] + uz * t0],
          qq: KitPoint = [a[0] + ux * t1, a[1] + uz * t1];
        strip(
          kit,
          "parapet",
          [pp[0] - uz * edge, pp[1] + ux * edge],
          [qq[0] - uz * edge, qq[1] + ux * edge],
          MERLON.depth,
          wall.heightMeters,
          PARAPET_HEIGHT - MERLON.height,
          surface
        );
        merlons(kit, pp, qq, edge, wall.heightMeters + PARAPET_HEIGHT - MERLON.height, surface);
      }
    }
  }
}

/** A gate tower over the passage: piers either side and the room over the arch, a storey above the wall. */
function gatePart(kit: ModelKit, gate: KitGate) {
  if (gate.postern) return posternPart(kit, gate);
  const surface = surfaceOf(gate.material),
    depth = gate.wallThicknessMeters + 3,
    pier = 2.2,
    height = gate.wallHeightMeters + (gate.material === "timber" ? 2 : 4),
    clearance = Math.min(4.2, gate.wallHeightMeters - 1),
    ux = Math.cos(gate.wallAngle),
    uz = Math.sin(gate.wallAngle),
    angle = -gate.wallAngle;
  for (const side of [-1, 1]) {
    const s = side * (gate.widthMeters / 2 + pier / 2),
      mesh = kit.box(
        "gate-pier",
        [gate.at[0] + ux * s, height / 2, gate.at[1] + uz * s],
        [pier, height, depth],
        surface
      );
    mesh.rotation.y = angle;
    if (gate.skirtMeters && gate.skirtMeters > 0) {
      const skirtMesh = kit.box(
        "gate-skirt",
        [gate.at[0] + ux * s, -gate.skirtMeters / 2, gate.at[1] + uz * s],
        [pier + 0.5, gate.skirtMeters + 0.1, depth + 0.5],
        STONE
      );
      skirtMesh.rotation.y = angle;
    }
  }
  const over = kit.box(
    "gate-chamber",
    [gate.at[0], (clearance + height) / 2, gate.at[1]],
    [gate.widthMeters + 0.1, height - clearance, depth],
    surface
  );
  over.rotation.y = angle;
  if (gate.material !== "timber")
    for (const side of [-1, 1]) {
      const o = (side * depth) / 2,
        p: KitPoint = [gate.at[0] - uz * o, gate.at[1] + ux * o],
        half = gate.widthMeters / 2 + pier;
      merlons(kit, [p[0] - ux * half, p[1] - uz * half], [p[0] + ux * half, p[1] + uz * half], 0, height, surface);
    }
}

const POSTERN_DOOR_METERS = 2.4;
/** A postern: the wall closed again over a low doorway, its door set in the thickness, the parapet running on above. */
function posternPart(kit: ModelKit, gate: KitGate) {
  const surface = surfaceOf(gate.material),
    ux = Math.cos(gate.wallAngle),
    uz = Math.sin(gate.wallAngle),
    end = (s: number): KitPoint => [gate.at[0] + ux * s, gate.at[1] + uz * s],
    a = end(-gate.widthMeters / 2),
    b = end(gate.widthMeters / 2),
    // The parapet left out over the doorway and the stretches' ends beside it.
    open = (gate.widthMeters + gate.wallThicknessMeters) / 2,
    p = end(-open),
    q = end(open),
    rise = gate.wallHeightMeters - POSTERN_DOOR_METERS;
  strip(kit, "postern-wall", a, b, gate.wallThicknessMeters, POSTERN_DOOR_METERS, rise, surface);
  strip(kit, "postern-door", a, b, 0.2, 0, POSTERN_DOOR_METERS, "oak");
  for (const side of [-1, 1]) {
    const o = (side * (gate.wallThicknessMeters - MERLON.depth)) / 2;
    merlons(kit, [p[0] - uz * o, p[1] + ux * o], [q[0] - uz * o, q[1] + ux * o], 0, gate.wallHeightMeters, surface);
  }
}

function towerPart(kit: ModelKit, tower: KitTower) {
  const [x, z] = tower.at,
    r = tower.radiusMeters,
    h = tower.heightMeters,
    skirt = tower.skirtMeters ?? 0;
  if (skirt > 0) {
    if (tower.kind === "square") {
      kit.box("tower-skirt", [x, -skirt / 2, z], [r * 2.15, skirt + 0.1, r * 2.15], STONE);
    } else if (tower.kind === "watch") {
      kit.box("tower-skirt", [x, -skirt / 2, z], [r * 1.7, skirt + 0.1, r * 1.7], STONE);
    } else {
      kit.cylinder("tower-skirt", [x, -skirt / 2, z], r * 1.18, skirt + 0.1, STONE, r * 1.07, 24);
    }
  }
  switch (tower.kind) {
    case "watch": {
      // Four posts, a fighting platform with its breastwork and a pent roof.
      for (const [dx, dz] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1]
      ])
        kit.beam("watch-post", [x + dx * r * 0.7, 0, z + dz * r * 0.7], [x + dx * r * 0.6, h, z + dz * r * 0.6], 0.35);
      kit.box("watch-platform", [x, h - 2.2, z], [r * 1.6, 0.2, r * 1.6], "oak");
      for (const [dx, dz, w, d] of [
        [0, -1, 1.6, 0.12],
        [0, 1, 1.6, 0.12],
        [-1, 0, 0.12, 1.6],
        [1, 0, 0.12, 1.6]
      ] as const)
        kit.box("watch-breastwork", [x + dx * r * 0.8, h - 1.6, z + dz * r * 0.8], [r * w, 1.1, r * d], "wood");
      kit.cylinder("watch-roof", [x, h + 0.6, z], r * 1.05, 1.3, "thatch", 0.05, 4).rotation.y = Math.PI / 4;
      return;
    }
    case "square": {
      kit.box("square-tower", [x, h / 2, z], [r * 2, h, r * 2], STONE);
      for (const [a, b] of squareEdges(x, z, r)) merlons(kit, a, b, 0, h, STONE);
      return;
    }
    case "gun": {
      // A rondel: squat, battered, its guns behind splayed embrasures, its low parapet open above.
      kit.cylinder("gun-tower", [x, h / 2, z], r * 1.08, h, STONE, r, 28);
      kit.cylinder("gun-tower-parapet", [x, h + 0.6, z], r, 1.2, STONE, r, 28);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 + Math.PI / 6,
          mesh = kit.box(
            "gun-embrasure",
            [x + Math.cos(a) * r * 1.03, h * 0.55, z + Math.sin(a) * r * 1.03],
            [0.5, 0.7, 1.1],
            "dark"
          );
        mesh.rotation.y = -a;
      }
      return;
    }
    default: {
      // A drum tower, slightly battered, with its battlements round the top.
      kit.cylinder("drum-tower", [x, h / 2, z], r * 1.06, h, STONE, r, 24);
      const count = Math.max(6, Math.round((Math.PI * 2 * r) / MERLON.pitch));
      for (let i = 0; i < count; i++) {
        const a = (i * Math.PI * 2) / count,
          mesh = kit.box(
            "merlon",
            [x + Math.cos(a) * (r - MERLON.depth / 2), h + MERLON.height / 2, z + Math.sin(a) * (r - MERLON.depth / 2)],
            [MERLON.depth, MERLON.height, MERLON.width],
            STONE
          );
        mesh.rotation.y = -a;
      }
    }
  }
}

function squareEdges(x: number, z: number, r: number): [KitPoint, KitPoint][] {
  const c: KitPoint[] = [
    [x - r, z - r],
    [x + r, z - r],
    [x + r, z + r],
    [x - r, z + r]
  ];
  return c.map((p, i) => [p, c[(i + 1) % 4]]);
}

/** The polygon as a prism from `base` up `height`. */
function prism(
  kit: ModelKit,
  name: string,
  outline: readonly KitPoint[],
  base: number,
  height: number,
  surface: Surface
) {
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  geometry.rotateX(-Math.PI / 2);
  const mesh = kit.add(name, geometry, surface);
  mesh.position.y = base;
  return mesh;
}

/**
 * A bastion: its stone-faced rampart up to the terreplein, an earthen parapet along its faces and flanks (the gorge
 * stays open to the court), and a gun on each flank.
 */
function bastionPart(kit: ModelKit, bastion: KitBastion) {
  const o = bastion.outline,
    h = bastion.heightMeters;
  prism(kit, "bastion-rampart", o, -(bastion.skirtMeters ?? 0), h - 0.2 + (bastion.skirtMeters ?? 0), STONE);
  prism(kit, "bastion-terreplein", o, h - 0.2, 0.2, "earth");
  const centre: KitPoint = [o.reduce((n, p) => n + p[0], 0) / o.length, o.reduce((n, p) => n + p[1], 0) / o.length];
  // Faces and flanks: every side but the gorge (right flank to left flank).
  for (let i = 0; i < o.length; i++) {
    if (o.length === 5 && i === 2) continue;
    const a = o[i],
      b = o[(i + 1) % o.length],
      inset = (p: KitPoint): KitPoint => {
        const d = Math.hypot(centre[0] - p[0], centre[1] - p[1]) || 1,
          t = Math.min(0.45, BASTION_PARAPET.thickness / 2 / d);
        return [p[0] + (centre[0] - p[0]) * t, p[1] + (centre[1] - p[1]) * t];
      };
    strip(kit, "bastion-parapet", inset(a), inset(b), BASTION_PARAPET.thickness, h, BASTION_PARAPET.height, "earth");
  }
  if (o.length === 5)
    for (const [flankEnd, shoulder] of [
      [o[2], o[1]],
      [o[3], o[4]]
    ] as const) {
      const at: KitPoint = [(flankEnd[0] + shoulder[0]) / 2, (flankEnd[1] + shoulder[1]) / 2],
        aim = Math.atan2(at[1] - centre[1], at[0] - centre[0]),
        gun = kit.cylinder(
          "bastion-gun",
          [at[0] - Math.cos(aim) * 2, h + 0.9, at[1] - Math.sin(aim) * 2],
          0.22,
          2.6,
          "iron",
          0.16,
          10
        );
      gun.rotation.z = Math.PI / 2;
      gun.rotation.y = -aim;
    }
}

/** A barbican's stone walls, or a ravelin's earthen rampart, round an open forecourt the road runs through. */
const OUTWORK = {
  barbican: { thickness: 1.4, height: 6, material: "stone" as const },
  ravelin: { thickness: 3, height: 3.5, material: "stone" as const }
};
/** An outwork's wall and its passages as gates; only a barbican's outer passage (the second) has a gate tower. */
export function outworkWorks(outwork: KitOutwork): { wall: KitWall; gates: KitGate[]; centre: KitPoint } {
  const style = OUTWORK[outwork.kind],
    o = outwork.outline,
    // Each passage opens across the side of the outline it stands on.
    gates: KitGate[] = outwork.passages.map(at => {
      let best = 0,
        bestD = Infinity;
      for (let i = 0; i < o.length; i++) {
        const a = o[i],
          b = o[(i + 1) % o.length],
          dx = b[0] - a[0],
          dz = b[1] - a[1],
          t = Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))),
          d = Math.hypot(a[0] + dx * t - at[0], a[1] + dz * t - at[1]);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      const a = o[best],
        b = o[(best + 1) % o.length];
      return {
        at,
        wallAngle: Math.atan2(b[1] - a[1], b[0] - a[0]),
        widthMeters: outwork.widthMeters,
        wallHeightMeters: style.height,
        wallThicknessMeters: style.thickness,
        material: style.material,
        ...(outwork.skirtMeters ? { skirtMeters: outwork.skirtMeters } : {})
      };
    });
  const centre: KitPoint = [o.reduce((n, p) => n + p[0], 0) / o.length, o.reduce((n, p) => n + p[1], 0) / o.length];
  return {
    wall: {
      line: o,
      closed: true,
      thicknessMeters: style.thickness,
      heightMeters: style.height,
      material: style.material,
      ...(outwork.skirtMeters ? { skirtMeters: outwork.skirtMeters } : {})
    },
    gates,
    centre
  };
}

function outworkPart(kit: ModelKit, outwork: KitOutwork) {
  const { wall, gates, centre } = outworkWorks(outwork);
  wallPart(kit, wall, centre, gates);
  // The barbican's outer gate is a gate tower of its own; the inner passage is the castle's gate behind it.
  if (outwork.kind === "barbican" && gates[1]) gatePart(kit, gates[1]);
}

/** A rectangle's centre, length (along its first side), depth and direction. */
export function frame(outline: readonly KitPoint[]) {
  const [p0, p1, , p3] = outline,
    length = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]),
    depth = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]),
    centre: KitPoint = [
      outline.reduce((n, p) => n + p[0], 0) / outline.length,
      outline.reduce((n, p) => n + p[1], 0) / outline.length
    ];
  return { centre, length, depth, angle: Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) };
}

const WALL_SURFACE: Record<KitBuilding["kind"], Surface> = {
  keep: STONE,
  "timber-keep": "oak",
  hall: STONE,
  chapel: STONE,
  residence: "plaster",
  barracks: "plaster",
  service: "plaster"
};

const FORT_BODY_SURFACE: Readonly<Record<string, Surface>> = {
  "#8e887e": "pewter",
  "#9c9284": STONE,
  "#7a654d": "earth",
  "#aba496": "plaster",
  "#7f7b74": "pewter"
};

const FORT_ROOF_SURFACE: Readonly<Record<string, Surface>> = {
  "#7d4a3a": "tile",
  "#4e5861": "iron",
  "#6e4c36": "oak",
  "#767067": "pewter"
};

function buildingPart(kit: ModelKit, building: KitBuilding) {
  if (building.outline.length !== 4) {
    prism(kit, "castle-building", building.outline, 0, building.heightMeters, WALL_SURFACE[building.kind]);
    return;
  }
  const { centre, length, depth, angle } = frame(building.outline),
    h = building.heightMeters,
    wall = building.bodyColor
      ? (FORT_BODY_SURFACE[building.bodyColor] ?? WALL_SURFACE[building.kind])
      : WALL_SURFACE[building.kind],
    roofSurface = building.roofColor ? (FORT_ROOF_SURFACE[building.roofColor] ?? "tile") : "tile",
    ux = Math.cos(angle),
    uz = Math.sin(angle);
  const corner = (sx: number, sz: number): KitPoint => [
    centre[0] + (ux * sx * length) / 2 - (uz * sz * depth) / 2,
    centre[1] + (uz * sx * length) / 2 + (ux * sz * depth) / 2
  ];
  if (building.skirtMeters && building.skirtMeters > 0) {
    kit.box(
      "fort-skirt",
      [centre[0], -building.skirtMeters / 2, centre[1]],
      [length + 0.3, building.skirtMeters + 0.1, depth + 0.3],
      "pewter"
    ).rotation.y = -angle;
  }
  if (building.roof === "well") {
    const curbW = Math.min(length, 2.8);
    const curbD = Math.min(depth, 2.8);
    kit.box("well-curb", [centre[0], 0.55, centre[1]], [curbW, 1.1, curbD], wall).rotation.y = -angle;
    const postH = Math.max(1.2, h - 1.3 - 0.9);
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1]
    ] as const) {
      const px = centre[0] + ux * sx * (curbW * 0.42) - uz * sz * (curbD * 0.42);
      const pz = centre[1] + uz * sx * (curbW * 0.42) + ux * sz * (curbD * 0.42);
      kit.box("well-post", [px, 1.0 + postH / 2, pz], [0.22, postH, 0.22], "oak").rotation.y = -angle;
    }
    kit.cylinder(
      "well-roof",
      [centre[0], h - 0.65, centre[1]],
      Math.min(length, depth) * 0.45,
      1.3,
      roofSurface,
      0.05,
      4
    ).rotation.y = -angle + Math.PI / 4;
    return;
  }
  kit.box(`castle-${building.kind}`, [centre[0], h / 2, centre[1]], [length, h, depth], wall).rotation.y = -angle;
  if (building.fortFacilityId) {
    const doorH = Math.min(2.6, Math.max(1.8, h * 0.55));
    const doorW = Math.min(2.2, Math.max(1.0, length * 0.28));
    kit.box(
      "fort-door",
      [centre[0] - uz * (depth / 2 + 0.02), doorH / 2, centre[1] + ux * (depth / 2 + 0.02)],
      [doorW, doorH, 0.14],
      "dark"
    ).rotation.y = -angle;
  }
  switch (building.roof) {
    case "battlements": {
      const c = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      for (let i = 0; i < 4; i++) merlons(kit, c[i], c[(i + 1) % 4], 0, h, wall);
      // Corner turrets rise a storey over a great tower's battlements.
      if (building.kind === "keep")
        for (const p of c) kit.box("keep-turret", [p[0], h + 1.5, p[1]], [2.6, 3, 2.6], wall).rotation.y = -angle;
      return;
    }
    case "timber-deck": {
      kit.box("timber-deck", [centre[0], h + 0.1, centre[1]], [length + 0.8, 0.2, depth + 0.8], "oak").rotation.y =
        -angle;
      kit.cylinder(
        "timber-keep-roof",
        [centre[0], h + 1.6, centre[1]],
        Math.hypot(length, depth) / 2,
        3,
        "thatch",
        0.05,
        4
      ).rotation.y = -angle + Math.PI / 4;
      return;
    }
    case "lean-to": {
      // Rises to the curtain it stands against.
      const high = building.highSide,
        towards = high === undefined ? 1 : -uz * (high[0] - centre[0]) + ux * (high[1] - centre[1]) > 0 ? 1 : -1,
        rise = Math.min(3, depth * 0.45),
        geometry = new THREE.BufferGeometry(),
        lo = -towards * (depth / 2 + 0.3),
        hi = towards * (depth / 2);
      const l = length / 2 + 0.3;
      geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(
          [-l, h, lo, l, h, lo, l, h + rise, hi, -l, h, lo, l, h + rise, hi, -l, h + rise, hi],
          3
        )
      );
      geometry.computeVertexNormals();
      const roof = kit.add("lean-to-roof", geometry, roofSurface);
      roof.position.set(centre[0], 0, centre[1]);
      roof.rotation.y = -angle;
      // Gable ends under the slope.
      for (const side of [-1, 1]) {
        const tri = new THREE.BufferGeometry();
        tri.setAttribute(
          "position",
          new THREE.Float32BufferAttribute(
            [(side * length) / 2, h, lo, (side * length) / 2, h + rise, hi, (side * length) / 2, h, hi],
            3
          )
        );
        tri.computeVertexNormals();
        const end = kit.add("lean-to-end", tri, wall);
        end.position.set(centre[0], 0, centre[1]);
        end.rotation.y = -angle;
      }
      return;
    }
    default: {
      const rise = Math.min(depth * 0.55, 7),
        geometry = new THREE.BufferGeometry(),
        l = length / 2 + 0.3,
        d = depth / 2 + 0.3;
      geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(
          [
            // two slopes
            -l,
            h,
            -d,
            l,
            h,
            -d,
            l,
            h + rise,
            0,
            -l,
            h,
            -d,
            l,
            h + rise,
            0,
            -l,
            h + rise,
            0,
            -l,
            h + rise,
            0,
            l,
            h + rise,
            0,
            l,
            h,
            d,
            -l,
            h + rise,
            0,
            l,
            h,
            d,
            -l,
            h,
            d,
            // gables
            -length / 2,
            h,
            -depth / 2,
            -length / 2,
            h + rise,
            0,
            -length / 2,
            h,
            depth / 2,
            length / 2,
            h,
            -depth / 2,
            length / 2,
            h + rise,
            0,
            length / 2,
            h,
            depth / 2
          ],
          3
        )
      );
      geometry.computeVertexNormals();
      const roof = kit.add("gable-roof", geometry, roofSurface);
      roof.position.set(centre[0], 0, centre[1]);
      roof.rotation.y = -angle;
      if (building.kind === "chapel") {
        // A bell-cote over the west gable, plus a slender ridge spire for fallback chapel massing.
        const west = corner(-1, 0);
        kit.box("bell-cote", [west[0], h + rise + 1.2, west[1]], [1.2, 2.4, 1.6], STONE).rotation.y = -angle;
        if (building.fortFacilityId) {
          kit.cylinder(
            "chapel-spire",
            [centre[0], h + rise + 2.0, centre[1]],
            0.9,
            4.0,
            roofSurface,
            0.08,
            4
          ).rotation.y = -angle + Math.PI / 4;
        }
      }
    }
  }
}

/** A motte: the mound, its summit palisade and a timber tower. */
function motte(kit: ModelKit, m: KitMotte) {
  const [x, z] = m.center;
  kit.cylinder(
    "motte-mound",
    [x, m.heightMeters / 2, z],
    m.baseRadiusMeters,
    m.heightMeters,
    "earth",
    m.summitRadiusMeters,
    32
  );
  const posts = Math.max(12, Math.round((Math.PI * 2 * m.summitRadiusMeters) / 0.6));
  for (let i = 0; i < posts; i++) {
    const a = (i * Math.PI * 2) / posts;
    kit.cylinder(
      "motte-palisade",
      [
        x + Math.cos(a) * m.summitRadiusMeters * 0.95,
        m.heightMeters + 1.5,
        z + Math.sin(a) * m.summitRadiusMeters * 0.95
      ],
      0.16,
      3,
      "oak",
      0.06,
      6
    );
  }
}

const BRIDGE = { deck: 0.3, rail: 1, post: 0.25, pitch: 3 };

/** A timber bridge: its sloping deck, a rail on each side, and trestle posts down to the ground at its foot's level. */
function bridgePart(kit: ModelKit, b: KitBridge) {
  const dx = b.to[0] - b.from[0],
    dz = b.to[1] - b.from[1],
    run = Math.hypot(dx, dz);
  if (run < 0.5) return;
  const rise = b.toMeters - b.fromMeters,
    length = Math.hypot(run, rise),
    yaw = -Math.atan2(dz, dx),
    pitch = Math.atan2(rise, run),
    across: KitPoint = [-dz / run, dx / run],
    mid = (t: number, side = 0): [number, number, number] => [
      b.from[0] + dx * t + across[0] * side,
      b.fromMeters + rise * t,
      b.from[1] + dz * t + across[1] * side
    ];
  if (b.kind === "viaduct" || b.kind === "stone-arch") {
    const deck = kit.box(
      "viaduct-deck",
      [mid(0.5)[0], mid(0.5)[1] - 0.32, mid(0.5)[2]],
      [length, 0.65, b.widthMeters],
      STONE
    );
    deck.rotation.set(0, yaw, pitch);
    for (const side of [-1, 1]) {
      const [x, y, z] = mid(0.5, (side * (b.widthMeters - 0.42)) / 2);
      const parapet = kit.box("viaduct-parapet", [x, y + 0.52, z], [length, 1.05, 0.42], STONE);
      parapet.rotation.set(0, yaw, pitch);
    }
    const floorY = b.pierFloorMeters ?? Math.min(b.fromMeters, b.toMeters) - 6;
    const spans = b.kind === "viaduct" ? Math.max(2, Math.round(run / 6.5)) : Math.max(1, Math.round(run / 7.5));
    for (let i = 0; i <= spans; i++) {
      const t = i / spans;
      const [x, deckY, z] = mid(t);
      const pierH = Math.max(1.0, deckY - 0.1 - floorY);
      const pierLen = i === 0 || i === spans ? 2.0 : 1.5;
      kit.box("viaduct-pier", [x, floorY + pierH / 2, z], [pierLen, pierH, b.widthMeters + 0.35], STONE).rotation.y =
        yaw;
      const footH = pierH * 0.35;
      kit.box(
        "viaduct-pier-foot",
        [x, floorY + footH / 2, z],
        [pierLen + 0.5, footH, b.widthMeters + 0.85],
        STONE
      ).rotation.y = yaw;
    }
    for (let i = 0; i < spans; i++) {
      const t0 = (i + 0.2) / spans;
      const t1 = (i + 0.8) / spans;
      for (const th of [t0, t1]) {
        const [x, deckY, z] = mid(th);
        kit.box(
          "viaduct-arch",
          [x, deckY - 1.15, z],
          [Math.max(1.0, (run / spans) * 0.35), 1.4, b.widthMeters - 0.1],
          STONE
        ).rotation.y = yaw;
      }
    }
    return;
  }
  if (b.kind === "drawbridge") {
    const drawW = b.widthMeters * 0.92;
    const deck = kit.box(
      "drawbridge-deck",
      [mid(0.5)[0], mid(0.5)[1] - 0.13, mid(0.5)[2]],
      [length, 0.26, drawW],
      "oak"
    );
    deck.rotation.set(0, yaw, pitch);
    for (const side of [-1, 1]) {
      const [x, y, z] = mid(0.5, (side * (drawW - 0.18)) / 2);
      const rail = kit.box("drawbridge-rail", [x, y + 0.22, z], [length, 0.35, 0.18], "oak");
      rail.rotation.set(0, yaw, pitch);
      const outerPt = mid(0.25, side * drawW * 0.42);
      const gatePt = mid(0.98, side * drawW * 0.42);
      kit.beam("drawbridge-chain", outerPt, [gatePt[0], gatePt[1] + 4.0, gatePt[2]], 0.08, "iron");
    }
    if (b.pierFloorMeters !== undefined) {
      const [x, deckY, z] = mid(0);
      const pierH = Math.max(1.0, deckY - 0.1 - b.pierFloorMeters);
      kit.box(
        "drawbridge-abutment",
        [x, b.pierFloorMeters + pierH / 2, z],
        [2.0, pierH, b.widthMeters + 0.35],
        STONE
      ).rotation.y = yaw;
    }
    return;
  }
  if (b.kind === "stair") {
    // Solid steps of about a stair's riser, each built up from the foot's level, under a parapet each side.
    const steps = Math.max(2, Math.min(80, Math.round(Math.abs(rise) / STAIR_RISER_METERS))),
      tread = run / steps,
      surface: Surface = b.material === "timber" ? "oak" : STONE;
    for (let i = 0; i < steps; i++) {
      const top = b.fromMeters + (rise * (i + 1)) / steps,
        base = Math.min(b.fromMeters, b.toMeters) - 0.5,
        [x, , z] = mid((i + 0.5) / steps);
      kit.box("stair-step", [x, (top + base) / 2, z], [tread + 0.02, top - base, b.widthMeters], surface).rotation.y =
        yaw;
    }
    for (const side of [-1, 1]) {
      const [x, y, z] = mid(0.5, (side * (b.widthMeters - 0.45)) / 2);
      const parapet = kit.box("stair-parapet", [x, y + 0.6, z], [length, 1.0, 0.45], surface);
      parapet.rotation.set(0, yaw, pitch);
    }
    return;
  }
  if (b.material === "stone") {
    const deck = kit.box("ramp-deck", mid(0.5), [length, 0.4, b.widthMeters], STONE);
    deck.rotation.set(0, yaw, pitch);
    const steps = Math.max(2, Math.ceil(run / 2));
    const segLen = run / steps + 0.05;
    for (let i = 0; i < steps; i++) {
      const tm = (i + 0.5) / steps;
      const [x, y, z] = mid(tm);
      const h = Math.max(0.2, y - (b.fromMeters - 0.5));
      const support = kit.box("ramp-wall", [x, b.fromMeters - 0.5 + h / 2, z], [segLen, h, b.widthMeters], STONE);
      support.rotation.y = yaw;
    }
    for (const side of [-1, 1]) {
      const [x, y, z] = mid(0.5, (side * (b.widthMeters - 0.45)) / 2);
      const parapet = kit.box("ramp-parapet", [x, y + 0.5, z], [length, 1.0, 0.45], STONE);
      parapet.rotation.set(0, yaw, pitch);
    }
    return;
  }
  const deck = kit.box("bridge-deck", mid(0.5), [length, BRIDGE.deck, b.widthMeters], "oak");
  deck.rotation.set(0, yaw, pitch);
  for (const side of [-1, 1]) {
    const [x, y, z] = mid(0.5, (side * (b.widthMeters - 0.15)) / 2),
      rail = kit.box("bridge-rail", [x, y + BRIDGE.rail, z], [length, 0.12, 0.12], "oak");
    rail.rotation.set(0, yaw, pitch);
  }
  // Trestles: posts in pairs from the foot's ground to the deck, every few metres along it.
  const pairs = Math.max(1, Math.floor(run / BRIDGE.pitch));
  for (let i = 1; i <= pairs; i++) {
    const t = Math.min(0.95, i / (pairs + 1));
    for (const side of [-1, 1]) {
      const [x, y, z] = mid(t, (side * (b.widthMeters - 0.3)) / 2),
        height = y - b.fromMeters + 1;
      if (height > 0.3)
        kit.box("bridge-post", [x, b.fromMeters - 1 + height / 2, z], [BRIDGE.post, height, BRIDGE.post], "oak");
    }
  }
}
