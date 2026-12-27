import { float, fract, max, mix, smoothstep, texture, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { type BankStyle, SHORE_REACH, SHORE_WIDTH_MAX, type ShoreMap } from "./shoreMap";
import { stoneTile } from "./shoreStoneTiles";

/** Linear colours. */
const SAND = [0.4, 0.34, 0.25] as const,
  STONE = [0.36, 0.345, 0.315] as const,
  HELD: Readonly<Record<BankStyle, readonly [number, number, number]>> = {
    wattle: [0.17, 0.115, 0.066],
    pitching: [0.33, 0.31, 0.275],
    masonry: [0.4, 0.375, 0.325],
    concrete: [0.43, 0.43, 0.41]
  };
/** Metres a picture of stones spans, for the finest and the coarsest shore. */
const PEBBLE_METERS = { fine: 2.6, coarse: 9 } as const;
const PITCHING_METERS = 6.5;

export interface ShorePlace {
  /** Metres from the water's edge, negative in the water. */
  inland: Node<"float">;
  width: Node<"float">;
  grain: Node<"float">;
  armour: Node<"float">;
}

/** The shore's colour at a place of the plan, and how much of the ground it covers there. */
export function shoreAt(
  p: Node<"vec2">,
  { inland, width, grain, armour }: ShorePlace,
  style: BankStyle,
  /** Metres along a held bank and up its face; the plan's without it. */
  lie?: Node<"vec2">
) {
  const pebbles = stoneTile("pebbles"),
    turned = vec2(p.x.mul(0.8).sub(p.y.mul(0.6)), p.x.mul(0.6).add(p.y.mul(0.8))),
    // Patches some thirty metres across, read from the coarse levels of the same picture.
    patch = texture(pebbles, turned.div(131)).level(float(4)).r.sub(0.45).mul(4).clamp(-1, 1),
    fine = texture(pebbles, p.div(PEBBLE_METERS.fine)),
    coarse = texture(pebbles, turned.div(PEBBLE_METERS.coarse)),
    // Coarse stones in bands and patches; sand settles higher up, away from the stream.
    share = smoothstep(0.15, 0.85, grain.add(patch.mul(0.3)).sub(inland.div(max(width, 1)).mul(0.15))),
    stones = mix(fine, coarse, share),
    warm = stones.b.sub(0.5).mul(0.35),
    tone = stones.r.mul(1.1).add(0.45).mul(stones.g.mul(1.05).add(0.15)),
    laid = vec3(...STONE)
      .mul(vec3(warm.add(1), 1, warm.negate().add(1)))
      .mul(tone),
    sandy = smoothstep(0.1, 0.55, grain.oneMinus().sub(0.42).add(patch.mul(0.35))).mul(0.65),
    natural = mix(laid, vec3(...SAND).mul(fine.g.mul(0.35).add(0.75)), sandy),
    held = heldBank(lie ?? p, lie ? lie.y : inland, style),
    // Stones wetted by the stream are darker.
    wet = smoothstep(-1.1, 0.15, inland).mul(0.45).add(0.55),
    colour = mix(natural, held, smoothstep(0.35, 0.65, armour)).mul(wet),
    // Grass takes over between the outermost stones; a held bank ends in a clean line.
    fray = stones.a
      .sub(0.5)
      .mul(0.9)
      .add(patch.mul(width.mul(0.16)))
      .mul(armour.oneMinus()),
    cover = smoothstep(0, mix(float(0.9), float(0.2), armour), width.sub(inland).add(fray)).mul(
      // Outside a stretch of shore the width is none.
      smoothstep(0.15, 0.5, width)
    );
  return { colour, cover };
}

/** The town's bank: its courses run along the water. */
function heldBank(p: Node<"vec2">, up: Node<"float">, style: BankStyle): Node<"vec3"> {
  const base = vec3(...HELD[style]),
    line = (meters: number, thick: number) => {
      const at = fract(up.div(meters)).sub(0.5).abs();
      return smoothstep(0.5 - thick, 0.5, at).oneMinus();
    };
  if (style === "wattle") {
    // Rods woven along the bank, seen from above, with the earth and gravel packed behind them.
    const rough = texture(stoneTile("pebbles"), p.div(3.1));
    return base.mul(line(0.22, 0.3).mul(0.6).add(0.55)).mul(rough.g.mul(0.7).add(0.6));
  }
  const stones = texture(stoneTile("pitching"), p.div(PITCHING_METERS)),
    face = stones.r.mul(0.7).add(0.62).mul(stones.g.mul(1.05).add(0.12));
  if (style === "pitching") return base.mul(face);
  if (style === "masonry") return base.mul(mix(float(1), face, 0.55)).mul(line(0.5, 0.07).mul(0.4).add(0.6));
  return base.mul(texture(stoneTile("pebbles"), p.div(19)).g.mul(0.16).add(0.9)).mul(line(2, 0.02).mul(0.3).add(0.7));
}

/** Lays the shores over the ground's colour. `point` is about the centre of the map. */
export function shorePaint(ground: Node<"vec3">, point: Node<"vec2">, shore: ShoreMap): Node<"vec3"> {
  const read = texture(shore.map, point.div(shore.extent).add(0.5)),
    { colour, cover } = shoreAt(
      point,
      {
        inland: read.r.mul(SHORE_REACH.water + SHORE_REACH.land).sub(SHORE_REACH.water),
        width: read.g.mul(SHORE_WIDTH_MAX),
        grain: read.b,
        armour: read.a
      },
      shore.style
    );
  return mix(ground, colour, cover);
}
