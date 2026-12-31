import type { FortificationFile, FortificationMaterialInfo } from "@/buildings/fortifications/fortificationManifest";
import manifestJson from "./fortFacilityManifest.json";

/**
 * The fort's parts built in Blender (docs/plan/ce-meshless-fort-interior-facilities.md §7): what
 * scripts/buildFortFacilityAssets.mjs wrote to public/models/fort-facilities/. A part is drawn in the shared materials
 * its meshes name: this manifest's roofs and plaster, or the town walls' masonry and timber.
 */
export interface FortFacilityLod {
  name: string;
  triangles: number;
  /** One mesh per shared material; a coarse LOD may do without some. */
  meshes: Record<string, { node: string; triangles: number }>;
}

export interface FortFacilityPart extends FortificationFile {
  id: string;
  /** A building's catalogue width, height and depth (x, y, z), metres; the works have none. */
  size?: [number, number, number];
  /** Finest first. */
  lods: FortFacilityLod[];
  bounds: { min: [number, number, number]; max: [number, number, number] };
  blender: string;
  seed: number;
}

export interface FortFacilityManifest {
  version: 1;
  ktx: string;
  materials: Record<
    string,
    Pick<FortificationMaterialInfo, "tileMeters" | "seed"> & {
      textures: Record<"color" | "normal" | "orm", FortificationFile>;
    }
  >;
  parts: FortFacilityPart[];
}

/** Triangle limits per LOD: LOD0, LOD1, LOD2. */
export const FORT_FACILITY_TRIANGLE_BUDGETS = [22000, 6000, 1800] as const;

/**
 * The same for a show castle (`show.*`): a whole castle in one part, and one at most in most cities. Chambord, with its
 * roofscape, is by far the largest; the others stay under 65,000.
 */
export const SHOW_CASTLE_TRIANGLE_BUDGETS = [100000, 22000, 5500] as const;

/** Upper limit for everything under public/models/fort-facilities; a city loads only the parts it draws. */
export const FORT_FACILITY_FILES_LIMIT_BYTES = 36 * 1024 * 1024;

export const FORT_FACILITY_MANIFEST = manifestJson as unknown as FortFacilityManifest;

const PARTS = new Map(FORT_FACILITY_MANIFEST.parts.map(part => [part.id, part]));

export function fortFacilityPart(id: string): FortFacilityPart | undefined {
  return PARTS.get(id);
}
