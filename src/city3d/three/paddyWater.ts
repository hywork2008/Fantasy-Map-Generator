import * as THREE from "three";
import {
  attribute,
  cameraPosition,
  dot,
  float,
  floor,
  fract,
  fwidth,
  length,
  mix,
  mx_noise_float,
  mx_noise_vec3,
  normalize,
  positionGeometry,
  positionWorld,
  reflect,
  sin,
  smoothstep,
  transformNormalToView,
  varying,
  vec2,
  vec3
} from "three/tsl";
import { MeshStandardNodeMaterial, type Node } from "three/webgpu";
import { BANK_METERS, PADDY_WATER_METERS, SHALLOWS_METERS } from "./paddyPlan";

/** Linear, the sky's over 1 as the scene's light takes some off again: the mud seen through a hand's breadth of water, and
 * wet and dark at its edge; the sky low, high and its clouds; a bank's mirror image; young rice. */
const MUD = [0.19, 0.127, 0.056] as const,
  WET = [0.07, 0.048, 0.024] as const,
  SKY = { low: [0.9, 1.1, 1.3], high: [0.17, 0.56, 0.86], cloud: [1.15, 1.2, 1.26] } as const,
  BANK = [0.06, 0.075, 0.022] as const,
  PLANTS = [0.13, 0.25, 0.045] as const;
/** Mirrored straight from above, and along the water: in between one sees the mud near by and the sky further off. */
const MIRROR = { least: 0.02, most: 0.96 } as const;
/** The steepest a ripple gets, as a slope, in still air and in a puff of wind. */
const RIPPLE = { still: 0.012, puff: 0.055 } as const;
/** How much the mirrored clouds show. */
const CLOUDS = 0.55;
/** One bunch of seedlings to a square this wide, metres. */
const SPACING = 0.34;

/**
 * Shallow water over mud, without a texture or a second drawing of the scene. What tells it from ice: nothing pale lies on
 * the surface itself. The sky it mirrors, a gradient with some clouds, is looked up along the mirrored ray, so that it runs
 * on from paddy to paddy and moves with the camera; ripples draw it out into thin streaks; near by one looks through to the
 * mud. The bank's image comes from the bank's height and distance (`paddyWaterSurface`). The view is drawn on demand, so
 * that the ripples stand still. A share of it is hidden by seedlings: bunches near the camera, a green tinge further off.
 */
export function paddyWaterMaterial(
  seedlings: number,
  /** The depth offset of the ground surfaces round it on relief. */
  groundOffset = 0
): THREE.Material {
  const material = new MeshStandardNodeMaterial({
      metalness: 0,
      side: THREE.DoubleSide,
      polygonOffset: groundOffset !== 0,
      polygonOffsetFactor: groundOffset / 2,
      polygonOffsetUnits: groundOffset
    }),
    p = varying(positionGeometry.xz),
    bank = varying(attribute<"vec4">("bank", "vec4")),
    own = bank.w,
    noise = (at: Node<"vec2">) => fract(sin(dot(at, vec2(12.9898, 78.233))).mul(43758.5453)),
    /** The width of a pixel on the water, along its longer side. */
    pixel = length(fwidth(p)),
    wind = smoothstep(-0.05, 0.35, mx_noise_float(p.div(17).add(own.mul(0.6)))),
    /** Slopes of ripples of a size, gone where a pixel takes in several of them. */
    ripples = (meters: number, turn: number): Node<"vec2"> =>
      mx_noise_vec3(vec2(p.x.add(p.y.mul(turn)), p.y.sub(p.x.mul(turn))).div(meters)).xy.mul(
        smoothstep(meters * 0.25, meters * 0.9, pixel).oneMinus()
      ),
    tilt = ripples(0.16, 0.3)
      .add(ripples(0.55, -0.4).mul(0.8))
      .add(ripples(1.9, 0.15).mul(0.7))
      .mul(mix(float(RIPPLE.still), float(RIPPLE.puff), wind)),
    normal = normalize(vec3(tilt.x, 1, tilt.y)),
    view = normalize(positionWorld.sub(cameraPosition)),
    ray = reflect(view, normal),
    low = dot(view, normal).abs().oneMinus(),
    mirror = low
      .mul(low)
      .mul(low)
      .mul(MIRROR.most - MIRROR.least)
      .add(MIRROR.least),
    // Ripples too far off to be seen turn the water to a higher, bluer part of the sky.
    up = ray.y.abs().add(wind.mul(0.1)),
    clouds = smoothstep(0.08, 0.5, mx_noise_float(ray.xz.div(ray.y.abs().add(0.18)).mul(1.1).add(4.2))).mul(
      smoothstep(0.04, 0.3, up)
    ),
    sky = mix(mix(vec3(...SKY.low), vec3(...SKY.high), smoothstep(0, 0.6, up)), vec3(...SKY.cloud), clouds.mul(CLOUDS)),
    // The mirrored ray meets the bank if it is still lower than the bank's top where it gets there.
    outward = dot(ray.xz, bank.xy).max(0.001),
    reached = bank.z.div(outward).mul(ray.y.abs()),
    top = BANK_METERS - PADDY_WATER_METERS,
    banked = smoothstep(top * 1.15, top * 0.7, reached)
      .mul(smoothstep(SHALLOWS_METERS, SHALLOWS_METERS * 0.6, bank.z))
      .mul(smoothstep(0, 0.05, dot(ray.xz, bank.xy))),
    // Clods under the water, and silt some paddies have had stirred up.
    clods = mx_noise_float(p.div(0.8)).mul(smoothstep(0.1, 0.5, pixel).oneMinus()),
    mud = vec3(...MUD).mul(clods.mul(0.1).add(wind.mul(0.1)).add(own.mul(0.5)).add(0.75)),
    pool = mix(mud, mix(sky, vec3(...BANK), banked.mul(0.9)), mirror),
    // The water's edge wanders on the bank's foot.
    edge = smoothstep(0.02, 0.14, bank.z.add(clods.mul(0.08)).sub(0.03)),
    water = mix(vec3(...WET), pool, edge);
  material.normalNode = transformNormalToView(normal);
  material.roughnessNode = mix(float(0.5), float(0.09), edge);
  if (seedlings > 0) {
    const cells = p.div(SPACING),
      cell = floor(cells),
      away = vec2(noise(cell), noise(cell.add(7.3)))
        .sub(0.5)
        .mul(0.5),
      radius = Math.sqrt(seedlings / Math.PI),
      bunch = smoothstep(radius, radius * 0.6, length(fract(cells).sub(0.5).sub(away))),
      blur = smoothstep(0.25, 0.8, length(fwidth(cells))),
      // At a low angle the plants stand before one another.
      share = float(seedlings).mul(0.75).mul(low.add(1)).min(0.95);
    material.colorNode = mix(water, vec3(...PLANTS), mix(bunch.mul(0.9), share, blur));
  } else material.colorNode = water;
  return material;
}
