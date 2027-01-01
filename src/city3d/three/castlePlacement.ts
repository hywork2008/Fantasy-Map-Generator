import * as THREE from "three";
import {
  type CastleKitInput,
  frame,
  type KitBridge,
  type KitBuilding,
  type KitGate,
  type KitPoint,
  type KitTower,
  type KitWall,
  outworkWorks
} from "@/buildings/fortresses/castleKit";
import { fortFacilityPart } from "@/buildings/fortresses/fortFacilityManifest";

/**
 * Where a castle's Blender-built parts stand (docs/plan/ce-meshless-fort-interior-facilities.md §7). Buildings are one
 * part each; towers and gates are stacked from a foot, storeys and a head, so they stand at any height; curtains are
 * swept along their line, bastions and bridges built to their plan. What has no part of its own (the buildings of the
 * Islamic and Roman styles) stays in `rest`, which the castle kit draws.
 */
export interface CastlePartPlacement {
  part: string;
  matrix: THREE.Matrix4;
}

/** A wall to sweep, with the gates that open it and the point its field side faces away from. */
export interface CastleCurtain {
  wall: KitWall;
  inside: KitPoint;
  gates: readonly KitGate[];
  /** A gunpowder-age rampart: a cordon and gun embrasures for corbels and merlons. */
  rampart?: boolean;
  /** A Japanese castle's dry-stone rampart and plastered wall (castleShiro.ts). */
  shiro?: boolean;
  /** It looks in on `inside`, as a gate court's walls do on whoever has come in. */
  facesIn?: boolean;
  /** Its gates are plain openings, with no gatehouse to run into. */
  open?: boolean;
}

export interface CastlePlacement {
  parts: CastlePartPlacement[];
  curtains: CastleCurtain[];
  /** Footings deeper than a building part's own: the plan and how far down they run. */
  footings: { outline: readonly KitPoint[]; topMeters: number; depthMeters: number }[];
  bridges: KitBridge[];
  /** The dry-stone bases under a Japanese castle's corner turrets. */
  stoneBases: StoneBase[];
  rest: CastleKitInput;
}

/** A battered block of dry stone, square to `front`: its half side at the head, and its head and foot. */
export interface StoneBase {
  at: KitPoint;
  front: KitPoint;
  halfMeters: number;
  baseMeters: number;
  heightMeters: number;
  skirtMeters: number;
}

const SHIRO = { yaguraHalf: 4, gateWidth: 4.5, gateWall: 5 };
/** Row houses and storehouses stand side by side to fill a larger plan. */
const REPEATED_PARTS = new Set(["shiro.nagaya", "shiro.kura", "yama.nagaya", "yama.kura"]);
const REPEAT_FILL = 0.93;

/** The drum and square towers' radius as modelled (assets-src/fort-facilities/works.py). */
const TOWER = { radius: 4.4, foot: 2, footDepth: 12, storey: 2, head: 4 };
const GATE = { width: 4.5, depth: 6.4, passage: 6, storey: 2, head: 4, aboveWall: 4 };
const DRAWBRIDGE = { length: 5, width: 4 };
/** Towers this tall stand over the outer ward and carry a roof behind their battlements. */
const ROOFED_TOWER_METERS = 16;
/** Building parts carry this much masonry below the ground. */
const PART_FOOTING_METERS = 2;
/** The town walls' timber works, as modelled (assets-src/fortifications/timber.py). */
const WATCHTOWER = { part: "timber-towered.watchtower", height: 12 };
const TIMBER_GATES = {
  tower: { part: "timber-towered.gate-tower", width: 4.8, wall: 4.5 },
  plain: { part: "timber-palisade.gate", width: 4.8, wall: 3.2 }
};
/** The kit's watchtower carries its roof this far over its stated height. */
const WATCH_ROOF_METERS = 1.3;
const CURTAIN_BARRACKS = { threeStoreys: 10 };

const UP = new THREE.Vector3(0, 1, 0);

/** A part at (x, y, z) with its front (+z) toward (fx, fz). */
function placed(
  part: string,
  at: KitPoint,
  y: number,
  [fx, fz]: KitPoint,
  scale: readonly [number, number, number] = [1, 1, 1]
): CastlePartPlacement {
  return {
    part,
    matrix: new THREE.Matrix4().compose(
      new THREE.Vector3(at[0], y, at[1]),
      new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(fx, fz)),
      new THREE.Vector3(...scale)
    )
  };
}

/** `count` storeys of `storey` metres filling `room`, stretched to fit, by index: the start of each and its scale. */
function storeys(room: number, storey: number): { count: number; scale: number } {
  if (room < 0.05) return { count: 0, scale: 1 };
  const count = Math.max(1, Math.round(room / storey));
  return { count, scale: room / (count * storey) };
}

