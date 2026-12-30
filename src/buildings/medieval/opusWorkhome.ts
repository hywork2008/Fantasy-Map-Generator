import * as THREE from "three";
import { BUILDING_PALETTES, type BuildingPaletteId } from "@/buildings/appearance/palette";
import { compactModel, uncompactedModelHeight } from "@/buildings/compactModel";
import {
  createKitHouseGeometry,
  hashString,
  KIT_WALL_FINISHES,
  type KitHouseOptions
} from "@/buildings/houses/kitHouses";
import type { PolygonHouseSpec } from "@/buildings/houses/polygonHouses";
import type { Point } from "@/city-editor/types/primitives";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import type { Surface } from "./modelKit";
import { TradeKit, type TradeQuality, WALL_THICKNESS, type WallOpening } from "./opusTradeKit";
import { tradeGoods } from "./opusWorkhomeGoods";
import {
  type OpusStreetLayout,
  type OpusWorkhomeLayout,
  type OpusWorkhomeOpening,
  type OpusWorkhomeSpec,
  opusWorkhomeLayout,
  opusWorkhomeSpecKey
} from "./opusWorkhomeProfiles";

export * from "./opusWorkhomeProfiles";

export const PLINTH = 0.42;
export const DOOR_HEIGHT = 2.15;
const SHOP_SILL = 0.8;
const SHOP_HEAD = 2.15;
/** Rise of a segmental arch over a shop or a door: low enough to keep the head under the first floor. */
const ARCH_RISE = 0.5;

const hex = (palette: BuildingPaletteId, shade: number) =>
  Number.parseInt(BUILDING_PALETTES[palette][shade].slice(1), 16);

/** Kit colours from the culture's house style, so the workhome takes its street's look (plan §4.1). */
export function streetHouseColors(l: OpusStreetLayout): Partial<Record<Surface, number>> {
  const s = l.spec.shade;
  return {
    plaster: hex(l.finish === "boarding" ? "timber" : l.colors.wall, s),
    tile: hex(l.colors.roof, s),
    stone: hex(l.colors.plinth, s),
    ...(l.colors.frame ? { oak: hex(l.colors.frame, s) } : {})
  };
}

export const archRise = (o: OpusWorkhomeOpening) => Math.min(ARCH_RISE, (o.b - o.a) / 2);

/** Wall fill between a rectangular cut and its segmental arch, plus a dressed arch ring (High). */
export function archHead(k: TradeKit, o: OpusWorkhomeOpening, spring: number, face: number) {
  const span = o.b - o.a,
    c = (o.a + o.b) / 2,
    rise = archRise(o),
    radius = (span * span) / 4 / (2 * rise) + rise / 2,
    cy = spring + rise - radius,
    top = spring + rise,
    half = Math.asin(span / 2 / radius),
    segments = k.high ? 8 : 4;
  const arc = (r: number) =>
    Array.from({ length: segments + 1 }, (_, i) => {
      const t = -half + (2 * half * i) / segments;
      return new THREE.Vector2(c + r * Math.sin(t), cy + r * Math.cos(t));
    });
  const fill = new THREE.Shape([new THREE.Vector2(o.a, top), ...arc(radius), new THREE.Vector2(o.b, top)]);
  const t = WALL_THICKNESS;
  const geometry = new THREE.ExtrudeGeometry(fill, { depth: t, bevelEnabled: false });
  geometry.translate(0, 0, face - t);
  k.add("arch-spandrel", geometry, "stone");
  if (!k.high) return;
  const outer = arc(radius + 0.16).reverse();
  const ring = new THREE.Shape([...arc(radius), ...outer]);
  const ringGeometry = new THREE.ExtrudeGeometry(ring, { depth: 0.04, bevelEnabled: false });
  ringGeometry.translate(0, 0, face);
  k.add("arch-voussoirs", ringGeometry, "stone");
}

/** Depth of the shop room behind its window: Schofield's usual shop of about 2.4 x 3.0 m (Bennell p.194). */
const SHOP_BAY = 2.8;

/** Evenly spaced item centres across a run, `per` metres apart at most `max` of them. */
const slots = (a: number, b: number, per: number, max: number) => {
  const n = Math.max(1, Math.min(max, Math.floor((b - a) / per)));
  return Array.from({ length: n }, (_, i) => a + ((i + 0.5) * (b - a)) / n);
};

/**
 * The shop room seen through an open window (plan §4.4): a floor, partitions closing it off from the house, a
 * counter behind the sill, shelves on the back wall and a rail inside the head, each set with the trade's goods.
 * Nothing behind it is built.
 */
