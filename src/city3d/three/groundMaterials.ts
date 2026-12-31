import * as THREE from "three";
import {
  attribute,
  cameraPosition,
  cos,
  float,
  length,
  mix,
  modelWorldMatrix,
  normalGeometry,
  normalize,
  positionGeometry,
  positionWorld,
  sin,
  smoothstep,
  texture,
  transformNormalToView,
  uniform,
  varying,
  vec2,
  vec3,
  vec4
} from "three/tsl";
import { MeshLambertNodeMaterial, type Node } from "three/webgpu";
import { CROP_ASSET_MANIFEST } from "@/buildings/landscape/cropAssetManifest";
import type { TurfKind } from "./cropPeriod";
import { STAND_FADE } from "./cropPlanSettings";
import { weedMaterial } from "./cropWeedMaterials";
import { witheredGrass } from "./groundWinter";

/** The relief a picture's alpha stands for, metres, a little more than it was made with: the light is soft. */
const RELIEF = { soil: 0.16, turf: 0.1 } as const;
/** Linear multipliers: the pictures hold the shade between clods and blades as well. */
const GAIN = { soil: 2.6, turf: 3.1, clods: 1.6 } as const;
/** Light left on the soil among standing corn, and at its open edge. */
const UNDER_CORN = { deep: 0.5, edge: 0.8 } as const;
/** Height a crop's soil gains with the distance on relief: a share of it, and the most in metres, under every canopy. */
const FLOOR_LIFT = { share: 0.01, most: 0.3 } as const;
/** What the soil's mean colour is multiplied by among standing corn. */
export const SOIL_UNDER_CORN = GAIN.soil * UNDER_CORN.deep;
/** Far away the ground nears the pale colours the plan gives it: metres, and a linear tint. */
export const AIRY = { start: 50, end: 500, tint: [1.22, 1.24, 1.3] } as const;
/** The mean the turf's thickness is brought to. */
export const TURF_MEAN_THICKNESS = 0.43;
/** Trodden soil shows through the headland's grass where the coarse patches are thinnest. */
const BARE = { from: 0.2, to: 0.36, most: 0.55 } as const;

/** Ground trodden bare: its grass by the thickness of the turf. */
const TRODDEN = { from: 0.45, to: 0.75, most: 0.88 } as const;

export interface GroundMaterials {
  /** The ploughed ridges of the fallow, weedy in patches. */
  soil: THREE.Material;
  /** The same soil at the feet of a crop. */
  floor: THREE.Material;
  /** The headlands' grass, laid over the arable's own flat surface. */
  turf: THREE.Material;
  clods: THREE.Material;
  weeds: THREE.Material;
  weedModels: THREE.Material;
  /** How far the grass and the weeds have withered, 0..1. */
  winter: { value: number };
}

