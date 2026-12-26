import * as THREE from "three";
import type { TownWallStyle } from "@/buildings/fortifications/townWallStyle";
import { type CurtainPath, type CurtainStation, curtainStations } from "./townWallCurtain";

/**
 * Timber curtains swept along the wall line (docs/plan/timber-town-walls.md): a row of upright pointed logs, either
 * alone on raking props (a plain palisade) or carrying a boarded fighting walk on posts. Logs and poles map the
 * shared `palisade-log` tile as assets-src/fortifications/timber.py does, so the curtain matches its gates and towers.
 */

export interface PalisadeProfile {
  /** Key of the manifest's shared materials. */
  material: string;
  /** Height of the shoulder of the logs above the wall's top level, and of the sharpened end over it. */
  rise: number;
  tip: number;
  /** A fighting walk at the wall's top level behind the logs; without one the logs stand on raking props. */
  walk: boolean;
}

export const PLAIN_PALISADE: PalisadeProfile = { material: "palisade-log", rise: 0.1, tip: 0.35, walk: false };
export const WALKED_PALISADE: PalisadeProfile = { material: "palisade-log", rise: 1.15, tip: 0.35, walk: true };

export const PALISADE_PROFILES: Partial<Record<TownWallStyle, PalisadeProfile>> = {
  "timber-palisade": PLAIN_PALISADE,
  "timber-towered": WALKED_PALISADE
};

const LOG_PITCH = 0.3;
const LOG_COURSES = 4;
/** Metres of a log's length to one repeat of the tile: longer than any log, so its butt joint never shows. */
const LOG_TILE_METERS = 6;
const LOG_SIDES = 6;
/** Logs stand this far into the ground, so a slope between two stations shows no gap under them. */
const SUNK_METERS = 0.3;
const BAY_METERS = 3;
const DECK_THICKNESS = 0.1;

