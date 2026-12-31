import manifestJson from "./fortificationManifest.json";

/**
 * Town wall parts built in Blender (docs/plan/town-wall-period-variants.md §5.4): what
 * scripts/buildFortificationAssets.mjs wrote to public/models/fortifications/. The 2D plan reads footprints from
 * here without loading any model; the 3D view loads the files it names.
 */

/** Where the curtain meets a part, in the part frame: +Y up, +Z toward the field, the curtain centre line at z = 0. */
export interface FortificationCurtainSocket {
  name: string;
  kind: "curtain";
  side: "left" | "right";
  position: [number, number, number];
  curtainWidth: number;
  walkHeight: number;
}

/** A gate's road passage, centred on the part origin: its clear width at the ground and height to the springing. */
export interface FortificationPassageSocket {
  name: string;
  kind: "passage";
  side: "centre";
  position: [number, number, number];
  passageWidth: number;
  clearHeight: number;
  /** Carriageways side by side (a Roman double gate has 2, split by a pier on the centre line); default 1. */
  lanes?: number;
}

export type FortificationSocket = FortificationCurtainSocket | FortificationPassageSocket;

export interface FortificationFile {
  /** Relative to the fortification models folder. */
  file: string;
  bytes: number;
  sha256: string;
}

export interface FortificationLodInfo {
  name: string;
  node: string;
  triangles: number;
  vertices: number;
}

export interface FortificationPartInfo extends FortificationFile {
  id: string;
  style: string;
  /** `water-gate`: a bay over a river, its heights from the water; `fixture`: a grate, windlass or boom of one. */
  kind: "tower" | "gate" | "water-gate" | "fixture";
  /** Key of `FortificationManifest.materials`. */
  material: string;
  /** Finest first. `node` is the glTF node name. */
  lods: FortificationLodInfo[];
  /** Timberwork (hoardings, roofs) in a second shared material: one mesh per LOD beside the masonry one. */
  trim?: { material: string; lods: FortificationLodInfo[] };
  sockets: FortificationSocket[];
  /** Ground plan in the part frame, [x, z] with +z toward the field. */
  footprint: [number, number][];
  /** Bounds of the finest LOD in the part frame. */
  bounds: { min: [number, number, number]; max: [number, number, number] };
  blender: string;
  seed: number;
  sources: { title: string; url: string }[];
}

export interface FortificationMaterialInfo {
  /** Real size, in metres, of one repeat of the maps; every part's UVs use it. */
  tileMeters: number;
  blender: string;
  seed: number;
  textures: Record<"color" | "normal" | "orm", FortificationFile & { pngBytes: number }>;
}

export interface FortificationManifest {
  version: 2;
  ktx: string;
  materials: Record<string, FortificationMaterialInfo>;
  parts: FortificationPartInfo[];
}

/** Triangle budgets per LOD (§5.5, fixed after the P0 measurement): LOD0, LOD1, LOD2. */
export const FORTIFICATION_TRIANGLE_BUDGETS: Record<FortificationPartInfo["kind"], readonly number[]> = {
  tower: [8000, 2500, 300],
  gate: [15000, 5000, 600],
  "water-gate": [3000, 1000, 200],
  fixture: [1500, 500, 150]
};

/** Upper limit for everything under public/models/fortifications (§4.3); past it, consider Git LFS. */
export const FORTIFICATION_FILES_LIMIT_BYTES = 20 * 1024 * 1024;

export const FORTIFICATION_MANIFEST = manifestJson as unknown as FortificationManifest;

export function fortificationPart(id: string): FortificationPartInfo | undefined {
  return FORTIFICATION_MANIFEST.parts.find(part => part.id === id);
}