function away(from: KitPoint, to: KitPoint): KitPoint {
  const dx = to[0] - from[0],
    dz = to[1] - from[1],
    length = Math.hypot(dx, dz);
  return length < 1e-6 ? [0, 1] : [dx / length, dz / length];
}

function towerParts(tower: KitTower, inside: KitPoint): CastlePartPlacement[] {
  if (tower.modelPart) return [placed(tower.modelPart, tower.at, tower.baseMeters ?? 0, away(inside, tower.at))];
  if (tower.kind === "watch") {
    const scale = (tower.heightMeters + WATCH_ROOF_METERS) / WATCHTOWER.height;
    return [placed(WATCHTOWER.part, tower.at, tower.baseMeters ?? 0, away(inside, tower.at), [scale, scale, scale])];
  }
  const family = tower.kind === "square" ? "fort.square-tower" : "fort.drum-tower",
    base = tower.baseMeters ?? 0,
    top = base + tower.heightMeters,
    plan = tower.radiusMeters / TOWER.radius,
    out = away(inside, tower.at),
    // A square tower stands square to the axes, as the plan draws it.
    front: KitPoint =
      tower.kind !== "square"
        ? out
        : Math.abs(out[0]) > Math.abs(out[1])
          ? [Math.sign(out[0]), 0]
          : [0, Math.sign(out[1]) || 1],
    put = (part: string, y: number, sy = 1) => placed(`${family}.${part}`, tower.at, y, front, [plan, sy, plan]),
    room = tower.heightMeters - TOWER.foot - TOWER.head,
    { count, scale } = storeys(room, TOWER.storey),
    parts = [put("foot", base, 1)];
  const deep = (tower.skirtMeters ?? 0) - TOWER.footDepth;
  // A second foot carries on below the first on the steepest ground.
  if (deep > 0) parts.push(put("foot", base - deep));
  for (let i = 0; i < count; i++)
    parts.push(put(i % 2 ? "storey-loops" : "storey", base + TOWER.foot + i * TOWER.storey * scale, scale));
  const round = tower.heightMeters >= ROOFED_TOWER_METERS ? "head-roofed" : "head-open";
  parts.push(put({ square: "head", gun: "head-gun", drum: round }[tower.kind], top));
  return parts;
}

function gateParts(gate: KitGate, inside: KitPoint): CastlePartPlacement[] {
  const normal: KitPoint = [-Math.sin(gate.wallAngle), Math.cos(gate.wallAngle)],
    out = away(inside, gate.at),
    front: KitPoint = normal[0] * out[0] + normal[1] * out[1] < 0 ? [-normal[0], -normal[1]] : normal,
    base = gate.baseMeters ?? 0,
    height = gate.wallHeightMeters + GATE.aboveWall;
  if (gate.material === "timber") {
    const { part, width, wall } = gate.wallHeightMeters < 3.6 ? TIMBER_GATES.plain : TIMBER_GATES.tower,
      scale = gate.widthMeters / width;
    return [placed(part, gate.at, base, front, [scale, Math.max(0.85, gate.wallHeightMeters / wall), scale])];
  }
  const size = [gate.widthMeters / GATE.width, 1, Math.min(1, (gate.wallThicknessMeters + 3.5) / GATE.depth)] as const,
    { count, scale } = storeys(height - GATE.passage - GATE.head, GATE.storey),
    put = (part: string, y: number, sy = 1) =>
      placed(`fort.gatehouse.${part}`, gate.at, y, front, [size[0], sy, size[2]]);
  return [
    put("passage", base),
    ...Array.from({ length: count }, (_, i) => put("storey", base + GATE.passage + i * GATE.storey * scale, scale)),
    put("head", base + height)
  ];
}

/** A turret gate: its stone passage as high as the wall, its gallery over that. */
function shiroGateParts(gate: KitGate, inside: KitPoint): CastlePartPlacement[] {
  const normal: KitPoint = [-Math.sin(gate.wallAngle), Math.cos(gate.wallAngle)],
    out = away(inside, gate.at),
    front: KitPoint = gate.front ?? (normal[0] * out[0] + normal[1] * out[1] < 0 ? [-normal[0], -normal[1]] : normal),
    base = gate.baseMeters ?? 0,
    width = gate.widthMeters / SHIRO.gateWidth;
  if (gate.light) return [placed(gate.modelPart ?? "shiro.koraimon", gate.at, base, front, [width, 1, 1])];
  return [
    placed("shiro.gate-passage", gate.at, base, front, [width, gate.wallHeightMeters / SHIRO.gateWall, 1]),
    placed("shiro.gate-yagura", gate.at, base + gate.wallHeightMeters, front, [width, 1, 1])
  ];
}