export function groundMaterials(
  maps: Record<"plants" | "soil" | "turf", THREE.Texture>,
  alphaToCoverage: boolean,
  /** The depth offset of the flat surfaces these lie on or take the place of. */
  groundOffset = 0,
  /** What the turf covers: the meadow is so wide that even a larger copy of its picture would be seen to repeat. */
  cover: TurfKind = "headland"
): GroundMaterials {
  const info = CROP_ASSET_MANIFEST.ground,
    winter = uniform(0),
    wither = (colour: Node<"vec3">) => mix(colour, witheredGrass(colour), winter),
    soilMeters = info.textures.soil.meters[0],
    turfMeters = info.textures.turf.meters[0],
    soilMean = vec3(...(info.textures.soil.meanColour as [number, number, number])),
    offset = {
      polygonOffset: groundOffset !== 0,
      polygonOffsetFactor: groundOffset / 2,
      polygonOffsetUnits: groundOffset
    };

  /** The world normal tilted by the picture's heights; its mip levels level it out with the distance. */
  const tilted = (map: THREE.Texture, at: Node<"vec2">, along: Node<"vec2">, meters: number, relief: number) => {
    const step = 2 / info.textures.soil.width,
      here = texture(map, at).a,
      slope = relief / (step * meters),
      u = texture(map, at.add(vec2(step, 0)))
        .a.sub(here)
        .mul(slope),
      v = texture(map, at.add(vec2(0, step)))
        .a.sub(here)
        .mul(slope),
      flat = vec2(along.x.mul(u).sub(along.y.mul(v)), along.y.mul(u).add(along.x.mul(v))),
      up = varying(normalGeometry);
    return normalize(transformNormalToView(normalize(vec3(up.x.sub(flat.x), up.y, up.z.sub(flat.y)))));
  };
  const away = () => length(cameraPosition.sub(positionWorld));
  const airy = () => mix(vec3(1, 1, 1), vec3(...AIRY.tint), smoothstep(AIRY.start, AIRY.end, away()));
  /** The turf's thickness, brought to its mean. */
  const thick = (height: Node<"float">) => height.mul(TURF_MEAN_THICKNESS / info.textures.turf.meanHeight!);
  /** The turf picture read coarsely: thick and thin patches some metres and some tens of metres across. */
  const patchesAt = (p: Node<"vec2">) =>
    thick(
      texture(maps.turf, p.div(37))
        .level(float(5))
        .a.mul(0.6)
        .add(texture(maps.turf, p.div(149)).level(float(6)).a.mul(0.4))
    );

  /** Where a second, turned and larger copy of the turf is read. */
  const turnedTurf = (p: Node<"vec2">) =>
    vec2(p.x.mul(0.8).sub(p.y.mul(0.6)), p.x.mul(0.6).add(p.y.mul(0.8))).div(turfMeters * 2.7);

  /** A third copy, larger again and turned the other way. */
  const wideTurf = (p: Node<"vec2">) =>
    vec2(p.x.mul(0.38).add(p.y.mul(0.925)), p.y.mul(0.38).sub(p.x.mul(0.925))).div(turfMeters * 6.1);

  // `crop`: tint and the strip's number with, as its fraction, how green it is. `push`: the strip's direction, and how far
  // across to the ridge's crown (0 furrow).
  const ploughed = (under: boolean) => {
    const material = new MeshLambertNodeMaterial(under ? {} : offset),
      crop = attribute<"vec4">("crop", "vec4"),
      push = attribute<"vec4">("push", "vec4"),
      along = varying(push.xy),
      strip = varying(crop.w).add(0.0005),
      p = varying(positionGeometry.xz),
      serial = strip.floor(),
      at = vec2(p.x.mul(along.x).add(p.y.mul(along.y)), p.y.mul(along.x).sub(p.x.mul(along.y)))
        .div(soilMeters)
        .add(vec2(serial.mul(0.37), serial.mul(0.61))),
      fine = texture(maps.soil, at),
      crown = varying(push.z);
    if (under) {
      // The flat surfaces' depth offset would cover it, and one of its own would draw facets seen edge-on through the
      // stalks: the further off, the higher it lies among them.
      if (groundOffset) {
        const distance = modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz.sub(cameraPosition).length();
        material.positionNode = positionGeometry.add(vec3(0, distance.mul(FLOOR_LIFT.share).min(FLOOR_LIFT.most), 0));
      }
      const straw = varying(crop.xyz),
        light = mix(float(UNDER_CORN.deep), float(UNDER_CORN.edge), varying(push.w));
      material.colorNode = fine.rgb.mul(straw).mul(light).mul(GAIN.soil);
      return material;
    }
    const broad = texture(maps.soil, at.mul(0.23)).rgb.div(soilMean),
      turf = texture(maps.turf, p.div(turfMeters)),
      patches = patchesAt(p),
      // Further off a larger copy hides that the picture repeats.
      grass = mix(turf.rgb, texture(maps.turf, turnedTurf(p)).rgb, smoothstep(8, 50, away()).mul(0.7)),
      green = strip.fract(),
      // Weeds come up first in the damp furrow, and between the clods rather than on them.
      weedy = smoothstep(
        0.5,
        0.76,
        patches.add(green.mul(0.34)).add(crown.oneMinus().mul(0.1)).add(turf.a.sub(fine.a).mul(0.35)).sub(0.12)
      ),
      earth = fine.rgb
        .mul(mix(vec3(1, 1, 1), broad, 0.55))
        .mul(varying(crop.xyz))
        .mul(crown.mul(0.55).add(0.58));
    material.colorNode = mix(earth.mul(GAIN.soil), wither(grass.mul(GAIN.turf)), weedy.mul(0.85)).mul(airy());
    material.normalNode = tilted(maps.soil, at, along, soilMeters, RELIEF.soil);
    return material;
  };

  const turf = new MeshLambertNodeMaterial({ side: THREE.DoubleSide, ...offset });
  {
    const p = varying(positionGeometry.xz),
      at = p.div(turfMeters),
      fine = texture(maps.turf, at),
      broad = texture(maps.turf, turnedTurf(p)),
      patches = patchesAt(p),
      ridged = texture(maps.soil, p.div(soilMeters * 1.3)).rgb,
      // Feet level the plough's ridges: two crossing copies and the mean leave the clods without the rows.
      soil =
        cover === "trodden"
          ? ridged
              .add(texture(maps.soil, vec2(p.y, p.x.negate()).div(soilMeters * 2.9)).rgb)
              .mul(0.25)
              .add(soilMean.mul(0.5))
          : ridged,
      bare = smoothstep(BARE.from, BARE.to, patches.add(thick(fine.a).sub(TURF_MEAN_THICKNESS).mul(0.2)))
        .oneMinus()
        .mul(BARE.most)
        // Feet leave little of the grass, in tufts where it is thickest.
        .max(
          cover === "trodden" ? smoothstep(TRODDEN.from, TRODDEN.to, thick(fine.a)).oneMinus().mul(TRODDEN.most) : 0
        ),
      // Late summer has bleached the thin grass.
      sere = mix(vec3(1.16, 1.02, 1), vec3(0.96, 1, 1), smoothstep(0.38, 0.5, patches)),
      near = mix(fine.rgb, broad.rgb, smoothstep(8, 50, away()).mul(0.45).add(0.25)),
      // The three together even out the marks of each.
      grass = (
        cover === "meadow" ? mix(near, texture(maps.turf, wideTurf(p)).rgb, smoothstep(5, 60, away()).mul(0.55)) : near
      )
        .mul(patches.mul(0.8).add(0.65))
        .mul(sere);
    turf.colorNode = mix(wither(grass.mul(GAIN.turf)), soil.mul(GAIN.soil * 1.08), bare).mul(airy());
    turf.normalNode = tilted(maps.turf, at, vec2(1, 0), turfMeters, RELIEF.turf);
  }

  const clods = new MeshLambertNodeMaterial({ side: THREE.DoubleSide });
  {
    const place = attribute<"vec4">("clumpPlace", "vec4"),
      shape = attribute<"vec4">("clumpShape", "vec4"),
      tint = attribute<"vec3">("clumpTint", "vec3"),
      c = cos(place.w),
      s = sin(place.w),
      turn = (p: Node<"vec3">) => vec3(p.x.mul(c).add(p.z.mul(s)), p.y, p.z.mul(c).sub(p.x.mul(s))),
      distance = modelWorldMatrix.mul(vec4(place.xyz, 1)).xyz.sub(cameraPosition).length(),
      grown = float(1).sub(smoothstep(STAND_FADE.start, STAND_FADE.end, distance)),
      p = turn(positionGeometry).mul(grown.mul(shape.x));
    clods.positionNode = place.xyz.add(p);
    clods.normalNode = normalize(varying(transformNormalToView(turn(normalGeometry))));
    clods.colorNode = attribute<"vec3">("color", "vec3").div(info.colourScale).mul(tint).mul(GAIN.clods);
  }

  const weed = (model: boolean) =>
    weedMaterial(model, {
      facts: info.weeds,
      colourScale: info.colourScale,
      map: maps.plants,
      cells: 1,
      wither,
      alphaToCoverage
    });
  return {
    soil: ploughed(false),
    floor: ploughed(true),
    turf,
    clods,
    weeds: weed(false),
    weedModels: weed(true),
    winter
  };
}