function shopBay(k: TradeKit, l: OpusWorkhomeLayout, o: OpusWorkhomeOpening, head: number, board: number) {
  const t = WALL_THICKNESS,
    inner = l.z1 - t,
    depth = Math.min(SHOP_BAY, inner - l.z0 - 1.5),
    back = inner - depth,
    a = Math.max(l.x0 + t, o.a - 0.1),
    b = Math.min(l.x1 - t, o.b + 0.1),
    c = (a + b) / 2,
    w = b - a,
    room = l.ground,
    role = l.spec.role;
  k.box("shop-floor", [c, 0.03, back + depth / 2], [w, 0.06, depth], "wood");
  k.box("shop-back-partition", [c, room / 2, back - 0.04], [w + 0.16, room, 0.08], "wood");
  for (const x of [a - 0.04, b + 0.04])
    k.box("shop-side-partition", [x, room / 2, back + depth / 2], [0.08, room, depth], "plaster");
  // The inner counter behind the sill, its top level with the window board.
  k.box("shop-counter", [c, SHOP_SILL - 0.04, inner - 0.3], [w, 0.08, 0.5], "oak");
  if (k.high)
    k.box("shop-counter-front", [c, (SHOP_SILL - 0.08) / 2, inner - 0.55], [w, SHOP_SILL - 0.08, 0.05], "wood");
  const shelves = k.high ? [1.25, 1.75] : [1.4];
  for (const y of shelves) k.box("shop-shelf", [c, y, back + 0.17], [w - 0.1, 0.04, 0.3], "oak");
  if (k.high) k.box("shop-rail", [c, head - 0.08, inner - 0.12], [w - 0.1, 0.05, 0.05], "iron");
  const across = (per: number, max: number) => slots(o.a + 0.05, o.b - 0.05, per, max);
  // Goods on the street board (stall board or stone counter), the inner counter, the shelves and the rail.
  across(0.55, k.high ? 3 : 2).forEach((x, i) => {
    tradeGoods(k, role, "counter", x, SHOP_SILL, board, i);
  });
  across(0.6, k.high ? 3 : 1).forEach((x, i) => {
    tradeGoods(k, role, "counter", x, SHOP_SILL, inner - 0.42, i + 1);
  });
  for (const [s, y] of shelves.entries())
    slots(a + 0.1, b - 0.1, 0.45, k.high ? 3 : 2).forEach((x, i) => {
      tradeGoods(k, role, "shelf", x, y + 0.02, back + 0.17, i + s);
    });
  across(0.5, k.high ? 3 : 1).forEach((x, i) => {
    tradeGoods(k, role, "rail", x, head - 0.1, inner - 0.12, i);
  });
}

/** Shop window: open drops the stall board and props the upper shutter (or shows the stone counter of an arched
 * shop) in front of the shop room; closed shows the shutters flush in the opening and builds no room. */
function shopWindow(k: TradeKit, l: OpusWorkhomeLayout, o: OpusWorkhomeOpening, head: number) {
  const face = l.z1,
    w = o.b - o.a,
    c = (o.a + o.b) / 2,
    t = WALL_THICKNESS;
  if (l.spec.shop === "closed") {
    k.box("closed-shop-shutter", [c, (SHOP_SILL + head) / 2, face - t / 2], [w, head - SHOP_SILL, 0.06], "wood");
    if (k.high)
      for (const y of [SHOP_SILL + 0.3, head - 0.3])
        k.box("shutter-ledge", [c, y, face - t / 2 + 0.05], [w - 0.1, 0.1, 0.04], "oak");
    return;
  }
  if (l.arched) {
    // The étal: a stone counter sill projecting into the street (Garrigou Grandchamp 2002 p.92, fig. 15).
    k.box("stone-counter", [c, SHOP_SILL - 0.06, face + 0.22], [w + 0.1, 0.12, 0.5], "stone");
    shopBay(k, l, o, head, face + 0.22);
    return;
  }
  k.shopFront(o.a, o.b, face, SHOP_SILL, SHOP_HEAD);
  shopBay(k, l, o, head, face + 0.33);
}

export function streetDoor(k: TradeKit, l: OpusStreetLayout & { spec: { door: "closed" | "ajar" } }, top: number) {
  const { a, b } = l.door,
    face = l.z1,
    c = (a + b) / 2,
    t = WALL_THICKNESS;
  if (l.spec.door === "ajar") {
    k.box("door-void", [c, top / 2, face - 1], [b - a, top, 0.04], "dark");
    k.doorLeaf(a, b, face, top, 0.55);
  } else {
    // An arched door's leaf rises into the arch; the spandrels in front of it cut its corners.
    k.box("door-leaf", [c, top / 2 + 0.01, face - t / 2], [b - a, top - 0.02, 0.06], "wood");
    if (k.high)
      for (const y of [0.45, top - 0.45])
        k.box("door-strap", [c, y, face - t / 2 + 0.04], [(b - a) * 0.75, 0.05, 0.02], "iron");
  }
  k.box("door-step", [c, 0.06, face + 0.18], [b - a + 0.2, 0.12, 0.36], "stone");
}

