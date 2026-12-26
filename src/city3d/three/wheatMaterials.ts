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
  uv,
  varying,
  vec2,
  vec3,
  vec4
} from "three/tsl";
import { MeshLambertNodeMaterial, type Node } from "three/webgpu";
import { CROP_ASSET_MANIFEST } from "@/buildings/landscape/cropAssetManifest";
import { WHEAT_CANOPY_DEPTH, WHEAT_FADE, WHEAT_STAND_FADE, WHEAT_WEED_SWAP } from "./wheatFieldPlan";
import type { WheatHabit } from "./wheatPeriod";

/**
 * Beside the camera the canopy's surface lies low among the stalks, dark, and closes the gaps between the clumps; over
 * WHEAT_FADE it rises to the ears while the clumps sink into it, so that none is seen to vanish.
 */
const CANOPY_DROP = 0.5;
/** Short or fallen crops drop less: the surface never comes nearer to the soil, which would show through. */
const CANOPY_FLOOR = 0.35;
const dropOf = (canopyRise: Node<"float">) => canopyRise.sub(CANOPY_FLOOR).clamp(0, CANOPY_DROP);
/** Camera heights over the crop between which the canopy keeps the share `drop` of its drop. */
const ABOVE = { start: 2, end: 9, drop: 0.3 } as const;
const AIRY = { start: 70, end: 600, tint: [1.14, 1.24, 1.36] } as const;
const CLUMP_SINK = 0.42;
const SIDE_PUSH = 0.14;
/** The canopy's rim stands back a little further than the side, or the two would flicker where they meet. */
const RIM_PUSH = 0.2;
/** Cards inside the field start this far under the dropped canopy, which hides what is lower. */
const CARD_FOOT = 0.2;
/** Linear multipliers that bring the three pictures to one brightness: the crop from above is mostly its own shade. */
const GAIN = { cards: 1.0, stand: 1.0, edge: 1.35, canopy: 2.85, weeds: 1.0, sprites: 1.1 } as const;
/** Sine of the angle over a weed from which its picture from above takes the place of the upright ones. */
const WEED_STEEP = 0.6;
/** What stands under the ears stands in the shade of the corn: metres under its height, and the light left there. */
const WEED_SHADE = { start: 0.15, end: 1.2, least: 0.5 } as const;
/** From the side one sees ears, not the shade between them. */
const GRAZING = 0.35;

export interface WheatMaterials {
  cards: THREE.Material;
  stand: THREE.Material;
  /** The weeds' pictures, and their models beside the camera. */
  weeds: THREE.Material;
  weedModels: THREE.Material;
  canopy: THREE.Material;
  sides: THREE.Material;
}

