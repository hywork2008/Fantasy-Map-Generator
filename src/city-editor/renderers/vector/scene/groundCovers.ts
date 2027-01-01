import * as THREE from "three";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorLandUseClass } from "@/city-editor/types/vector/landUse";
import type { GroundCoverKind, GroundCovers, GroundLook } from "@/city3d/three/groundCoverMaterials";
import type { VectorRenderSurface } from "../renderDataTypes";
import { groundLookOf } from "./groundLooks";

type Offset = { factor: number; units: number };
/** Pieces of one mesh lie within a square this wide, so that what is out of sight is not drawn. */
const TILE_METERS = 512;

interface Piece {
  geometry: THREE.BufferGeometry;
  lift: number;
  index: number;
  angle: number;
}

/** The direction of a ring's longest side, radians: the rows of a bed run along it. */
export function longestSide(ring: readonly Point[]): number {
  let longest = 0,
    angle = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length <= longest) return;
    longest = length;
    // Plan y runs against the scene's z.
    angle = Math.atan2(a[1] - b[1], b[0] - a[0]);
  });
  return angle;
}

/** Marks a whole mesh as one look of the ground, with the direction of its rows at each vertex. */
export function markCover(
  geometry: THREE.BufferGeometry,
  index: number,
  angles?: readonly number[]
): THREE.BufferGeometry {
  const count = geometry.getAttribute("position").count,
    cover = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    cover[i * 2] = index;
    cover[i * 2 + 1] = angles?.[i] ?? 0;
  }
  geometry.setAttribute("cover", new THREE.BufferAttribute(cover, 2));
  return geometry;
}

function joined(pieces: readonly Piece[]): THREE.BufferGeometry {
  let vertices = 0,
    corners = 0;
  for (const { geometry } of pieces) {
    const count = geometry.getAttribute("position").count;
    vertices += count;
    corners += geometry.index?.count ?? count;
  }
  const position = new Float32Array(vertices * 3),
    normal = new Float32Array(vertices * 3),
    cover = new Float32Array(vertices * 2),
    index = new Uint32Array(corners);
  let v = 0,
    c = 0;
  for (const piece of pieces) {
    const { geometry, lift } = piece,
      from = geometry.getAttribute("position"),
      count = from.count;
    position.set(from.array, v * 3);
    normal.set(geometry.getAttribute("normal").array, v * 3);
    for (let i = v; i < v + count; i++) {
      position[i * 3 + 1] += lift;
      cover[i * 2] = piece.index;
      cover[i * 2 + 1] = piece.angle;
    }
    if (geometry.index) {
      const own = geometry.index.array;
      for (let i = 0; i < own.length; i++) index[c + i] = own[i] + v;
      c += own.length;
    } else for (let i = 0; i < count; i++) index[c++] = v + i;
    v += count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(position, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  out.setAttribute("cover", new THREE.BufferAttribute(cover, 2));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}

/** The ground surfaces of one scene, gathered into a few meshes. */
export class SceneGround {
  private readonly batches = new Map<string, { kind: GroundCoverKind; offset?: Offset; pieces: Piece[] }>();

  constructor(
    private readonly covers: GroundCovers,
    readonly land: VectorLandUseClass,
    readonly winter: number,
    private readonly japaneseMonth?: number
  ) {}

  material(kind: GroundCoverKind, offset?: Offset): THREE.Material {
    return this.covers.material(kind, offset);
  }

  index(look: GroundLook): number {
    return this.covers.index(look);
  }

  /** Takes a surface's geometry, in the scene's own place but for `lift`, to be drawn with the others; false if it is no ground. */
  add(
    surface: VectorRenderSurface,
    outer: readonly Point[],
    geometry: THREE.BufferGeometry,
    lift: number,
    offset?: Offset
  ): boolean {
    const found = groundLookOf(surface, this.land, this.winter, this.japaneseMonth);
    if (!found) return false;
    const { kind, look } = found,
      [x, y] = outer[0],
      key = `${kind}:${offset?.units ?? 0}:${Math.floor(x / TILE_METERS)},${Math.floor(y / TILE_METERS)}`,
      batch = this.batches.get(key) ?? { kind, offset, pieces: [] };
    this.batches.set(key, batch);
    batch.pieces.push({ geometry, lift, index: this.index(look), angle: look.beds ? longestSide(outer) : 0 });
    return true;
  }

  /** The meshes of what was taken. They are not picked: the surfaces' own, hidden, are. */
  meshes(): THREE.Mesh[] {
    const meshes = [...this.batches.values()].map(({ kind, offset, pieces }) => {
      const mesh = new THREE.Mesh(joined(pieces), this.material(kind, offset));
      mesh.name = `ce-ground-${kind}`;
      mesh.raycast = () => {};
      mesh.userData.castsNoShadow = true;
      return mesh;
    });
    this.batches.clear();
    return meshes;
  }
}