/** A painted device on the board (signs named the house, rarely the trade: Bennell pp.201–202). */
const DEVICES = ["star", "sun", "key", "bell"] as const;
function device(role: string, mirror: boolean) {
  let h = mirror ? 7 : 3;
  for (const ch of role) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return DEVICES[h % DEVICES.length];
}

function sign(k: TradeKit, l: OpusWorkhomeLayout) {
  if (l.spec.sign === "none") return;
  // At the shop's outer edge, away from the door, under the jetty or the first-floor band.
  const outer = l.spec.mirror ? l.shops[0].a : l.shops.at(-1)!.b;
  const x = Math.min(l.x1 - 0.15, Math.max(l.x0 + 0.15, outer + (l.spec.mirror ? -0.2 : 0.2)));
  const kind = device(l.spec.role, l.spec.mirror);
  k.signBracket(x, l.z1, l.ground - 0.15, (cx, cy, cz) => {
    // Flat painted discs, not tori: a sign is seen from the street, not handled.
    if (kind === "sun")
      k.cylinder("sign-device", [cx + 0.03, cy, cz], 0.14, 0.02, "amber", 0.14, 8).rotation.z = Math.PI / 2;
    else if (kind === "bell") k.cylinder("sign-device", [cx + 0.03, cy - 0.02, cz], 0.13, 0.22, "brass", 0.05, 6);
    else if (kind === "key") {
      k.box("sign-device", [cx + 0.03, cy, cz], [0.02, 0.05, 0.32], "iron");
      k.box("sign-device", [cx + 0.03, cy, cz - 0.17], [0.02, 0.12, 0.1], "iron");
    } else
      for (const r of [0, Math.PI / 3, -Math.PI / 3]) {
        const arm = k.box("sign-device", [cx + 0.03, cy, cz], [0.02, 0.06, 0.34], "amber");
        arm.rotation.x = r;
      }
  });
}

/** Front windows of an upper storey: centres along X, pane size, and the wall cut (High) from `from` to `to` above
 * the floor, `cut` wide. */
export interface StoreyWindows {
  at: readonly number[];
  w: number;
  h: number;
  centre: number;
  cut: number;
  from: number;
  to: number;
  /** Open shutters beside each window (High); a close-set row has none. */
  shutters?: boolean;
}
const SHOP_HOUSE_WINDOWS = (l: OpusStreetLayout): StoreyWindows => ({
  at: l.windows,
  w: 0.76,
  h: 0.95,
  centre: 1.3,
  cut: 0.76,
  from: 0.82,
  to: 1.78
});

/** One upper storey: front, back and party walls with its windows; the front may jetty out. A guild house's Stube
 * passes its own row of front windows (`front` centres, `size` width and height). */
export function upperStorey(
  k: TradeKit,
  l: OpusStreetLayout,
  y0: number,
  y1: number,
  front: number,
  surface: Surface,
  windows: StoreyWindows = SHOP_HOUSE_WINDOWS(l)
) {
  const t = WALL_THICKNESS,
    windowY = y0 + windows.centre,
    cut: WallOpening[] = k.high
      ? windows.at.map(u => ({
          a: u - windows.cut / 2,
          b: u + windows.cut / 2,
          y0: y0 + windows.from,
          y1: y0 + windows.to
        }))
      : [];
  k.wall("upper-wall", "x", l.x0, l.x1, front - t / 2, y0, y1, cut, surface);
  const back = l.windows.filter((_, i) => i % 2 === 0);
  const backCut: WallOpening[] = k.high ? back.map(u => ({ a: u - 0.3, b: u + 0.3, y0: y0 + 0.95, y1: y0 + 1.7 })) : [];
  k.wall("upper-wall", "x", l.x0, l.x1, l.z0 + t / 2, y0, y1, backCut, surface);
  for (const x of [l.x0 + t / 2, l.x1 - t / 2]) k.wall("party-wall", "z", l.z0 + t, front - t, x, y0, y1, [], surface);
  for (const u of windows.at) k.windowOn("x", front, 1, u, windowY, windows.w, windows.h, windows.shutters ?? true);
  for (const u of back) k.windowOn("x", l.z0, -1, u, y0 + 1.3, 0.6, 0.75);
  if (l.finish === "frame") {
    k.framing("x", l.x0, l.x1, front, 1, y0, y1, cut, 0.6);
    k.framing("x", l.x0, l.x1, l.z0, -1, y0, y1, backCut, 0.9);
  } else if (l.finish === "masonry" && k.high)
    k.box("string-course", [(l.x0 + l.x1) / 2, y0 + 0.05, front + 0.03], [l.x1 - l.x0 + 0.04, 0.1, 0.08], "stone");
  else if (l.finish === "boarding" && k.high)
    for (let u = l.x0 + 0.3; u < l.x1 - 0.1; u += 0.5)
      k.box("board-batten", [u, (y0 + y1) / 2, front + 0.02], [0.06, y1 - y0, 0.03], "oak");
}