export function wheatMaterials(
  maps: Record<"cards" | "edge" | "canopy", THREE.Texture>,
  alphaToCoverage: boolean,
  habit: WheatHabit,
  /** The depth offset of the ground surfaces the crop stands on: without the same, they cover it far away. */
  groundOffset = 0
): WheatMaterials {
  const info = CROP_ASSET_MANIFEST.crops.wheat,
    // The crop is modelled at its tallest. A shorter one loses the foot of its straw: the ears keep their size.
    cut = Math.max(0, info.heightMeters - habit.height);
  const farAt = (world: Node<"vec3">) =>
    smoothstep(WHEAT_FADE.start, WHEAT_FADE.end, world.sub(cameraPosition).length());

  const clump = (stand: boolean) => {
    const place = attribute<"vec4">("clumpPlace", "vec4"),
      shape = attribute<"vec4">("clumpShape", "vec4"),
      tint = attribute<"vec4">("clumpTint", "vec4"),
      c = cos(place.w),
      s = sin(place.w),
      turn = (p: Node<"vec3">) => vec3(p.x.mul(c).add(p.z.mul(s)), p.y, p.z.mul(c).sub(p.x.mul(s)));
    const root = modelWorldMatrix.mul(vec4(place.xyz, 1)).xyz,
      distance = root.sub(cameraPosition).length(),
      far = smoothstep(WHEAT_FADE.start, WHEAT_FADE.end, distance),
      p = turn(positionGeometry),
      grown = stand
        ? float(1).sub(smoothstep(WHEAT_STAND_FADE.start, WHEAT_STAND_FADE.end, distance))
        : step(distance, WHEAT_FADE.end),
      over = shape.y.mul(habit.height - WHEAT_CANOPY_DEPTH),
      // `shape.x` is 1 only inside the field, where the canopy covers the soil.
      hidden = stand ? float(0) : over.sub(dropOf(over)).sub(CARD_FOOT).max(0).div(shape.y).mul(step(0.999, shape.x)),
      level = p.y.max(hidden.add(cut)),
      rise = level.sub(cut).mul(shape.y).mul(grown),
      bend = rise.mul(rise).mul(0.75);
    const material = new MeshLambertNodeMaterial({
      side: THREE.DoubleSide,
      ...(stand ? {} : { alphaTest: 0.38, alphaToCoverage })
    });
    material.positionNode = vec3(
      place.x.add(p.x.mul(shape.x).mul(grown)).add(shape.z.mul(bend)),
      place.y.add(rise).sub(far.mul(CLUMP_SINK)),
      place.z.add(p.z.mul(shape.x).mul(grown)).add(shape.w.mul(bend))
    );
    // Both faces of a card take the crop's own normal: a sheet of stalks has no lit front and dark back.
    material.normalNode = normalize(varying(transformNormalToView(turn(normalGeometry))));
    const painted = attribute<"vec3">("color", "vec3").div(info.colourScale).mul(tint.xyz);
    if (stand) material.colorNode = painted.mul(GAIN.stand);
    else {
      // A foot moved up along the card takes the picture's higher part with it.
      const up = level.sub(p.y).div(info.textures.cards.meters[1]),
        texel = texture(maps.cards, varying(uv().add(vec2(0, up.negate()))));
      material.colorNode = vec4(texel.rgb.mul(painted).mul(GAIN.cards), 1);
      // A card's straight foot would show on a slope; the crop's side stands behind it down to the soil.
      material.opacityNode = texel.a.mul(step(0.08, varying(level.sub(cut))));
    }
    return material;
  };

  /** One plant, as its model or as its pictures: the same place, height and bend, and one or the other at any distance. */
  const weed = (model: boolean) => {
    const place = attribute<"vec4">("weedPlace", "vec4"),
      shape = attribute<"vec4">("weedShape", "vec4"),
      c = cos(place.w),
      s = sin(place.w),
      turn = (p: Node<"vec3">) => vec3(p.x.mul(c).add(p.z.mul(s)), p.y, p.z.mul(c).sub(p.x.mul(s)));
    const ray = cameraPosition.sub(modelWorldMatrix.mul(vec4(place.xyz, 1)).xyz),
      distance = ray.length(),
      // `view`: the two upright pictures, or the one from above. Steeply from above only that one shows, else only those.
      view = model ? float(0) : attribute<"float">("view", "float"),
      above = step(1.5, view),
      steep = step(WEED_STEEP, ray.y.sub(shape.x).div(distance)),
      shown = mix(steep.oneMinus(), steep, above)
        .mul(step(WHEAT_WEED_SWAP, distance))
        .mul(step(distance, WHEAT_FADE.end)),
      grown = model ? step(distance, WHEAT_WEED_SWAP) : shown,
      p = turn(positionGeometry),
      // Planted lower, the plant loses the foot of its stem.
      foot = float(info.weeds.heightMeters).sub(shape.x),
      level = p.y.max(foot),
      rise = level.sub(foot).mul(grown),
      bend = rise.mul(rise).mul(0.75),
      tone = shape.w.fract().mul(0.24).add(0.88),
      under = float(habit.height).sub(rise),
      shade = varying(
        mix(float(1), float(WEED_SHADE.least), smoothstep(WEED_SHADE.start, WEED_SHADE.end, under)).mul(tone)
      );
    const material = new MeshLambertNodeMaterial({
      side: THREE.DoubleSide,
      ...(model ? {} : { alphaTest: 0.38, alphaToCoverage })
    });
    material.positionNode = vec3(
      place.x.add(p.x.mul(grown)).add(shape.y.mul(bend)),
      place.y.add(rise).sub(smoothstep(WHEAT_FADE.start, WHEAT_FADE.end, distance).mul(CLUMP_SINK)),
      place.z.add(p.z.mul(grown)).add(shape.z.mul(bend))
    );
    material.normalNode = normalize(varying(transformNormalToView(turn(normalGeometry))));
    if (model) {
      material.colorNode = attribute<"vec3">("color", "vec3").div(info.colourScale).mul(shade).mul(GAIN.weeds);
      return material;
    }
    // `uv` spans one picture.
    const { sprite, plants } = info.weeds,
      cells = info.textures.cards.cells!,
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
      maps.cards,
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
    material.colorNode = vec4(texel.rgb.mul(shade).mul(GAIN.sprites), 1);
    material.opacityNode = texel.a;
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
      fall = drop.mul(dropOf(edge.w)),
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
    const blended = mix(fine.rgb, broad.rgb, smoothstep(0.36, 0.5, patches)),
      uneven = patches.sub(0.43).mul(0.5).add(drifts.sub(0.43).mul(0.7)).add(crown.mul(0.2)).add(0.87),
      grazing = dot(normalize(cameraPosition.sub(positionWorld)), vec3(0, 1, 0))
        .abs()
        .oneMinus(),
      ears = vec3(...(info.textures.cards.meanColour as [number, number, number])).div(GAIN.canopy);
    // Far away the field nears the pale gold the plan gives it.
    const airy = varying(
      smoothstep(AIRY.start, AIRY.end, modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz.sub(cameraPosition).length())
    );
    canopy.colorNode = mix(blended, ears, grazing.mul(grazing).mul(GRAZING))
      .mul(uneven)
      .mul(crop.xyz)
      .mul(GAIN.canopy)
      .mul(mix(vec3(1, 1, 1), vec3(...AIRY.tint), airy))
      .mul(mix(float(0.5), float(1), smoothstep(0, 0.85, shown)));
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
    sides.colorNode = vec4(texel.rgb.mul(crop.xyz).mul(GAIN.edge), 1);
    sides.opacityNode = select(at.y.lessThan(habit.height - 0.7), float(1), texel.a);
  }

  return { cards: clump(false), stand: clump(true), weeds: weed(false), weedModels: weed(true), canopy, sides };
}
