import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import partsHigh from "@/buildings/blender/models/harbor-crane-parts.high.json";
import partsLow from "@/buildings/blender/models/harbor-crane-parts.low.json";
import { createModelAssembly, type ModelPartFactory } from "@/buildings/modelParts";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";
import {
  checkedHarborCraneDimensions,
  DEFAULT_HARBOR_CRANE_DIMENSIONS,
  type HarborCraneDimensions
} from "./harborCraneDimensions";

/**
 * The harbour cranes on Blender parts (docs/plan/mv-blender-variable-kits.md §4.2b): the plinth, the cross sills with
 * their struts, the treadwheel or hand winch, the post's cap, the sheave and the hook are fixed parts
 * (assets-src/models/crane.py); the post, the jib, its strut and the ropes are stretched to the crane's reach, sheave
 * height and hook height, which CE sets from the quay's cargo plan. Its four parts are the CE crane's: foundation,
 * frame, drive and tackle; the sheave is the mesh `jib-pulley`, centred at the reach and the sheave height.
 */
export const BLENDER_HARBOR_CRANE_AUTHOR = "Claude Opus 5.5" as const;

interface PartData {
  positions: number[];
  normals: number[];
  colors: number[];
}
type PartName = keyof typeof partsHigh;
type Parts = Record<PartName, PartData>;
type V = readonly [number, number, number];

/** The fixed parts' own positions (crane.py): the treadwheel's axle and the winch's drum. */
/** The treadwheel's drum stands on its axle in the jib's plane (z = 0), the wheel to one side (crane.py treadwheel). */
const WHEEL = { x: -2.0, y: 1.95, drum: 0.24 },
  WINCH = { x: -1.6, y: 1.05 };
/** The sills' top, where the post stands, and the cap's fairlead over the post. */
/** How far the sheave's centre stands out beyond the jib's end (crane.py jib_head). */
const JIB_HEAD = 0.42;
const POST_FOOT = 0.92,
  FAIRLEAD = { x: -0.24, y: 0.32 },
  SHEAVE_RADIUS = 0.23;

