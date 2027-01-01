import * as THREE from "three";
import {
  attribute,
  cameraPosition,
  cos,
  dot,
  float,
  mix,
  modelWorldMatrix,
  normalGeometry,
  normalize,
  positionGeometry,
  positionWorld,
  select,
  sin,
  smoothstep,
  step,
  texture,
  transformNormalToView,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4
} from "three/tsl";
import { MeshLambertNodeMaterial, type Node } from "three/webgpu";
import { CROP_ASSET_MANIFEST } from "@/buildings/landscape/cropAssetManifest";
import type { CropHabit, CropKind } from "./cropPeriod";
import { CANOPY_DEPTH, CROP_FADE, SIDE_PUSH, STAND_FADE } from "./cropPlanSettings";
import { CLUMP_SINK, weedMaterial } from "./cropWeedMaterials";
import { SOIL_UNDER_CORN } from "./groundMaterials";

/**
 * Beside the camera the canopy's surface lies low among the stalks, dark, and closes the gaps between the clumps; over
 * CROP_FADE it rises to the ears while the clumps sink into it, so that none is seen to vanish.
 */
const CANOPY_DROP = 0.5;
/** Short or fallen crops drop less: the surface never comes nearer to the soil, which would show through. */
const CANOPY_FLOOR = 0.35;
const dropOf = (canopyRise: Node<"float">) => canopyRise.sub(CANOPY_FLOOR).clamp(0, CANOPY_DROP);
/** Camera heights over the crop between which the canopy keeps the share `drop` of its drop. */
const ABOVE = { start: 2, end: 9, drop: 0.3 } as const;
const AIRY = { start: 70, end: 600 } as const;
/** The canopy's rim stands back a little further than the side, or the two would flicker where they meet. */
const RIM_PUSH = 0.2;
/** Cards inside the field start this far under the dropped canopy, which hides what is lower. */
const CARD_FOOT = 0.2;
/** With the camera down in the crop the canopy lies this far under the soil, and the cards stand on it. */
const CANOPY_SUNK = 0.05;
/** How far the normals of the modelled stalks lean to the sky. */
const STALK_UP = 0.6;
/** Feet go this far into the soil. */
const ROOTED = 0.03;
/**
 * Linear multipliers that bring the three pictures to one brightness: the crop from above is mostly its own shade. `relief`
 * is the canopy picture's mean height, and `airy` carries the crop far away towards the plan's pale colours.
 */
interface CropLook {
  edge: number;
  canopy: number;
  relief: number;
  airy: readonly [number, number, number];
}
const LOOKS: Readonly<Record<CropKind, CropLook>> = {
  wheat: { edge: 1.35, canopy: 2.85, relief: 0.43, airy: [1.14, 1.24, 1.36] },
  barley: { edge: 1.35, canopy: 2.37, relief: 0.48, airy: [1.08, 1.1, 1.14] },
  oats: { edge: 1.5, canopy: 2.46, relief: 0.58, airy: [1.08, 1.1, 1.1] },
  beans: { edge: 1.3, canopy: 1.63, relief: 0.68, airy: [1.1, 1.12, 1.1] },
  rice: { edge: 1.35, canopy: 2.3, relief: 0.59, airy: [1.1, 1.12, 1.14] },
  greenrice: { edge: 1.2, canopy: 2.45, relief: 0.55, airy: [1.16, 1.04, 1.4] }
};
/** From the side one sees ears, not the shade between them. */
const GRAZING = 0.35;

export interface CropMaterials {
  /** How far the canopy has sunk out of the way of a camera down in the crop, 0..1 (`cropSunk`). */
  sunk: { value: number };
  cards: THREE.Material;
  stand: THREE.Material;
  /** The weeds' pictures, and their models beside the camera, for a crop that has them. */
  weeds?: THREE.Material;
  weedModels?: THREE.Material;
  canopy: THREE.Material;
  sides: THREE.Material;
}

