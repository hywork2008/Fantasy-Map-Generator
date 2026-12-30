import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import partsHigh from "@/buildings/blender/models/rear-works-parts.high.json";
import partsLow from "@/buildings/blender/models/rear-works-parts.low.json";
import { compactModel } from "@/buildings/compactModel";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import {
  type OpusRearWorksLayout,
  type OpusRearWorksSpec,
  opusRearWorksLayout,
  rearWorksColors,
  rearWorksRoom,
  rearWorksShed,
  shedSurface
} from "./opusRearWorks";
import { TradeKit, type TradeQuality } from "./opusTradeKit";

interface PartData {
  positions: number[];
  normals: number[];
  colors: number[];
}
type Parts = Record<string, PartData>;

/** Fittings placed in the layout's frame: part name, position, stretch along x/y/z and turn about y. */
class Fittings {
  readonly pieces: THREE.BufferGeometry[] = [];
  constructor(private readonly parts: Parts) {}
  place(name: string, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, turn = 0) {
    const data = this.parts[name];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(data.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(data.normals, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(data.colors, 3));
    geometry.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn),
        new THREE.Vector3(sx, sy, sz)
      )
    );
    // A mirrored part turns its faces inside out; put their winding back.
    if (sx * sy * sz < 0) {
      const p = geometry.getAttribute("position").array as Float32Array,
        n = geometry.getAttribute("normal").array as Float32Array,
        c = geometry.getAttribute("color").array as Float32Array;
      for (let i = 0; i < p.length; i += 9)
        for (const a of [p, n, c])
          for (let k = 0; k < 3; k++) [a[i + 3 + k], a[i + 6 + k]] = [a[i + 6 + k], a[i + 3 + k]];
    }
    this.pieces.push(geometry);
  }
}

/** A stack from the ground to `top`, `w` x `d` across. */
const stack = (f: Fittings, x: number, z: number, top: number, w: number, d: number) =>
  f.place("chimney", x, 0, z, w, top, d);
/** The yard's middle across the plot, away from the hearth side. */
const yard = (l: OpusRearWorksLayout, inset: number) => ({
  x: -l.side * Math.max(0, (l.x1 - l.x0) / 2 - inset),
  z: (l.z1 + l.yard) / 2
});

function baking(f: Fittings, l: OpusRearWorksLayout, ridge: number, high: boolean) {
  const r = rearWorksRoom(l),
    span = r.b - r.a,
    depth = r.front - r.back,
    big = Math.max(1.2, Math.min(2.7, span - 0.5, depth - 1.4)),
    small = span - big >= 1.6 ? Math.min(1.4, span - big - 0.3) : 0;
  const oven = (x: number, d: number) => {
    const z = r.back + d / 2 + 0.1;
    f.place("oven", x, 0, z, d / 2, 1, d / 2);
    return z;
  };
  const bigX = r.hearth - r.s * (big / 2 + 0.1),
    bigZ = oven(bigX, big);
  if (small) oven(bigX - r.s * (big / 2 + 0.2 + small / 2), small);
  stack(f, bigX, bigZ - big / 2 + 0.15, ridge + 0.4, 0.45, 0.4);
  if (span - big > 1.1) f.place("kneading", r.far + r.s * 0.5, 0, r.front - 0.5);
  else f.place("kneading", (r.a + r.b) / 2, 0, l.z1 + 0.6, 1, 1, 0.5, Math.PI / 2);
  if (high) f.place("peel", r.far + r.s * 0.12, 0, r.back + 0.2);
  const y = yard(l, 0.8);
  f.place("woodstack", y.x, 0, y.z, Math.min(1.6, l.x1 - l.x0 - 0.6) / 1.6, 1, 1);
}

function cutlery(f: Fittings, l: OpusRearWorksLayout, ridge: number) {
  const r = rearWorksRoom(l),
    hx = r.hearth - r.s * 0.6,
    hz = r.back + 0.5;
  f.place("forge", hx, 0, hz);
  stack(f, hx, hz - 0.15, ridge + 0.4, 0.5, 0.45);
  if (r.b - r.a > 2.4) f.place("bellows", hx - r.s * 1.0, 0, hz, r.s);
  f.place("anvil", hx, 0, hz + 1.3);
  f.place("tub", hx - r.s * 0.9, 0, hz + 1.4);
  const g = yard(l, 0.9);
  f.place("grind", g.x, 0, g.z);
  if (l.x1 - l.x0 > 3) f.place("woodstack", g.x + l.side * 1.3, 0, g.z, 0.5, 0.39, 1);
}