/** Geometries of placed parts, merged into one mesh. */
class Pieces {
  readonly list: THREE.BufferGeometry[] = [];
  constructor(private readonly parts: Parts) {}
  /** A part through a matrix. */
  put(name: PartName, matrix: THREE.Matrix4) {
    const data = this.parts[name];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(data.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(data.normals, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(data.colors, 3));
    geometry.applyMatrix4(matrix);
    this.list.push(geometry);
  }
  at(name: PartName, x: number, y: number, z: number) {
    this.put(name, new THREE.Matrix4().makeTranslation(x, y, z));
  }
  /** A unit part laid along `axis` (its own +x or +y), turned and stretched from a to b. */
  between(name: PartName, axis: "x" | "y", a: V, b: V) {
    const from = new THREE.Vector3(...a),
      d = new THREE.Vector3(...b).sub(from);
    const length = d.length();
    const own = axis === "x" ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const turn = new THREE.Quaternion().setFromUnitVectors(own, d.normalize());
    const stretch = axis === "x" ? new THREE.Vector3(length, 1, 1) : new THREE.Vector3(1, length, 1);
    this.put(name, new THREE.Matrix4().compose(from, turn, stretch));
  }
  mesh(name: string): THREE.Mesh {
    const geometry = mergeGeometries(this.list)!;
    for (const piece of this.list) piece.dispose();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.name = name;
    return mesh;
  }
}

function meshes(name: string, list: THREE.Mesh[]): CityStructureMeshes {
  const group = new THREE.Group();
  group.name = name;
  for (const mesh of list) group.add(mesh);
  return {
    group,
    pickables: list,
    dispose() {
      for (const mesh of list) {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    }
  };
}

/** Where the crane's timbers and ropes run for its dimensions. */
function rig(treadwheel: boolean, d: HarborCraneDimensions) {
  const top = d.pulleyHeight;
  // The jib ends short of the sheave, which stands out in front of it between iron cheek plates (jib-head), so the
  // rope runs over the sheave clear of the timber; the jib rises from its heel behind the post.
  const tip: V = [d.reach - JIB_HEAD, top + 0.02, 0];
  const heel: V = [-0.55, top - 0.25, 0];
  const postTop = heel[1] + 0.55;
  const along = (t: number): V => [heel[0] + (tip[0] - heel[0]) * t, heel[1] + (tip[1] - heel[1]) * t, 0];
  const strutFoot: V = [0.2, Math.max(1.6, top * 0.4), 0];
  // The rope leaves the top of its drum in the jib's plane.
  const drum: V = treadwheel ? [WHEEL.x, WHEEL.y + WHEEL.drum, 0] : [WINCH.x, WINCH.y + 0.28, 0];
  return { top, tip, heel, postTop, strutFoot, strutHead: along(0.5), drum };
}

/**
 * The cranes: the medieval post crane with a treadwheel (`true`) or a hand winch (`false`), or the Roman treadwheel
 * crane on shear legs (`"roman"`).
 */
export type BlenderCraneKind = boolean | "roman";
const craneId = (kind: BlenderCraneKind) =>
  kind === "roman" ? "harbor-roman-crane" : kind ? "harbor-treadwheel-crane" : "harbor-winch-crane";

/** The four parts of a Blender harbour crane, each built on its own (as CE's ledger lists them). */
export function blenderHarborCranePartFactories(
  kind: BlenderCraneKind,
  dimensions: HarborCraneDimensions = DEFAULT_HARBOR_CRANE_DIMENSIONS,
  level: "low" | "high" = "high",
  id = craneId(kind)
): ModelPartFactory[] {
  const d = checkedHarborCraneDimensions({ ...dimensions, showCargo: false });
  const parts = (level === "high" ? partsHigh : partsLow) as unknown as Parts;
  if (kind === "roman") return romanCranePartFactories(d, parts, level, id);
  const treadwheel = kind;
  const r = rig(treadwheel, d);
  const part = (role: string, create: () => CityStructureMeshes): ModelPartFactory => ({
    id: `${id}:${role}`,
    role,
    quality: level,
    author: BLENDER_HARBOR_CRANE_AUTHOR,
    create
  });
  return [
    part("foundation", () => {
      const p = new Pieces(parts);
      p.at("plinth", 0, 0, 0);
      return meshes("crane-foundation", [p.mesh("crane-plinth")]);
    }),
    part("frame", () => {
      const p = new Pieces(parts);
      p.at("sills", 0, 0, 0);
      p.put(
        "post",
        new THREE.Matrix4().compose(
          new THREE.Vector3(0, POST_FOOT, 0),
          new THREE.Quaternion(),
          new THREE.Vector3(1, r.postTop - POST_FOOT, 1)
        )
      );
      p.at("cap", 0, r.postTop, 0);
      p.between("beam", "x", r.heel, r.tip);
      // The cheek plates from the jib's end out to the sheave's pin, turned with the jib.
      const slope = Math.atan2(r.tip[1] - r.heel[1], r.tip[0] - r.heel[0]);
      p.put(
        "jib-head",
        new THREE.Matrix4().compose(
          new THREE.Vector3(d.reach, d.pulleyHeight, 0),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), slope),
          new THREE.Vector3(1, 1, 1)
        )
      );
      p.between("beam", "x", r.strutFoot, r.strutHead);
      return meshes("crane-frame", [p.mesh("crane-timbers")]);
    }),
    part("drive", () => {
      const p = new Pieces(parts);
      p.at(treadwheel ? "treadwheel" : "winch", 0, 0, 0);
      return meshes("crane-drive", [p.mesh(treadwheel ? "treadwheel" : "hand-winch")]);
    }),
    part("tackle", () => {
      const p = new Pieces(parts);
      const fairlead: V = [FAIRLEAD.x, r.postTop + FAIRLEAD.y, 0];
      const over: V = [FAIRLEAD.x + 0.18, r.postTop + FAIRLEAD.y + 0.18, 0];
      p.between("rope", "y", r.drum, fairlead);
      p.between("rope", "y", over, [d.reach, d.pulleyHeight + SHEAVE_RADIUS, 0]);
      const tackle = p.mesh("crane-tackle");
      // The fall comes down under the sheave's centre, where CE's plan draws it, to the hook's block.
      const hoist = new Pieces(parts);
      hoist.between("rope", "y", [d.reach, d.hookHeight, 0], [d.reach, d.pulleyHeight, 0]);
      const hook = new Pieces(parts);
      hook.at("hook", d.reach, d.hookHeight, 0);
      const sheave = new Pieces(parts);
      sheave.at("sheave", d.reach, d.pulleyHeight, 0);
      return meshes("crane-tackle", [
        tackle,
        hoist.mesh("vertical-hoist-rope"),
        hook.mesh("lifting-hook"),
        sheave.mesh("jib-pulley")
      ]);
    })
  ];
}