export function cropMaterials(
  kind: CropKind,
  maps: Record<"cards" | "edge" | "canopy", THREE.Texture>,
  alphaToCoverage: boolean,
  habit: CropHabit,
  /** The depth offset of the ground surfaces the crop stands on: without the same, they cover it far away. */
  groundOffset = 0
): CropMaterials {
  const info = CROP_ASSET_MANIFEST.crops[kind],
    look = LOOKS[kind],
    // The crop is modelled at its tallest. A shorter one loses the foot of its straw: the ears keep their size.
    cut = Math.max(0, info.heightMeters - habit.height),
    // Without a canopy the cards stand on the soil, as where it has sunk.
    sunk = uniform(habit.sparse ? 1 : 0);
  const farAt = (world: Node<"vec3">) => smoothstep(CROP_FADE.start, CROP_FADE.end, world.sub(cameraPosition).length());

  const clump = (stand: boolean) => {
    const place = attribute<"vec4">("clumpPlace", "vec4"),
      shape = attribute<"vec4">("clumpShape", "vec4"),
      tint = attribute<"vec3">("clumpTint", "vec3"),
      slope = attribute<"vec2">("clumpSlope", "vec2"),
      c = cos(place.w),
      s = sin(place.w),
      turn = (p: Node<"vec3">) => vec3(p.x.mul(c).add(p.z.mul(s)), p.y, p.z.mul(c).sub(p.x.mul(s)));
    const root = modelWorldMatrix.mul(vec4(place.xyz, 1)).xyz,
      distance = root.sub(cameraPosition).length(),
      far = smoothstep(CROP_FADE.start, CROP_FADE.end, distance),
      p = turn(positionGeometry),
      grown = stand
        ? float(1).sub(smoothstep(STAND_FADE.start, STAND_FADE.end, distance))
        : step(distance, CROP_FADE.end),
      over = shape.y.mul(habit.height - CANOPY_DEPTH),
      // `shape.x` is 1 only inside the field, where the canopy covers the soil.
      hidden = stand
        ? float(0)
        : over.sub(dropOf(over)).mul(sunk.oneMinus()).sub(CARD_FOOT).max(0).div(shape.y).mul(step(0.999, shape.x)),
      level = p.y.max(hidden.add(cut)),
      rise = level.sub(cut).mul(shape.y).mul(grown),
      bend = rise.mul(rise).mul(0.75),
      side = p.xz.mul(shape.x).mul(grown),
      // The feet follow the soil's slope, the ears keep their level.
      foot = dot(side, slope).sub(ROOTED).mul(level.sub(cut).div(habit.height).oneMinus().max(0));
    const material = new MeshLambertNodeMaterial({
      side: THREE.DoubleSide,
      ...(stand ? {} : { alphaTest: 0.38, alphaToCoverage })
    });
    material.positionNode = vec3(
      place.x.add(side.x).add(shape.z.mul(bend)),
      place.y.add(rise).add(foot).sub(far.mul(CLUMP_SINK)),
      place.z.add(side.y).add(shape.w.mul(bend))
    );
    // Both faces of a card take the crop's own normal: a sheet of stalks has no lit front and dark back.
    // A modelled leaf is a single sheet: one that hangs, or was wound face down, takes as much of the sky as the stalks.
    const normal = stand
      ? vec3(normalGeometry.x, normalGeometry.y.abs().max(STALK_UP), normalGeometry.z)
      : normalGeometry;
    material.normalNode = normalize(varying(transformNormalToView(turn(normal))));
    const painted = attribute<"vec3">("color", "vec3").div(info.colourScale).mul(tint);
    if (stand) material.colorNode = painted;
    else {
      // A foot moved up along the card takes the picture's higher part with it.
      const up = level.sub(p.y).div(info.textures.cards.meters[1]),
        texel = texture(maps.cards, varying(uv().add(vec2(0, up.negate()))));
      material.colorNode = vec4(texel.rgb.mul(painted), 1);
      material.opacityNode = texel.a;
    }
    return material;
  };

  const crop = attribute<"vec4">("crop", "vec4");

  // Front faces only: the offset would draw the far flank of a ridge through its near one.
  const canopy = new MeshLambertNodeMaterial({
    polygonOffset: groundOffset !== 0,
    polygonOffsetFactor: groundOffset / 2,
    polygonOffsetUnits: groundOffset
  });
  {
    const far = farAt(modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz),
      // Seen from above, the surface stands at the ears from near on: one looks into the gaps there.
      above = smoothstep(
        ABOVE.start,
        ABOVE.end,
        cameraPosition.y.sub(modelWorldMatrix.mul(vec4(positionGeometry, 1)).y)
      ),
      drop = far.oneMinus().mul(above.mul(1 - ABOVE.drop).oneMinus()),
      edge = attribute<"vec4">("push", "vec4"),
      // As the camera comes down through the ears it sinks ahead of it, into the soil: seen from below it would hang in the air.
      buried = sunk.mul(far.oneMinus()),
      fall = mix(drop.mul(dropOf(edge.w)), edge.w.add(CANOPY_SUNK), buried),
      // The deeper it lies among the stalks, the darker.
      shown = varying(fall.div(CANOPY_DROP).oneMinus()),
      push = edge.xy.mul(far.oneMinus().mul(RIM_PUSH)),
      crown = varying(edge.z);
    canopy.positionNode = positionGeometry.add(vec3(push.x, fall.negate(), push.y));
    // Every strip lays the picture its own way round, and a second, larger one over it in patches.
    const angle = crop.w.mul(2.39996),
      ground = positionGeometry.xz.div(info.textures.canopy.meters[0]),
      turned = (a: Node<"float">) =>
        vec2(ground.x.mul(cos(a)).sub(ground.y.mul(sin(a))), ground.x.mul(sin(a)).add(ground.y.mul(cos(a))));
    const field = varying(positionGeometry.xz),
      fine = texture(maps.canopy, varying(turned(angle).add(crop.w.mul(0.37)))),
      broad = texture(maps.canopy, varying(turned(angle.add(1.1)).mul(0.71))),
      // The picture's own heights, read very coarsely, are the field's thick and thin patches.
      patches = texture(maps.canopy, field.div(61)).level(float(5)).a,
      drifts = texture(maps.canopy, field.div(211)).level(float(6)).a;
    const blended = mix(fine.rgb, broad.rgb, smoothstep(look.relief - 0.07, look.relief + 0.07, patches)),
      uneven = patches.sub(look.relief).mul(0.5).add(drifts.sub(look.relief).mul(0.7)).add(crown.mul(0.2)).add(0.87),
      grazing = dot(normalize(cameraPosition.sub(positionWorld)), vec3(0, 1, 0))
        .abs()
        .oneMinus(),
      ears = vec3(...(info.textures.cards.meanColour as [number, number, number])).div(look.canopy);
    // Far away the field nears the pale gold the plan gives it.
    const airy = varying(
      smoothstep(AIRY.start, AIRY.end, modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz.sub(cameraPosition).length())
    );
    const straw = mix(blended, ears, grazing.mul(grazing).mul(GRAZING))
      .mul(uneven)
      .mul(crop.xyz)
      .mul(look.canopy)
      .mul(mix(vec3(1, 1, 1), vec3(...look.airy), airy))
      .mul(mix(float(0.5), float(1), smoothstep(0, 0.85, shown)));
    // It goes into the soil in the soil's colour, and stands in for it where the camera cuts the soil off close by.
    const soil = vec3(...(CROP_ASSET_MANIFEST.ground.textures.soil.meanColour as [number, number, number]));
    canopy.colorNode = mix(straw, soil.mul(SOIL_UNDER_CORN), varying(smoothstep(0.55, 0.95, buried)));
  }

  const sides = new MeshLambertNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.4, alphaToCoverage });
  {
    const push = attribute<"vec2">("push", "vec2"),
      edge = attribute<"vec2">("edge", "vec2"),
      near = farAt(modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz)
        .oneMinus()
        .mul(SIDE_PUSH),
      [width, height] = info.textures.edge.meters;
    sides.positionNode = positionGeometry.add(vec3(push.x.mul(near), 0, push.y.mul(near)));
    sides.normalNode = normalize(
      varying(transformNormalToView(normalize(vec3(push.x.mul(-0.6), 1, push.y.mul(-0.6)))))
    );
    const at = varying(edge),
      texel = texture(maps.edge, vec2(at.x.div(width), at.y.add(cut).div(height).oneMinus().min(0.998)));
    sides.colorNode = vec4(texel.rgb.mul(crop.xyz).mul(look.edge), 1);
    const drawn = select(at.y.lessThan(habit.height - 0.7), float(1), texel.a);
    // Two crops meet in one line, each with its side there: only the one that faces the camera is drawn.
    const facing = varying(
      dot(cameraPosition.sub(modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz).xz, push.xy)
        .lessThan(0)
        .toFloat()
    );
    sides.opacityNode = kind === "wheat" ? drawn : drawn.mul(step(0.5, facing));
  }

  const weed = (model: boolean) =>
    weedMaterial(model, {
      facts: info.weeds!,
      colourScale: info.colourScale,
      map: maps.cards,
      cells: info.textures.cards.cells!,
      alphaToCoverage,
      among: habit.height
    });
  return {
    sunk,
    cards: clump(false),
    stand: clump(true),
    canopy,
    sides,
    ...(info.weeds ? { weeds: weed(false), weedModels: weed(true) } : {})
  };
}