/** Street gable of a gable-fronted house: framed infill, a loft window or a hoist door with its beam. */
function streetGable(k: TradeKit, l: OpusStreetLayout, front: number, top: number, rise: number) {
  const c = (l.x0 + l.x1) / 2;
  if (l.hoist) {
    // Hanseatic lofts stored goods, hoisted from the street (Garrigou Grandchamp 2002 p.94).
    const y = top + rise * 0.3;
    k.box("loft-door", [c, y, front + 0.02], [0.9, 1.2, 0.05], "wood");
    k.beam("hoist-beam", [c, y + 0.95, front - 0.4], [c, y + 0.95, front + 0.3], 0.18, "oak");
    if (k.high) k.beam("hoist-rope", [c, y + 0.9, front + 0.22], [c, y - 0.3, front + 0.22], 0.03, "cloth");
  } else k.windowOn("x", front, 1, c, top + rise * 0.38, 0.55, 0.7);
}

/**
 * The ground storey's shell of a street house: plinth, the street front cut by `front`, the back wall with a door
 * lined up with the street door and a small window, and blank party walls.
 */
export function groundShell(k: TradeKit, l: OpusStreetLayout, front: readonly WallOpening[], surface: Surface) {
  const t = WALL_THICKNESS;
  k.wall("stone-plinth", "x", l.x0, l.x1, l.z1 - t / 2, 0, PLINTH, front, "stone", t + 0.06);
  const backDoor: WallOpening = { a: l.door.a, b: l.door.b, y0: -1, y1: DOOR_HEIGHT - 0.1 };
  const backWindow = (l.x0 + l.x1) / 2 + (l.spec.mirror ? -1 : 1) * (l.x1 - l.x0) * 0.22;
  const back: WallOpening[] = [
    backDoor,
    ...(k.high ? [{ a: backWindow - 0.3, b: backWindow + 0.3, y0: 1.2, y1: 1.9 }] : [])
  ];
  k.wall("stone-plinth", "x", l.x0, l.x1, l.z0 + t / 2, 0, PLINTH, [backDoor], "stone", t + 0.06);
  for (const x of [l.x0 + t / 2, l.x1 - t / 2])
    k.wall("stone-plinth", "z", l.z0 + t, l.z1 - t, x, 0, PLINTH, [], "stone", t + 0.06);
  k.wall("ground-wall", "x", l.x0, l.x1, l.z1 - t / 2, PLINTH, l.ground, front, surface);
  k.wall("ground-wall", "x", l.x0, l.x1, l.z0 + t / 2, PLINTH, l.ground, back, surface);
  k.box(
    "back-door-leaf",
    [(backDoor.a + backDoor.b) / 2, (DOOR_HEIGHT - 0.1) / 2, l.z0 + t / 2],
    [backDoor.b - backDoor.a, DOOR_HEIGHT - 0.1, 0.06],
    "wood"
  );
  k.windowOn("x", l.z0, -1, backWindow, 1.55, 0.6, 0.7);
  for (const x of [l.x0 + t / 2, l.x1 - t / 2])
    k.wall("party-wall", "z", l.z0 + t, l.z1 - t, x, PLINTH, l.ground, [], surface);
}

/**
 * Everything above the ground storey: the first floor and its jetty, the upper storeys (`storey` builds each, the
 * shop-house's by default), the roof with its eaves or gable to the street, and the chimney stack.
 */
