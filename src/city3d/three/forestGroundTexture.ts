import * as THREE from "three";
import {
  abs,
  cross,
  dFdx,
  dFdy,
  diffuseColor,
  float,
  length,
  max,
  mix,
  normalize,
  positionLocal,
  smoothstep,
  texture as tslTexture,
  uniform,
  vec2
} from "three/tsl";
import { ROCK_SLOPE } from "@/city-editor/generators/terrainField/constants";
import type { ForestPlan } from "@/city-editor/types/contracts/forest";
import type { CityDocument, Point } from "@/city-editor/types/document";

/** A cover painted on the ground: its linear colour, and in alpha where it lies. */
export interface GroundCover {
  map: THREE.DataTexture;
  /** Metres along a side of the square the map covers, about the plan's centre. */
  extent: number;
}

const mapSize = (extent: number) => Math.min(1024, Math.max(128, 2 ** Math.ceil(Math.log2(extent / 2))));

/** Visits the stretches of a map's pixel rows inside a region, each row read along `lines` evenly spaced lines. */
function regionSpans(
  rings: readonly (readonly Point[])[],
  size: number,
  extent: number,
  lines: number,
  visit: (row: number, from: number, to: number) => void
): void {
  const pixels = rings.map(ring => ring.map(([x, y]): Point => [(x / extent + 0.5) * size, (y / extent + 0.5) * size]));
  let low = Infinity,
    high = -Infinity;
  for (const [, y] of pixels[0]) {
    low = Math.min(low, y);
    high = Math.max(high, y);
  }
  const first = Math.max(0, Math.ceil(low * lines - 0.5));
  const last = Math.min(size * lines - 1, Math.floor(high * lines - 0.5));
  for (let line = first; line <= last; line++) {
    const y = (line + 0.5) / lines;
    const crossings: number[] = [];
    for (const ring of pixels)
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i],
          b = ring[(i + 1) % ring.length];
        if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y))
          crossings.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
    crossings.sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) visit(Math.floor(line / lines), crossings[i], crossings[i + 1]);
  }
}

function coverTexture(data: Uint8Array<ArrayBuffer>, size: number, name: string): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.name = name;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Lines read in each row of a land cover's pixels, for an even edge. */
const EDGE_LINES = 4;

/** One colour over regions about the plan's centre. The colour fills the whole map, so that its edges do not darken. */
export function createLandCover(
  regions: readonly { outer: readonly Point[]; holes: readonly (readonly Point[])[] }[],
  color: string,
  extent: number
): GroundCover {
  const size = mapSize(extent),
    data = new Uint8Array(size * size * 4),
    { r, g, b } = new THREE.Color(color),
    pixel = [r, g, b].map(v => Math.round(v * 255)),
    // The share of each pixel that lies in the regions; those that meet inside a pixel add up.
    share = new Float32Array(size * size);
  for (const { outer, holes } of regions)
    regionSpans([outer, ...holes], size, extent, EDGE_LINES, (row, from, to) => {
      const end = Math.min(size, to);
      for (let column = Math.max(0, Math.floor(from)); column < end; column++)
        share[row * size + column] += (Math.min(end, column + 1) - Math.max(from, column)) / EDGE_LINES;
    });
  for (let i = 0; i < share.length; i++) {
    data.set(pixel, i * 4);
    data[i * 4 + 3] = Math.round(Math.min(1, share[i]) * 255);
  }
  return { map: coverTexture(data, size, "ce-land-cover"), extent };
}

/** A bounded, plan-space ground-cover mask shared by every terrain chunk. No extra surface geometry. */
export function createForestGroundTexture(
  document: CityDocument,
  plan: ForestPlan,
  /** Linear; the density's summer green without it. */
  cover?: THREE.Color,
  /** What covers the ground outside the forest; of the same extent. */
  around?: GroundCover
): THREE.DataTexture {
  const extent = document.frame.extentMeters;
  const size = mapSize(extent);
  const data = around ? new Uint8Array(around.map.image.data as Uint8Array) : new Uint8Array(size * size * 4);
  const color = cover ?? new THREE.Color(document.forestSettings?.density === "sparse" ? "#85966a" : "#60734b");
  for (const region of plan.regions)
    regionSpans([region.outer, ...region.holes], size, extent, 1, (row, from, to) => {
      const end = Math.min(size, Math.ceil(to - 0.5));
      for (let column = Math.max(0, Math.ceil(from - 0.5)); column < end; column++) {
        const offset = (row * size + column) * 4;
        const hash = Math.imul(column + 1, 73856093) ^ Math.imul(row + 1, 19349663);
        const shade = 0.92 + (((hash >>> 0) % 1024) / 1024) * 0.16;
        data[offset] = Math.round(color.r * shade * 255);
        data[offset + 1] = Math.round(color.g * shade * 255);
        data[offset + 2] = Math.round(color.b * shade * 255);
        data[offset + 3] = 255;
      }
    });
  return coverTexture(data, size, "ce-forest-ground");
}