function metalwares(f: Fittings, l: OpusRearWorksLayout, ridge: number, high: boolean) {
  const r = rearWorksRoom(l),
    fx = r.hearth - r.s * 0.55,
    fz = r.back + 0.55;
  f.place("furnace", fx, 0, fz);
  stack(f, fx, fz - 0.2, ridge + 0.4, 0.45, 0.4);
  if (r.b - r.a > 2.4) f.place("bellows", fx - r.s * 0.95, 0, fz, r.s);
  const bx = (r.a + r.b) / 2 + r.s * -0.2,
    bz = r.front - 0.6,
    bw = Math.min(2.2, r.b - r.a - 0.4);
  f.place("table", bx, 0, bz, bw);
  const count = high ? 5 : 3;
  for (let i = 0; i < count; i++) {
    const x = bx - bw / 2 + 0.25 + ((bw - 0.5) * i) / Math.max(1, count - 1);
    f.place(i % 2 ? "mould" : "flagon", x, 0.85, bz);
  }
  const c = yard(l, 0.8);
  f.place("heap", c.x, 0, c.z, 1.2, 0.9, 1);
  f.place("tub", c.x + l.side * 1.1, 0, c.z);
}

function glazing(f: Fittings, l: OpusRearWorksLayout, ridge: number, high: boolean) {
  const r = rearWorksRoom(l),
    tw = Math.min(2.4, r.b - r.a - 0.6),
    tx = (r.a + r.b) / 2 - r.s * 0.2,
    tz = r.front - 0.8;
  f.place("table", tx, 0, tz, tw, 1, 1.0 / 0.6);
  const panels = high ? 3 : 2;
  for (let i = 0; i < panels; i++)
    f.place("panel", tx - tw / 2 + 0.4 + ((tw - 0.8) * i) / Math.max(1, panels - 1), 0.85, tz);
  const sx = r.hearth - r.s * 0.45,
    sz = r.back + 0.45;
  f.place("stove", sx, 0, sz);
  stack(f, sx, sz - 0.1, ridge + 0.4, 0.35, 0.3);
  f.place("came_rack", r.far - r.s * 0.15, 0, (r.back + r.front) / 2);
  const c = yard(l, 0.8);
  f.place("crate", c.x, 0, c.z);
  if (high) f.place("crate", c.x + l.side * 0.8, 0, c.z, 0.86, 0.83, 0.9);
  if (l.x1 - l.x0 > 3.4) f.place("cullet", c.x + l.side * 1.6, 0, c.z, 0.7, 0.4, 0.6);
}

function chandlery(f: Fittings, l: OpusRearWorksLayout, ridge: number, high: boolean) {
  const r = rearWorksRoom(l),
    hx = r.hearth - r.s * 0.6,
    hz = r.back + 0.5;
  f.place("copper", hx, 0, hz);
  stack(f, hx, hz - 0.15, ridge + 0.4, 0.5, 0.45);
  const fx = (r.a + r.b) / 2 - r.s * 0.4,
    fw = Math.min(1.8, r.b - r.a - 1.4),
    fz = r.front - 0.7;
  if (fw > 0.6) f.place("dipping", fx, 0, fz, fw / 1.8);
  const b = yard(l, 0.7);
  f.place("barrel", b.x, 0, b.z);
  if (high) f.place("barrel", b.x + l.side * 0.75, 0, b.z);
}