export function raiseStreetHouse(
  k: TradeKit,
  l: OpusStreetLayout,
  heights: readonly number[],
  storey: (index: number, y0: number, y1: number, front: number) => void = (_, y0, y1, front) =>
    upperStorey(k, l, y0, y1, front, "plaster")
) {
  const t = WALL_THICKNESS,
    upperSurface: Surface = "plaster";
  // Upper storeys over the first-floor joists; only the first jetties out over the street.
  const front1 = l.z1 + l.jetty;
  k.box(
    "first-floor",
    [(l.x0 + l.x1) / 2, l.ground + 0.1, (l.z0 + front1) / 2],
    [l.x1 - l.x0, 0.2, front1 - l.z0],
    "wood"
  );
  if (k.high && l.jetty > 0) {
    for (let x = l.x0 + 0.2; x <= l.x1 - 0.15; x += 0.45)
      k.box("jetty-joist-end", [x, l.ground - 0.02, l.z1 + l.jetty / 2], [0.14, 0.16, l.jetty + 0.1], "oak");
    for (const x of [l.x0 + 0.1, l.x1 - 0.1])
      k.beam("jetty-bracket", [x, l.ground - 0.75, l.z1 + 0.05], [x, l.ground - 0.05, front1 - 0.1], 0.13, "oak");
  }
  let y = l.ground + 0.2;
  for (const [i, h] of heights.entries()) {
    storey(i, y, y + h, front1);
    y += h;
  }
  const top = y;
  // Roof: eaves or gable to the street, overhangs ending on the envelope.
  const roof = k.pitchedRoof(
    l.ridge === "x"
      ? {
          ridge: "x",
          along: [l.x0, l.x1],
          across: [l.z0, front1],
          eave: top,
          pitch: l.pitch,
          eaveOverhang: l.eaveOverhang,
          gableOverhang: l.vergeOverhang,
          thickness: l.roofThickness,
          courses: l.cover !== "thatch"
        }
      : {
          ridge: "z",
          along: [l.z0, front1],
          across: [l.x0, l.x1],
          eave: top,
          pitch: l.pitch,
          eaveOverhang: l.eaveOverhang,
          gableOverhang: l.vergeOverhang,
          thickness: l.roofThickness,
          courses: l.cover !== "thatch"
        }
  );
  if (l.ridge === "x") {
    const half = (front1 - l.z0) / 2,
      c = (front1 + l.z0) / 2;
    for (const x of [l.x0 + t / 2, l.x1 - t / 2]) k.gable("x", x, c, half, top, roof.rise, upperSurface);
  } else {
    const half = (l.x1 - l.x0) / 2,
      c = (l.x0 + l.x1) / 2;
    for (const [z, out] of [
      [l.z0 + t / 2, -1],
      [front1 - t / 2, 1]
    ] as const) {
      k.gable("z", z, c, half, top, roof.rise, upperSurface);
      if (l.finish === "frame") k.gableFrame("z", z + (out * t) / 2, out, c, half, top, roof.rise);
    }
    streetGable(k, l, front1, top, roof.rise);
  }
  // The hearth's stack rises against the party wall away from the door, through the roof near where it stands:
  // a stack carried far above a low stretch of roof stands clear of the house.
  const stack = hearthStack(l, front1),
    acrossFrom = l.ridge === "x" ? (front1 + l.z0) / 2 : (l.x0 + l.x1) / 2,
    half = l.ridge === "x" ? (front1 - l.z0) / 2 : (l.x1 - l.x0) / 2,
    // The stack's edge nearest the ridge, where the roof it passes through is highest.
    inner =
      l.ridge === "x"
        ? Math.abs(stack.z - acrossFrom) - STACK_DEPTH / 2
        : Math.abs(stack.x - acrossFrom) - STACK_WIDTH / 2,
    roofAt = top + roof.rise * (1 - Math.max(0, inner) / half) + l.roofThickness / Math.cos((l.pitch * Math.PI) / 180);
  k.chimneyStack(
    stack.x,
    stack.z,
    Math.min(roof.ridgeY + 0.5, roofAt + STACK_CLEARANCE),
    STACK_WIDTH,
    STACK_DEPTH,
    l.stoneGround ? "stone" : "brick"
  );
  exposedSides(k, l, heights, front1, top, roof.rise);
  return { front1, top };
}

const STACK_WIDTH = 0.7;
const STACK_DEPTH = 0.6;
/** Height of the stack above the roof it passes through, where it stands away from the ridge. */
const STACK_CLEARANCE = 1.0;

/**
 * Plan position of the hearth's stack, against the party wall away from the door. Under an eaves front that wall
 * is a gable, and the stack stands just behind the ridge, clear of the side window at the gable's middle; under a
 * gable front it is an eaves wall, and the stack stands near the back.
 */
function hearthStack(l: OpusStreetLayout, front1: number) {
  const x = l.spec.mirror ? l.x0 + 0.45 : l.x1 - 0.45;
  return { x, z: l.ridge === "x" ? (l.z0 + front1) / 2 - 0.9 : l.z0 + 1.2 };
}

/**
 * The side walls a street house shows where no neighbour hides them (docs/plan/ce-workhome-exposed-sides.md §4):
 * from its first seen storey up, the finish's timbers, quoins or battens, a small window on the first upper storey
 * seen, and the gable's frame. The hearth's flue stays inside the party wall: its stack shows only above the roof, as a
 * breast laid on the outside read as a pipe standing off the wall. Nothing changes the model's height, and nothing
 * leaves the plot: the side keeps only its verge or eaves margin.
 */