/**
 * Linear red of a relief's own vertex colours (`vectorTerrainMesh`) from which a land cover gives way, and at which bare
 * rock is all there is: slopes of about 0.95 and 1.15. Unlike the slope of the drawn face, read from the difference
 * between pixels, it does not fail on faces seen edge-on, where specks of bare ground would show.
 */
export const ROCK_RED = { from: 0.5, to: 0.3 } as const;

/** Blend the cover into the terrain's existing Lambert material, before lighting and shadows. */
export function applyForestGroundTexture(
  material: THREE.MeshLambertMaterial,
  texture: THREE.DataTexture,
  extent: number,
  /** Where rock stays bare: by the slope of the drawn face, or by the ground's vertex colours (`ROCK_RED`). */
  rock: "face" | "colour" = "face"
): void {
  const soft =
    rock === "face"
      ? "1.0 - smoothstep(ceForestRockSlope.x, ceForestRockSlope.y, ceSlope)"
      : `smoothstep(${ROCK_RED.to}, ${ROCK_RED.from}, diffuseColor.r)`;
  material.onBeforeCompile = shader => {
    shader.uniforms.ceForestGround = { value: texture };
    shader.uniforms.ceForestExtent = { value: extent };
    shader.uniforms.ceForestRockSlope = { value: new THREE.Vector2(ROCK_SLOPE * 0.9, ROCK_SLOPE * 1.1) };
    shader.vertexShader = `varying vec2 ceGroundPoint;\nvarying vec3 ceGroundPosition;\n${shader.vertexShader}`.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nceGroundPoint = vec2(position.x, -position.z);\nceGroundPosition = position;"
    );
    shader.fragmentShader =
      `uniform sampler2D ceForestGround;\nuniform float ceForestExtent;\nuniform vec2 ceForestRockSlope;\nvarying vec2 ceGroundPoint;\nvarying vec3 ceGroundPosition;\n${shader.fragmentShader}`.replace(
        "#include <color_fragment>",
        `#include <color_fragment>\nvec4 ceCover = texture2D(ceForestGround, ceGroundPoint / ceForestExtent + 0.5);\n// Use the geometric surface normal, so smoothed vertex normals cannot green a cliff.\nvec3 ceSurfaceNormal = normalize(cross(dFdx(ceGroundPosition), dFdy(ceGroundPosition)));\nfloat ceSlope = length(ceSurfaceNormal.xz) / max(abs(ceSurfaceNormal.y), 0.0001);\nceCover.a *= ${soft};\ndiffuseColor.rgb = mix(diffuseColor.rgb, ceCover.rgb, ceCover.a);`
      );
  };
  material.customProgramCacheKey = () => `ce-forest-ground-v3-${rock}`;
  // WebGPURenderer copies this method onto the node material. It runs after vertex colors,
  // matching the GLSL mix, which WebGL still applies through onBeforeCompile above.
  const coverMap = tslTexture(texture);
  const extentNode = uniform(extent);
  const rockSlope = uniform(new THREE.Vector2(ROCK_SLOPE * 0.9, ROCK_SLOPE * 1.1));
  (material as THREE.MeshLambertMaterial & { setupDiffuseColor?: (builder: unknown) => void }).setupDiffuseColor =
    function (this: object, builder: unknown) {
      const inherited = Object.getPrototypeOf(this).setupDiffuseColor as
        | ((this: object, builder: unknown) => void)
        | undefined;
      inherited?.call(this, builder);
      const point = vec2(positionLocal.x, positionLocal.z.negate());
      const sample = coverMap.sample(point.div(extentNode).add(0.5));
      const surface = normalize(cross(dFdx(positionLocal), dFdy(positionLocal)));
      const slope = length(surface.xz).div(max(abs(surface.y), float(0.0001)));
      const soft =
        rock === "face"
          ? float(1).sub(smoothstep(rockSlope.x, rockSlope.y, slope))
          : smoothstep(ROCK_RED.to, ROCK_RED.from, diffuseColor.r);
      const weight = sample.a.mul(soft);
      diffuseColor.rgb.assign(mix(diffuseColor.rgb, sample.rgb, weight));
    };
}