/** A corner turret on its stone base, square to the wall it stands on and as high as that wall. */
function shiroTower(
  tower: KitTower,
  input: CastleKitInput
): { base: StoneBase; part: CastlePartPlacement } | undefined {
  let best: { wall: KitWall; normal: KitPoint; distance: number } | undefined;
  for (const wall of input.walls) {
    const n = wall.line.length;
    for (let i = 0; i < (wall.closed ? n : n - 1); i++) {
      const a = wall.line[i],
        b = wall.line[(i + 1) % n],
        dx = b[0] - a[0],
        dz = b[1] - a[1],
        square = dx * dx + dz * dz || 1,
        t = Math.max(0, Math.min(1, ((tower.at[0] - a[0]) * dx + (tower.at[1] - a[1]) * dz) / square)),
        distance = Math.hypot(a[0] + dx * t - tower.at[0], a[1] + dz * t - tower.at[1]);
      // Of the two sides at a corner the longer sets the turret square.
      if (best && distance > best.distance - 1e-6) continue;
      const length = Math.sqrt(square),
        out = away(input.inside, tower.at),
        side = (-dz * out[0] + dx * out[1]) / length < 0 ? -1 : 1;
      best = { wall, normal: [(-dz / length) * side, (dx / length) * side], distance };
    }
  }
  if (!best) return undefined;
  const base = tower.baseMeters ?? best.wall.baseMeters ?? 0,
    height = best.wall.heightMeters,
    scale = tower.radiusMeters / SHIRO.yaguraHalf;
  return {
    base: {
      at: tower.at,
      front: best.normal,
      halfMeters: tower.radiusMeters,
      baseMeters: base,
      heightMeters: height,
      skirtMeters: tower.skirtMeters ?? 0
    },
    part: placed("shiro.corner-yagura", tower.at, base + height, best.normal, [scale, Math.min(1.1, scale), scale])
  };
}

const facing = (sides: readonly KitPoint[], score: (side: KitPoint) => number): KitPoint =>
  sides.reduce((best, side) => (score(side) > score(best) ? side : best));

/** Room before a door for its approach to count as open. */
const DOOR_ROOM_METERS = 12;

/** The side a free-standing building opens on: a long one of an oblong plan, any of a square one's; the one with the
 * most room before its door, and of equals the one toward the castle's middle. */
function openSide(building: KitBuilding, { buildings, inside }: CastleKitInput): KitPoint {
  const { centre, length, depth, angle } = frame(building.outline),
    front: KitPoint = [-Math.sin(angle), Math.cos(angle)],
    side: KitPoint = [Math.cos(angle), Math.sin(angle)],
    sides = Math.abs(length - depth) < 0.03 * length ? [front, side] : [front],
    others = buildings.filter(b => b !== building).map(b => frame(b.outline).centre),
    toward = away(centre, inside);
  return facing(
    sides.flatMap(([x, z]): KitPoint[] => [
      [x, z],
      [-x, -z]
    ]),
    ([x, z]) => {
      const reach = depth / 2 + 4,
        room = others.map(([ox, oz]) => Math.hypot(centre[0] + x * reach - ox, centre[1] + z * reach - oz));
      return Math.min(DOOR_ROOM_METERS, ...room) + x * toward[0] + z * toward[1];
    }
  );
}

/** A building's part, or undefined where the kit's own solid must do. */
function buildingParts(building: KitBuilding, input: CastleKitInput): CastlePartPlacement[] | undefined {
  if (building.outline.length !== 4) return undefined;
  const styled = building.modelPart,
    id = styled ?? (building.kind === "timber-keep" ? undefined : building.fortFacilityId);
  if (!id) return undefined;
  const { centre, length, depth, angle } = frame(building.outline),
    base = building.baseMeters ?? 0,
    range = id === "fort.curtain-barracks.module",
    name = range && !styled && building.heightMeters >= CURTAIN_BARRACKS.threeStoreys ? `${id}-3` : id,
    size = fortFacilityPart(name)?.size;
  if (!size) return undefined;
  let front: KitPoint = [-Math.sin(angle), Math.cos(angle)];
  if (styled && !building.fortFacilityId) {
    // A fort's plan says which side its door is on; a style's building opens on the court, away from its curtain.
    front = building.highSide
      ? facing(
          [front, [-front[0], -front[1]]],
          n => n[0] * (centre[0] - building.highSide![0]) + n[1] * (centre[1] - building.highSide![1])
        )
      : openSide(building, input);
  }
  const repeated = REPEATED_PARTS.has(id),
    fill = repeated ? REPEAT_FILL : 1,
    count = range || repeated ? Math.max(1, Math.round(length / size[0])) : 1,
    rows = repeated ? Math.max(1, Math.round(depth / size[2])) : 1,
    bay = length / count,
    row = depth / rows,
    sx = (bay / size[0]) * (count > 1 ? fill : 1),
    sz = (row / size[2]) * (rows > 1 ? fill : 1),
    // A style's buildings shrink to fit a small court: their height follows their plan.
    scale = [sx, styled ? Math.min(1.15, Math.sqrt(sx * sz)) : building.heightMeters / size[1], sz] as const,
    along: KitPoint = [Math.cos(angle), Math.sin(angle)];
  return Array.from({ length: count * rows }, (_, i) => {
    const s = ((i % count) + 0.5) * bay - length / 2,
      d = (Math.floor(i / count) + 0.5) * row - depth / 2,
      at: KitPoint = [centre[0] + along[0] * s - along[1] * d, centre[1] + along[1] * s + along[0] * d];
    return placed(name, at, base, front, scale);
  });
}