function exposedSides(
  k: TradeKit,
  l: OpusStreetLayout,
  heights: readonly number[],
  front1: number,
  top: number,
  rise: number
) {
  const sides = l.spec.sides;
  if (!sides) return;
  // Each storey: its walls' height and the depth it spans (the upper storeys over the jetty).
  const levels: { y0: number; y1: number; z1: number }[] = [{ y0: PLINTH, y1: l.ground, z1: l.z1 }];
  let y = l.ground + 0.2;
  for (const h of heights) {
    levels.push({ y0: y, y1: y + h, z1: front1 });
    y += h;
  }
  for (const [from, x, out] of [
    [sides.left, l.x0, -1],
    [sides.right, l.x1, 1]
  ] as const) {
    if (from === undefined) continue;
    // Members and gable timbers are set into the wall so their outer faces stop SIDE_PROUD out.
    const memberFace = x - out * 0.03,
      seen = levels.slice(from),
      lit = Math.max(from, 1) < levels.length ? levels[Math.max(from, 1)] : undefined,
      window = lit && {
        u: (l.z0 + lit.z1) / 2,
        y: lit.y0 + 1.3,
        w: 0.6,
        h: 0.75
      };
    seen.forEach((level, i) => {
      const ground = from + i === 0,
        openings: WallOpening[] =
          window && level === lit
            ? [
                {
                  a: window.u - window.w / 2,
                  b: window.u + window.w / 2,
                  y0: window.y - window.h / 2,
                  y1: window.y + window.h / 2
                }
              ]
            : [];
      if (l.finish === "frame" && !(ground && l.stoneGround))
        k.framing("z", l.z0, level.z1, memberFace, out, level.y0, level.y1, openings, 1.6);
      else if (l.finish === "boarding" && k.high && !(ground && l.stoneGround))
        for (let u = l.z0 + 0.3; u < level.z1 - 0.1; u += 0.5)
          k.box(
            "board-batten",
            [x + out * 0.015, (level.y0 + level.y1) / 2, u],
            [0.03, level.y1 - level.y0, 0.06],
            "oak"
          );
      else if (k.high && !ground)
        k.box(
          "string-course",
          [x + out * 0.02, level.y0 + 0.05, (l.z0 + level.z1) / 2],
          [0.04, 0.1, level.z1 - l.z0],
          "stone"
        );
    });
    // Masonry and a stone ground storey: dressed quoins at the corners of the walls seen.
    if (k.high)
      for (const level of seen) {
        const stone = l.finish === "masonry" || (level === levels[0] && l.stoneGround);
        if (!stone) continue;
        for (let yy = level.y0, n = 0; yy < level.y1 - 0.2; yy += 0.36, n++)
          for (const [z, dir] of [
            [l.z0, 1],
            [level.z1, -1]
          ] as const) {
            const long = n % 2 === 0 ? 0.5 : 0.3;
            k.box("quoin", [x + out * 0.015, yy + 0.16, z + (dir * long) / 2], [0.03, 0.3, long], "stone");
          }
      }
    if (window) {
      k.box("side-window", [x + out * 0.005, window.y, window.u], [0.01, window.h, window.w], "dark");
      if (k.high) {
        const frame = l.finish === "masonry" ? "stone" : "oak";
        for (const s of [-1, 1]) {
          k.box(
            "side-window-jamb",
            [x + out * 0.02, window.y, window.u + s * (window.w / 2 + 0.04)],
            [0.04, window.h + 0.16, 0.08],
            frame
          );
          k.box(
            "side-window-head",
            [x + out * 0.02, window.y + s * (window.h / 2 + 0.04), window.u],
            [0.04, 0.08, window.w],
            frame
          );
        }
      }
    }
    // An eaves front's gable stands over the side; its frame is seen once the top storey is.
    if (l.ridge === "x") {
      const half = (front1 - l.z0) / 2,
        c = (front1 + l.z0) / 2;
      if (l.finish === "frame") k.gableFrame("x", x - out * 0.07, out, c, half, top, rise);
      else if (l.finish === "boarding" && k.high)
        for (let u = l.z0 + 0.3; u < front1 - 0.1; u += 0.5) {
          const h = rise * (1 - Math.abs(u - c) / half) - 0.05;
          if (h > 0.1) k.box("board-batten", [x + out * 0.015, top + h / 2, u], [0.03, h, 0.06], "oak");
        }
    }
  }
}

