import * as THREE from "three";
import {
  attribute,
  cameraPosition,
  cos,
  float,
  mix,
  modelWorldMatrix,
  normalGeometry,
  normalize,
  positionGeometry,
  select,
  sin,
  smoothstep,
  step,
  texture,
  transformNormalToView,
  uv,
  varying,
  vec2,
  vec3,
  vec4
} from "three/tsl";
import { MeshLambertNodeMaterial, type Node } from "three/webgpu";
import type { CropAssetWeeds } from "@/buildings/landscape/cropAssetManifest";
import { CROP_FADE, GROUND_PLANT_FADE, WEED_SWAP } from "./cropPlanSettings";

/** Linear multipliers that bring models and pictures to one brightness. */
const GAIN = { models: 1.0, sprites: 1.1 } as const;
/** Sine of the angle over a weed from which its picture from above takes the place of the upright ones. */
const WEED_STEEP = 0.6;
/** What stands under the ears stands in the shade of the corn: metres under its height, and the light left there. */
const WEED_SHADE = { start: 0.15, end: 1.2, least: 0.5 } as const;
/** How far weeds sink with the clumps round them (cropMaterials.ts). */
export const CLUMP_SINK = 0.42;

export interface WeedLook {
  /** The models, the picture's place in `map` (in its last cell of `cells`), and the scale of the vertex colours. */
  facts: CropAssetWeeds;
  colourScale: number;
  map: THREE.Texture;
  cells: number;
  alphaToCoverage: boolean;
  /** Height of the corn they stand in; without it they stand whole on open ground, scaled, and thin out sooner. */
  among?: number;
  /** What the season makes of their colours. */
  wither?: (colour: Node<"vec3">) => Node<"vec3">;
}

/** The weeds' pictures, or their models beside the camera: the same place, height and bend, one or the other at any distance. */
export function weedMaterial(model: boolean, look: WeedLook): THREE.Material {
  const { facts, colourScale, map, cells, alphaToCoverage, among, wither = colour => colour } = look;
  const place = attribute<"vec4">("weedPlace", "vec4"),
    shape = attribute<"vec4">("weedShape", "vec4"),
    c = cos(place.w),
    s = sin(place.w),
    turn = (p: Node<"vec3">) => vec3(p.x.mul(c).add(p.z.mul(s)), p.y, p.z.mul(c).sub(p.x.mul(s)));
  const ray = cameraPosition.sub(modelWorldMatrix.mul(vec4(place.xyz, 1)).xyz),
    distance = ray.length(),
    // On open ground nothing hides them where they end, so they go one by one.
    gone = among
      ? float(CROP_FADE.end)
      : mix(float(GROUND_PLANT_FADE.start), float(GROUND_PLANT_FADE.end), shape.w.mul(7).fract()),
    // `view`: the two upright pictures, or the one from above. Steeply from above only that one shows, else only those.
    view = model ? float(0) : attribute<"float">("view", "float"),
    above = step(1.5, view),
    steep = step(WEED_STEEP, ray.y.sub(among ? shape.x : float(0.2)).div(distance)),
    shown = mix(steep.oneMinus(), steep, above).mul(step(WEED_SWAP, distance)).mul(step(distance, gone)),
    grown = model ? step(distance, WEED_SWAP) : shown,
    p = turn(positionGeometry),
    // Planted lower, the plant loses the foot of its stem.
    foot = among ? float(facts.heightMeters).sub(shape.x) : float(0),
    size = among ? grown : grown.mul(shape.x),
    level = p.y.max(foot),
    rise = level.sub(foot).mul(size),
    bend = rise.mul(rise).mul(0.75),
    tone = shape.w.fract().mul(0.24).add(0.88),
    under = float(among ?? 0).sub(rise),
    shade = varying(
      mix(float(1), float(WEED_SHADE.least), smoothstep(WEED_SHADE.start, WEED_SHADE.end, under)).mul(tone)
    );
  const material = new MeshLambertNodeMaterial({
    side: THREE.DoubleSide,
    ...(model ? {} : { alphaTest: 0.38, alphaToCoverage })
  });
  material.positionNode = vec3(
    place.x.add(p.x.mul(size)).add(shape.y.mul(bend)),
    among
      ? place.y.add(rise).sub(smoothstep(CROP_FADE.start, CROP_FADE.end, distance).mul(CLUMP_SINK))
      : place.y.add(rise),
    place.z.add(p.z.mul(size)).add(shape.z.mul(bend))
  );
  material.normalNode = normalize(varying(transformNormalToView(turn(normalGeometry))));
  if (model) {
    material.colorNode = wither(attribute<"vec3">("color", "vec3").div(colourScale).mul(shade).mul(GAIN.models));
    return material;
  }
  // `uv` spans one picture.
  const { sprite, plants } = facts,
    plant = shape.w.floor(),
    half = plant.mul(0.5).floor(),
    slot = select(above.greaterThan(0.5), half.add(plants.length * 2), plant.mul(2).add(view)),
    row = slot.div(sprite.grid).add(0.001).floor(),
    column = slot.sub(row.mul(sprite.grid)),
    // Upright, the height gives the row, so that the pictures keep their place on a plant cut short.
    down = mix(
      float(sprite.topMeters).sub(level).div(sprite.meters[1]).clamp(0.004, 0.99),
      uv()
        .y.add(plant.sub(half.mul(2)))
        .mul(0.5),
      above
    );
  const texel = texture(
    map,
    varying(
      vec2(
        column
          .add(uv().x)
          .div(sprite.grid)
          .add(cells - 1)
          .div(cells),
        row.add(down).div(sprite.grid)
      )
    )
  );
  material.colorNode = vec4(wither(texel.rgb.mul(shade).mul(GAIN.sprites)), 1);
  material.opacityNode = texel.a;
  return material;
}