export function placeCastle(input: CastleKitInput): CastlePlacement {
  const parts: CastlePartPlacement[] = [],
    curtains: CastleCurtain[] = [],
    footings: CastlePlacement["footings"] = [],
    rest: CastleKitInput = {
      ...input,
      walls: [],
      gates: [],
      towers: [],
      buildings: [],
      outworks: [],
      bastions: [],
      bridges: []
    };
  const rampart = input.bastions.length > 0,
    shiro = input.works === "shiro",
    works = { ...(rampart ? { rampart } : {}), ...(shiro ? { shiro } : {}) },
    gateOf = shiro ? shiroGateParts : gateParts,
    stoneBases: StoneBase[] = [];
  // A gate court's light gate takes the place of the castle's own first gate.
  const court = shiro ? input.gateCourt : undefined,
    gates = court ? [court.gates[0], ...input.gates.slice(1)] : input.gates;
  for (const wall of input.walls) curtains.push({ wall, inside: wall.inside ?? input.inside, gates, ...works });
  for (const gate of gates) if (!gate.postern) parts.push(...gateOf(gate, input.inside));
  if (court) {
    const own = court.gates.slice(1);
    for (const wall of court.walls) curtains.push({ wall, inside: court.centre, gates: own, facesIn: true, ...works });
    for (const gate of own) parts.push(...gateOf(gate, court.centre));
  }
  for (const outwork of input.outworks) {
    const { wall, gates, centre } = outworkWorks(outwork),
      baseMeters = outwork.baseMeters ?? 0,
      raised = gates.map(gate => ({ ...gate, baseMeters })),
      ravelin = outwork.kind === "ravelin";
    curtains.push({
      wall: { ...wall, baseMeters },
      inside: centre,
      gates: raised,
      ...(ravelin ? { rampart: true, open: true } : shiro ? { shiro } : {})
    });
    if (!ravelin && raised[1]) parts.push(...gateOf(raised[1], centre));
  }
  for (const tower of input.towers) {
    const turret = shiro && tower.kind !== "watch" ? shiroTower(tower, input) : undefined;
    if (turret) {
      stoneBases.push(turret.base);
      parts.push(turret.part);
    } else parts.push(...towerParts(tower, input.inside));
  }
  for (const building of input.buildings) {
    const own = buildingParts(building, input);
    if (!own) {
      rest.buildings.push(building);
      continue;
    }
    parts.push(...own);
    if ((building.skirtMeters ?? 0) > PART_FOOTING_METERS)
      footings.push({
        outline: building.outline,
        topMeters: (building.baseMeters ?? 0) - PART_FOOTING_METERS + 0.4,
        depthMeters: building.skirtMeters! - PART_FOOTING_METERS + 0.4
      });
  }
  const bridges: KitBridge[] = [];
  for (const bridge of input.bridges ?? []) {
    const run = Math.hypot(bridge.to[0] - bridge.from[0], bridge.to[1] - bridge.from[1]);
    // A lowered drawbridge lies level; a sloping one is a timber bridge, as every one of a Japanese castle's.
    if (bridge.kind !== "drawbridge" || shiro || run < 1 || Math.abs(bridge.toMeters - bridge.fromMeters) > 0.3)
      bridges.push(bridge.kind === "drawbridge" ? { ...bridge, material: "timber" } : bridge);
    else
      parts.push(
        placed("fort.drawbridge-span", bridge.to, bridge.toMeters, away(bridge.to, bridge.from), [
          bridge.widthMeters / DRAWBRIDGE.width,
          1,
          run / DRAWBRIDGE.length
        ])
      );
  }
  return { parts, curtains, footings, bridges, stoneBases, rest };
}