/** The Opus shop-house workhome of a spec (plan §4): street front only, no interior ledger. */
export function createOpusWorkhome(input: OpusWorkhomeSpec, quality: TradeQuality): CityStructureMeshes {
  return compactModel(buildOpusWorkhome(input, quality));
}
/** The model's kit parts before baking. */
function buildOpusWorkhome(input: OpusWorkhomeSpec, quality: TradeQuality): CityStructureMeshes {
  const l = opusWorkhomeLayout(input);
  if (kitWorkhome(l)) return buildKitWorkhome(l, quality);
  const spec = l.spec,
    k = new TradeKit(`opus-workhome-${spec.role}-${quality}`, quality === "high", streetHouseColors(l));
  const groundSurface: Surface = l.stoneGround ? "stone" : "plaster";
  // Ground storey: plinth, street front cut by the door and the shops, blank party walls.
  // An arched opening springs lower so its crown keeps the square head's height (plus a little).
  const spring = (o: OpusWorkhomeOpening, head: number) => head + 0.3 - archRise(o);
  const headOf = (head: number) => (l.arched ? head + 0.3 : head);
  const front: WallOpening[] = [
    { a: l.door.a, b: l.door.b, y0: -1, y1: headOf(DOOR_HEIGHT) },
    ...l.shops.map(o => ({ a: o.a, b: o.b, y0: SHOP_SILL, y1: headOf(SHOP_HEAD) }))
  ];
  groundShell(k, l, front, groundSurface);
  if (l.arched) {
    archHead(k, l.door, spring(l.door, DOOR_HEIGHT), l.z1);
    for (const o of l.shops) archHead(k, o, spring(o, SHOP_HEAD), l.z1);
  } else if (l.finish === "frame") k.framing("x", l.x0, l.x1, l.z1, 1, PLINTH, l.ground, front);
  streetDoor(k, l, headOf(DOOR_HEIGHT));
  for (const o of l.shops) shopWindow(k, l, o, headOf(SHOP_HEAD));
  raiseStreetHouse(
    k,
    l,
    Array.from({ length: spec.storeys - 1 }, () => l.upper)
  );
  sign(k, l);
  return k.finish();
}

/**
 * The shop-house is built on the house kit (house-kit.md §12, mv-blender-variable-kits.md V5): framed, boarded or
 * limewashed walls, square-headed shops or round-arched ones over a stone ground storey.
 */
export const kitWorkhome = (l: OpusStreetLayout) =>
  KIT_WALL_FINISHES[kitWorkhomeFinish(l)] !== undefined && (KIT_ARCHED_WORKHOMES || (!l.arched && !l.stoneGround));
/**
 * The round-arched shop-houses with a stone ground storey (Mediterranean, stone upland) on the kit too
 * (mv-blender-variable-kits.md V5); false puts them back on the workhome's own walls.
 */
const KIT_ARCHED_WORKHOMES = true;
const kitWorkhomeFinish = (l: OpusStreetLayout) =>
  l.finish === "boarding" ? "timber-boarding" : l.finish === "frame" ? "plaster-infill" : "limewash";

/** The kit's stall board: its top and its middle out from the wall (assets-src/models/house_parts.py, shop). */
const KIT_BOARD_TOP = 0.95,
  KIT_BOARD_OUT = 0.36,
  /** The middle of an arched bay's stone counter, out from the wall. */
  KIT_COUNTER_OUT = 0.22,
  KIT_OPEN_SIDE = 0.1,
  /** What the roof slab's thickness takes past its eaves line. */
  KIT_EAVES_SPARE = 0.03;

/**
 * The shop-house on the house kit, after the reference jettied house (docs/plan/jetty-house-reference.md): the kit
 * builds the walls, frame, jetty, roof, door, windows and the shop front at the layout's openings; the trade's goods
 * on the stall board and the sign come from the workhome's own kit.
 */
function buildKitWorkhome(l: OpusWorkhomeLayout, quality: TradeQuality): CityStructureMeshes {
  const spec = l.spec,
    { z1 } = l;
  const { house, options } = kitWorkhomeHouse(l, quality);
  // Goods stand on the stall board, or on an arched bay's stone counter (kitHouses.ts archedShop).
  const out = l.arched ? KIT_COUNTER_OUT : KIT_BOARD_OUT;
  const geometry = createKitHouseGeometry(house, "high", options);
  const k = new TradeKit(`opus-kit-workhome-${spec.role}-${quality}`, quality === "high", streetHouseColors(l));
  // The trade shows by its goods on the stall board (bv-workhome-facade-variation.md §4.4).
  if (spec.shop === "open")
    for (const o of l.shops)
      slots(o.a + 0.1, o.b - 0.1, 0.55, k.high ? 3 : 2).forEach((x, i) => {
        tradeGoods(k, spec.role, "counter", x, KIT_BOARD_TOP, z1 + out, i);
      });
  sign(k, l);
  const parts = k.finish();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "kit-house";
  parts.group.add(mesh);
  parts.pickables.push(mesh);
  return {
    ...parts,
    dispose: () => {
      parts.dispose();
      geometry.dispose();
      material.dispose();
    }
  };
}