function fishmongery(f: Fittings, l: OpusRearWorksLayout, _ridge: number, high: boolean) {
  const r = rearWorksRoom(l),
    bz = r.back + 0.35;
  // Herring tuns laid along the back wall, a second tier where the shed is wide.
  const tuns = Math.max(1, Math.min(high ? 4 : 3, Math.floor((r.b - r.a - 1.4) / 0.68)));
  for (let i = 0; i < tuns; i++) f.place("tun", r.hearth - r.s * (0.35 + i * 0.68), 0, bz, 1, 1, 1, Math.PI / 2);
  if (high && tuns > 1) f.place("tun", r.hearth - r.s * 0.69, 0.6, bz, 1, 1, 1, Math.PI / 2);
  f.place("saltbin", r.far + r.s * 0.45, 0, r.back + 0.5);
  const tw = Math.min(2.0, r.b - r.a - 0.6),
    tx = (r.a + r.b) / 2,
    tz = r.front - 0.55;
  f.place("table", tx, 0, tz, tw, 1, 0.7 / 0.6);
  const n = high ? 5 : 2;
  for (let i = 0; i < n; i++) f.place("fish", tx - tw / 2 + 0.3 + ((tw - 0.6) * i) / Math.max(1, n - 1), 0.85, tz);
  const pw = Math.min(2.4, r.b - r.a - 0.4);
  f.place("rack", tx, 0, l.z1 - 0.4, pw / 2.4);
  const y = yard(l, 0.7);
  f.place("tub", y.x, 0, y.z, 1.2, 1, 1.2);
  if (l.x1 - l.x0 > 3.4) f.place("barrel", y.x + l.side * 0.8, 0, y.z);
}

function butchery(f: Fittings, l: OpusRearWorksLayout, _ridge: number, high: boolean) {
  const r = rearWorksRoom(l),
    hz = r.back + 0.7,
    span = r.b - r.a;
  f.place("beam", (r.a + r.b) / 2, 0, hz, span);
  const sides = span > 3.4 ? 2 : 1;
  for (let i = 0; i < sides; i++) f.place("beef", r.hearth - r.s * (0.5 + i * 0.8), 0, hz);
  f.place("windlass", r.far + r.s * 0.55, 0, hz);
  f.place("block", r.far + r.s * 0.6, 0, r.front - 0.6);
  if (span > 2.8) f.place("block", r.hearth - r.s * 0.6, 0, r.front - 0.5, 0.9, 0.98, 0.9);
  if (span > 3.4) f.place("scald", (r.a + r.b) / 2, 0, r.front - 0.55, Math.min(1.6, span - 2.2) / 1.6);
  const y = yard(l, 0.7);
  f.place("offal_tub", y.x, 0, y.z);
  if (l.x1 - l.x0 > 3.4 || high) f.place("tub", y.x + l.side * 0.85, 0, y.z);
}

const FITTINGS = { baking, cutlery, metalwares, glazing, chandlery, fishmongery, butchery } as const;

/**
 * The rear works with Blender-built fittings (docs/plan/mv-blender-models.md §50, mv-blender-variable-kits.md V4): the
 * shed and yard as the layout builds them in the street's colours, the trade's furnace, oven, benches and stock from
 * the Blender parts (assets-src/models/rearparts.py) placed and stretched to the same layout.
 */
export function createBlenderRearWorks(input: OpusRearWorksSpec, quality: TradeQuality): CityStructureMeshes {
  const l = opusRearWorksLayout(input),
    high = quality === "high",
    k = new TradeKit(`blender-rear-works-${l.spec.trade}-${quality}`, high, rearWorksColors(l));
  const ridge = rearWorksShed(k, l, shedSurface(l), l.spec.trade === "baking");
  k.box("yard-ground", [0, 0.02, (l.z1 + l.yard) / 2], [l.x1 - l.x0 + 0.5, 0.04, l.yard - l.z1], "earth");
  const shed = compactModel(k.finish());
  const fittings = new Fittings((high ? partsHigh : partsLow) as unknown as Parts);
  FITTINGS[l.spec.trade](fittings, l, ridge, high);
  const geometry = mergeGeometries(fittings.pieces)!;
  for (const piece of fittings.pieces) piece.dispose();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "rear-works-fittings";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  shed.group.add(mesh);
  return {
    group: shed.group,
    pickables: [...shed.pickables, mesh],
    dispose() {
      shed.dispose();
      geometry.dispose();
      material.dispose();
    }
  };
}