/** A stable draw in [0, 1) for the `i`-th timber of a run. */
function draw(i: number, salt: number): number {
  const x = Math.sin((i + 1) * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

class Timbers {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  colors: number[] = [];
  indices: number[] = [];

  vertex(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, tone: number): number {
    this.positions.push(p.x, p.y, p.z);
    this.normals.push(n.x, n.y, n.z);
    this.uvs.push(u, v);
    this.colors.push(tone, tone * 0.985, tone * 0.965);
    return this.positions.length / 3 - 1;
  }

  /** A round timber from `start` to `end`; `tip` sharpens its last metres, else its end is sawn flat. */
  pole(start: THREE.Vector3, end: THREE.Vector3, radius: number, course: number, tone: number, tip = 0): void {
    const axis = new THREE.Vector3().subVectors(end, start);
    const length = axis.length();
    if (length < 1e-3) return;
    axis.divideScalar(length);
    const side = new THREE.Vector3()
      .crossVectors(axis, Math.abs(axis.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0))
      .normalize();
    const up = new THREE.Vector3().crossVectors(axis, side);
    const shoulder = Math.max(0, length - tip);
    const u = shoulder / LOG_TILE_METERS;
    const out = Array.from({ length: LOG_SIDES + 1 }, (_, k) => {
      const angle = (2 * Math.PI * k) / LOG_SIDES;
      return new THREE.Vector3().addScaledVector(side, Math.cos(angle)).addScaledVector(up, Math.sin(angle));
    });
    // Round the girth and back again within one course of the tile, so no joint of the tile shows.
    const v = (k: number) => (course + 0.06 + 0.88 * (1 - Math.abs((2 * k) / LOG_SIDES - 1))) / LOG_COURSES;
    const at = (along: number, k: number) => start.clone().addScaledVector(axis, along).addScaledVector(out[k], radius);
    const first = this.positions.length / 3;
    for (let k = 0; k <= LOG_SIDES; k++) {
      this.vertex(at(0, k), out[k], 0, v(k), tone);
      this.vertex(at(shoulder, k), out[k], u, v(k), tone);
    }
    for (let k = 0; k < LOG_SIDES; k++) {
      const a = first + k * 2;
      this.indices.push(a, a + 2, a + 3, a, a + 3, a + 1);
    }
    // The sharpened or sawn end shows fresher wood.
    const pale = Math.min(1, tone * 1.15);
    const slant = tip > 0 ? radius / tip : 1;
    const apex = tip > 0 ? end : start.clone().addScaledVector(axis, shoulder);
    for (let k = 0; k < LOG_SIDES; k++) {
      const normal =
        tip > 0
          ? new THREE.Vector3()
              .addVectors(out[k], out[k + 1])
              .normalize()
              .addScaledVector(axis, slant)
              .normalize()
          : axis;
      const a = this.vertex(at(shoulder, k), normal, u, v(k), pale);
      this.vertex(at(shoulder, k + 1), normal, u, v(k + 1), pale);
      this.vertex(apex, normal, length / LOG_TILE_METERS, (v(k) + v(k + 1)) / 2, pale);
      this.indices.push(a, a + 1, a + 2);
    }
  }

  /** A flat face with its corners counter-clockwise seen from the side `facing` points to. */
  face(corners: readonly THREE.Vector3[], uv: readonly [number, number][], facing: THREE.Vector3, tone: number): void {
    const normal = new THREE.Vector3()
      .subVectors(corners[1], corners[0])
      .cross(new THREE.Vector3().subVectors(corners[2], corners[0]))
      .normalize();
    const turned = normal.dot(facing) < 0;
    if (turned) normal.negate();
    const a = this.positions.length / 3;
    corners.forEach((corner, i) => {
      this.vertex(corner, normal, uv[i][0], uv[i][1], tone);
    });
    this.indices.push(...(turned ? [a, a + 2, a + 1, a, a + 3, a + 2] : [a, a + 1, a + 2, a, a + 2, a + 3]));
  }

  geometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

const place = (at: CurtainStation, offset: number, y: number) =>
  new THREE.Vector3(at.x + at.nx * offset, y, at.z + at.nz * offset);

/** The timber curtain of one run, with the attributes of `curtainGeometry`; `halfWidth` is half the plan's width. */
export function palisadeGeometry(path: CurtainPath, halfWidth: number, profile: PalisadeProfile): THREE.BufferGeometry {
  const timbers = new Timbers();
  const count = Math.max(1, Math.round(path.total / LOG_PITCH));
  const pitch = path.total / count;
  const radius = pitch / 2;
  // With a walk the logs are the wall's field face; alone they stand on its centre line, as the gate's wings do.
  const line = profile.walk ? halfWidth - radius : 0;
  // Neighbours touch across the flats of their hexagons, so no light shows between them.
  const touching = radius / Math.cos(Math.PI / LOG_SIDES);
  for (let i = 0; i < count; i++) {
    const at = path.at(pitch * (i + 0.5));
    const foot = place(at, line + (draw(i, 1) - 0.5) * 0.03, at.base - SUNK_METERS);
    const head = foot.clone().setY(at.top + profile.rise + profile.tip + (draw(i, 2) - 0.5) * 0.2);
    const tone = 0.74 + 0.26 * draw(i, 3);
    const course = Math.floor(draw(i, 4) * LOG_COURSES);
    timbers.pole(foot, head, touching * (1.01 + 0.08 * draw(i, 5)), course, tone, profile.tip);
  }
  const bays = Math.max(1, Math.round(path.total / BAY_METERS));
  const inset = Math.min(0.3, path.total / 4);
  const frames = Array.from({ length: bays + 1 }, (_, i) => path.at(inset + ((path.total - 2 * inset) * i) / bays));
  const between = (offset: number, height: (at: CurtainStation) => number, thickness: number, salt: number) => {
    for (let i = 0; i < bays; i++) {
      const [a, b] = [frames[i], frames[i + 1]];
      timbers.pole(place(a, offset, height(a)), place(b, offset, height(b)), thickness, (i + salt) % LOG_COURSES, 0.85);
    }
  };
  if (!profile.walk) {
    const back = line - radius - 0.08;
    between(back, at => at.base + 0.9, 0.08, 0);
    between(back, at => at.top - 0.6, 0.08, 1);
    frames.forEach((at, i) => {
      const foot = place(at, Math.max(-halfWidth, line - 1.15), at.base - 0.1);
      timbers.pole(foot, place(at, back, at.top - 0.7), 0.09, i % LOG_COURSES, 0.82);
    });
    return timbers.geometry();
  }
  const outer = line - radius,
    inner = -halfWidth,
    post = inner + 0.12;
  frames.forEach((at, i) => {
    timbers.pole(place(at, post, at.base - SUNK_METERS), place(at, post, at.top + 1), 0.11, i % LOG_COURSES, 0.88);
    // The bearer under the walk and a knee brace from the post.
    const under = at.top - DECK_THICKNESS - 0.09;
    timbers.pole(place(at, inner - 0.15, under), place(at, outer, under), 0.09, (i + 1) % LOG_COURSES, 0.8);
    timbers.pole(place(at, post, at.top - 1.3), place(at, Math.min(outer, post + 1), under), 0.07, 2, 0.8);
  });
  between(post, at => at.top + 0.95, 0.06, 2);
  between(post, at => at.top + 0.5, 0.05, 3);
  // The deck: planks along the walk.
  const stations = curtainStations(path).map(s => ({ s, at: path.at(s) }));
  const boards = 1.2;
  for (let i = 0; i < stations.length - 1; i++) {
    const [a, b] = [stations[i], stations[i + 1]];
    const [u0, u1] = [a.s / LOG_TILE_METERS, b.s / LOG_TILE_METERS];
    for (const [drop, up] of [
      [0, 1],
      [DECK_THICKNESS, -1]
    ] as const)
      timbers.face(
        [
          place(a.at, inner, a.at.top - drop),
          place(b.at, inner, b.at.top - drop),
          place(b.at, outer, b.at.top - drop),
          place(a.at, outer, a.at.top - drop)
        ],
        [
          [u0, inner / boards],
          [u1, inner / boards],
          [u1, outer / boards],
          [u0, outer / boards]
        ],
        new THREE.Vector3(0, up, 0),
        up > 0 ? 0.95 : 0.6
      );
    timbers.face(
      [
        place(a.at, inner, a.at.top - DECK_THICKNESS),
        place(b.at, inner, b.at.top - DECK_THICKNESS),
        place(b.at, inner, b.at.top),
        place(a.at, inner, a.at.top)
      ],
      [
        [u0, 0.04],
        [u1, 0.04],
        [u1, 0.12],
        [u0, 0.12]
      ],
      new THREE.Vector3(-a.at.nx, 0, -a.at.nz),
      0.85
    );
  }
  return timbers.geometry();
}