/** The kit house a framed shop-house is drawn as: its plan, storeys and roof, and what the street front fixes. */
export function kitWorkhomeHouse(
  l: OpusWorkhomeLayout,
  quality: TradeQuality
): { house: PolygonHouseSpec; options: KitHouseOptions } {
  const spec = l.spec;
  return kitStreetHouse(
    l,
    quality,
    [l.ground, ...Array.from({ length: spec.storeys - 1 }, () => l.upper)],
    "retail",
    // The same windows and chimney whichever sides are seen (so a placement keeps its saved height) and whatever
    // the trade: the trade shows by its goods and sign, not by the house.
    opusWorkhomeSpecKey({ ...spec, sides: undefined, role: "tailoring" }),
    x0 => ({
      shops: l.shops.map(o => ({ a: o.a - x0, b: o.b - x0 })),
      shopsOpen: spec.shop === "open",
      arched: l.arched
    })
  );
}

/**
 * A street house of the Opus layouts (a shop-house, a guild house) on the house kit: its plan inside the walls, party
 * walls where no side is seen, eaves to the plot's margins, its storeys, roof and finish. `front` gives what its
 * street front fixes, from the front's first corner (x0).
 */
export function kitStreetHouse(
  l: OpusStreetLayout,
  quality: TradeQuality,
  storeys: readonly number[],
  groundUse: "retail" | "storage",
  seedKey: string,
  front: (x0: number) => Partial<KitHouseOptions>
): { house: PolygonHouseSpec; options: KitHouseOptions } {
  const spec = l.spec,
    { z0, z1 } = l;
  // A side left out of `sides` is a party wall, hidden by the neighbour (ce-workhome-exposed-sides.md).
  const openRight = spec.sides?.right !== undefined,
    openLeft = spec.sides?.left !== undefined;
  const partyWalls = [...(openRight ? [] : [1]), ...(openLeft ? [] : [3])];
  // A side wall seen from the street gets windows, whose sills stand proud: under a gable (only a verge's margin) it
  // steps in to keep them on the plot. Under the eaves the margin holds them, and the roof keeps its rise.
  const step = l.ridge === "x" ? KIT_OPEN_SIDE : 0;
  const x0 = l.x0 + (openLeft ? step : 0),
    x1 = l.x1 - (openRight ? step : 0);
  // Plan (x, y) is model (x, -z): the street front z1 is the ring's first edge.
  const footprint: Point[] = [
    [x0, -z1],
    [x1, -z1],
    [x1, -z0],
    [x0, -z0]
  ];
  // The eaves fill the plot's margins (the layout keeps them for the roof), over party walls too, as the Codex house
  // does; the front's is measured from the jettied upper storey.
  const halfW = spec.widthMeters / 2,
    halfD = spec.depthMeters / 2;
  const reach = [halfD - z1 - l.jetty, halfW - x1, z0 + halfD, x0 + halfW].map(m => Math.max(0, m - KIT_EAVES_SPARE));
  const floors = storeys.map((heightMeters, level) => ({
    level,
    use: level === 0 ? groundUse : ("residential" as const),
    heightMeters
  }));
  const house = {
    footprint,
    entrance: [(l.door.a + l.door.b) / 2, -z1],
    massing: {
      storeys: floors.length,
      floors,
      cellar: false,
      jettyMeters: l.jetty,
      eaveHeightMeters: floors.reduce((sum, floor) => sum + floor.heightMeters, 0),
      baseElevationMeters: 0,
      tint: 1,
      wall: "timber-frame",
      roof: {
        form: "gable",
        pitchDeg: l.pitch,
        ridgeAzimuth: l.ridge === "x" ? 0 : Math.PI / 2,
        material: l.cover === "thatch" ? "thatch" : l.cover === "stone" ? "slate" : "tile",
        partyWalls
      }
    },
    appearance: {
      version: 1,
      profileId: spec.culture,
      wallPaletteId: l.colors.wall,
      roofPaletteId: l.colors.roof,
      framePaletteId: l.colors.frame,
      shadeBin: spec.shade,
      wallFinish: kitWorkhomeFinish(l)
    }
  } as PolygonHouseSpec;
  // Low keeps the doors, windows, shop and chimney (so it stands as tall as High) without the frame's infill.
  return {
    house,
    options: {
      reach,
      jettyLevels: 1,
      lean: quality === "low",
      seed: hashString(seedKey),
      ...front(x0),
      ...(l.stoneGround ? { groundFinish: "stone" as const, groundWall: l.colors.plinth } : {})
    }
  };
}

const heights = new Map<string, number>();
/** Height of a spec's model from its base (the same at Low and High), as CE saves it with the placement. */
export function opusWorkhomeHeight(spec: OpusWorkhomeSpec): number {
  const key = opusWorkhomeSpecKey(spec);
  let result = heights.get(key);
  if (result === undefined) {
    result = uncompactedModelHeight(buildOpusWorkhome(spec, "low"));
    heights.set(key, result);
  }
  return result;
}
