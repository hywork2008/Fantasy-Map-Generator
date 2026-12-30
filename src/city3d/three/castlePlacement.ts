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
 * Japanese, Islamic and Roman styles) stays in `rest`, which the castle kit draws.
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
  /** Its gates are plain openings, with no gatehouse to run into. */
  open?: boolean;
}

export interface CastlePlacement {
  parts: CastlePartPlacement[];
  curtains: CastleCurtain[];
  /** Footings deeper than a building part's own: the plan and how far down they run. */
  footings: { outline: readonly KitPoint[]; topMeters: number; depthMeters: number }[];
  bridges: KitBridge[];
  rest: CastleKitInput;
}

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
const CURTAIN_BARRACKS = { module: 8, threeStoreys: 10 };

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

/** A building's part, or undefined where the kit's own solid must do. */
function buildingParts(building: KitBuilding, inside: KitPoint): CastlePartPlacement[] | undefined {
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
  if (styled) {
    // A fort's plan says which side its door is on; a style's building opens on the court, away from its curtain.
    const [from, to] = building.highSide ? [building.highSide, centre] : [centre, inside];
    if (front[0] * (to[0] - from[0]) + front[1] * (to[1] - from[1]) < 0) front = [-front[0], -front[1]];
  }
  const count = range ? Math.max(1, Math.round(length / CURTAIN_BARRACKS.module)) : 1,
    bay = length / count,
    sx = bay / size[0],
    sz = depth / size[2],
    // A style's buildings shrink to fit a small court: their height follows their plan.
    scale = [sx, styled ? Math.min(1.15, Math.sqrt(sx * sz)) : building.heightMeters / size[1], sz] as const;
  return Array.from({ length: count }, (_, i) => {
    const s = (i + 0.5) * bay - length / 2;
    return placed(name, [centre[0] + Math.cos(angle) * s, centre[1] + Math.sin(angle) * s], base, front, scale);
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
  const rampart = input.bastions.length > 0;
  for (const wall of input.walls)
    curtains.push({ wall, inside: input.inside, gates: input.gates, ...(rampart ? { rampart } : {}) });
  for (const gate of input.gates) if (!gate.postern) parts.push(...gateParts(gate, input.inside));
  for (const outwork of input.outworks) {
    const { wall, gates, centre } = outworkWorks(outwork),
      baseMeters = outwork.baseMeters ?? 0,
      raised = gates.map(gate => ({ ...gate, baseMeters })),
      ravelin = outwork.kind === "ravelin";
    curtains.push({
      wall: { ...wall, baseMeters },
      inside: centre,
      gates: raised,
      ...(ravelin ? { rampart: true, open: true } : {})
    });
    if (!ravelin && raised[1]) parts.push(...gateParts(raised[1], centre));
  }
  for (const tower of input.towers) parts.push(...towerParts(tower, input.inside));
  for (const building of input.buildings) {
    const own = buildingParts(building, input.inside);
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
    // A lowered drawbridge lies level; a sloping one is a timber bridge.
    if (bridge.kind !== "drawbridge" || run < 1 || Math.abs(bridge.toMeters - bridge.fromMeters) > 0.3)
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
  return { parts, curtains, footings, bridges, rest };
}