/**
 * The Roman treadwheel crane (magna rota) on its shear legs: two raking legs from sole timbers on the plinth meet over
 * the sheave at the reach, held back by two stays; the treadwheel stands behind them and the rope runs to the head and
 * down through a compound pulley (polyspastos) of three falls to the hook. After the crane of the Haterii relief
 * (Rome, c. 100) and Vitruvius, De architectura X.2 (the polyspastos worked by a drum or a wheel).
 */
function romanCranePartFactories(
  d: HarborCraneDimensions,
  parts: Parts,
  level: "low" | "high",
  id: string
): ModelPartFactory[] {
  const part = (role: string, create: () => CityStructureMeshes): ModelPartFactory => ({
    id: `${id}:${role}`,
    role,
    quality: level,
    author: BLENDER_HARBOR_CRANE_AUTHOR,
    create
  });
  const head: V = [d.reach, d.pulleyHeight + SHEAVE_RADIUS + 0.25, 0];
  const legs = [-1.5, 1.5];
  const lowerBlock = d.hookHeight + 0.45;
  return [
    part("foundation", () => {
      const p = new Pieces(parts);
      p.at("plinth", 0, 0, 0);
      return meshes("crane-foundation", [p.mesh("crane-plinth")]);
    }),
    part("frame", () => {
      const p = new Pieces(parts);
      for (const z of legs) {
        // A sole timber on the plinth under each leg, and the leg raking out to the head.
        p.between("beam", "x", [-1.2, 0.36, z], [1.6, 0.36, z]);
        p.between("beam", "x", [0.6, 0.4, z], [head[0], head[1], z * 0.08]);
      }
      // A ledger across the legs at a third of their height keeps them apart.
      const at = (t: number, z: number): V => [
        0.6 + (head[0] - 0.6) * t,
        0.4 + (head[1] - 0.4) * t,
        z + (z * 0.08 - z) * t
      ];
      p.between("beam", "x", at(0.33, legs[0]), at(0.33, legs[1]));
      return meshes("crane-frame", [p.mesh("crane-timbers")]);
    }),
    part("drive", () => {
      const p = new Pieces(parts);
      p.at("treadwheel", 0, 0, 0);
      return meshes("crane-drive", [p.mesh("treadwheel")]);
    }),
    part("tackle", () => {
      const p = new Pieces(parts);
      // The stays from the head back to the plinth's rear corners, and the hauling rope from the wheel's axle.
      for (const z of legs) p.between("rope", "y", [-3.5, 0.24, z * 1.2], [head[0], head[1], 0]);
      p.between("rope", "y", [WHEEL.x, WHEEL.y + WHEEL.drum, 0], [d.reach - SHEAVE_RADIUS, d.pulleyHeight, 0]);
      // The polyspastos: two falls beside the middle one, between the sheave and the lower block.
      for (const dx of [-0.14, 0.14])
        p.between("rope", "y", [d.reach + dx, lowerBlock, 0], [d.reach + dx, d.pulleyHeight, 0]);
      p.at("sheave", d.reach, lowerBlock, 0);
      const tackle = p.mesh("crane-tackle");
      const hoist = new Pieces(parts);
      hoist.between("rope", "y", [d.reach, d.hookHeight, 0], [d.reach, d.pulleyHeight, 0]);
      const hook = new Pieces(parts);
      hook.at("hook", d.reach, d.hookHeight, 0);
      const sheave = new Pieces(parts);
      sheave.at("sheave", d.reach, d.pulleyHeight, 0);
      return meshes("crane-tackle", [
        tackle,
        hoist.mesh("vertical-hoist-rope"),
        hook.mesh("lifting-hook"),
        sheave.mesh("jib-pulley")
      ]);
    })
  ];
}

/** A harbour crane on Blender parts for its dimensions (the study's when none are given), without cargo. */
export function createBlenderHarborCrane(
  kind: BlenderCraneKind,
  dimensions?: HarborCraneDimensions,
  level: "low" | "high" = "high"
) {
  const id = craneId(kind);
  return createModelAssembly(id, blenderHarborCranePartFactories(kind, dimensions, level, id));
}
