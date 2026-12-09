import type { RegionalHouseQuality } from "@/buildings/houses/regionalHouses";
import { ModelKit, type Surface } from "@/buildings/medieval/modelKit";
import type { CityStructureMeshes } from "@/city3d/three/structureMeshes";

/**
 * The buildings of CE's compounds round a fort, a caravanserai and a trading post
 * (docs/plan/ce-meshless-burg-group-generation.md §5.2, G5): a soldiers' or traders' tent, a support hut, a trading
 * hut, a caravan corral and a landing stage. Each stands on its `width` × `depth` plot centred on the origin, its door
 * or opening on +Z (the road), as CE lays it out.
 */

/** A ridge tent of canvas on two poles and a ridge pole, its walls pegged out, its door flaps on +Z. */
export function createCompoundTent(
  width: number,
  depth: number,
  cloth: Surface = "cloth",
  quality: RegionalHouseQuality = "high"
): CityStructureMeshes {
  const k = new ModelKit("compound-tent"),
    // The tent stands a little inside its plot, its pegs and ropes out to the plot's edge.
    w = width * 0.82,
    d = depth * 0.8,
    wall = 0.45,
    ridge = Math.min(2.6, d * 0.75);
  k.roof(0, 0, w, d, wall, ridge - wall, cloth, true);
  for (const side of [-1, 1]) k.box("tent-wall", [0, wall / 2, (side * d) / 2], [w, wall, 0.03], cloth);
  for (const end of [-1, 1]) k.cylinder("tent-pole", [(end * w) / 2, ridge / 2, 0], 0.045, ridge, "oak");
  k.beam("ridge-pole", [-w / 2, ridge, 0], [w / 2, ridge, 0], 0.07, "oak");
  k.box("door-flap", [0, wall + 0.6, d / 2 + 0.02], [0.9, 1.2, 0.03], "dark");
  if (quality === "high") {
    for (const end of [-1, 1])
      for (const side of [-1, 1])
        k.beam(
          "guy-rope",
          [(end * w) / 2, ridge, 0],
          [(end * width) / 2, 0.05, (side * depth) / 2 - side * 0.2],
          0.015,
          "straw"
        );
    for (let x = -w / 2 + 0.6; x < w / 2; x += 1.2)
      for (const side of [-1, 1])
        k.box("tent-peg", [x, 0.08, (side * (d / 2 + 0.25)) as number], [0.05, 0.16, 0.05], "oak");
    k.box("bedroll", [-w / 4, 0.12, -d / 6], [w / 3, 0.18, 0.7], "wood");
  }
  return k.finish();
}

/** A one-room hut of wattle and daub under thatch, its door on +Z: one household before a compound's gate. */
export function createSupportHut(
  width: number,
  depth: number,
  quality: RegionalHouseQuality = "high"
): CityStructureMeshes {
  const k = new ModelKit("compound-support-hut");
  k.hall(0, 0, width * 0.9, depth * 0.86, 2.4, Math.min(1.9, depth * 0.38), {
    wall: "plaster",
    roof: "thatch",
    door: 1.0
  });
  if (quality === "high") {
    k.chimney(width * 0.25, -depth * 0.2, 4.2);
    k.fence([-width / 2, depth / 2], [-width * 0.15, depth / 2], 1, true);
    k.vessel("water-butt", [width * 0.38, 0.05, depth * 0.36], 0.32, 0.8, "wood", true);
  }
  return k.finish();
}

/** A trading hut of squared logs under a board roof, its counter open on +Z: a season's trader and his goods. */
export function createTradingHut(
  width: number,
  depth: number,
  quality: RegionalHouseQuality = "high"
): CityStructureMeshes {
  const k = new ModelKit("compound-trading-hut"),
    w = width * 0.9,
    d = depth * 0.86;
  k.hall(0, 0, w, d, 2.6, Math.min(1.6, d * 0.32), { wall: "oak", roof: "wood", door: 1.2 });
  k.box("trading-counter", [w * 0.22, 0.95, d / 2 + 0.25], [w * 0.35, 0.1, 0.5], "wood");
  if (quality === "high") {
    for (let y = 0.15; y < 2.6; y += 0.3)
      for (const x of [-w / 2 - 0.12, w / 2 + 0.12])
        for (const z of [-d / 2 - 0.12, d / 2 + 0.12]) k.box("log-end", [x, y, z], [0.24, 0.24, 0.24], "oak");
    for (const x of [-w * 0.35, -w * 0.2]) k.box("bale-of-furs", [x, 0.35, d / 2 + 0.5], [0.8, 0.7, 0.6], "leather");
  }
  return k.finish();
}

/** A caravan corral: a pole fence round trodden ground, its gate on +Z, a trough and the beasts' tethering line. */
export function createCaravanCorral(
  width: number,
  depth: number,
  quality: RegionalHouseQuality = "high"
): CityStructureMeshes {
  const k = new ModelKit("compound-caravan-corral"),
    w = width / 2 - 0.4,
    d = depth / 2 - 0.4,
    gate = 2.2;
  k.box("trodden-ground", [0, 0.02, 0], [width - 0.8, 0.04, depth - 0.8], "earth");
  k.fence([-w, -d], [w, -d]);
  k.fence([-w, -d], [-w, d]);
  k.fence([w, -d], [w, d]);
  k.fence([-w, d], [-gate, d]);
  k.fence([gate, d], [w, d]);
  k.vessel("corral-trough", [w * 0.6, 0.05, -d * 0.6], 0.6, 0.55, "stone", true);
  k.beam("tethering-line", [-w * 0.8, 1.1, 0], [w * 0.4, 1.1, 0], 0.03, "straw");
  for (const x of [-w * 0.8, w * 0.4]) k.cylinder("tethering-post", [x, 0.6, 0], 0.08, 1.2, "oak");
  if (quality === "high")
    for (let x = -w * 0.7; x < w * 0.35; x += 2.4) k.box("fodder-heap", [x, 0.25, d * 0.5], [1.2, 0.5, 1.0], "straw");
  return k.finish();
}

/** A landing stage of planks on piles, its shore end on +Z, bollards along its water end. */
export function createLandingStage(
  width: number,
  depth: number,
  quality: RegionalHouseQuality = "high"
): CityStructureMeshes {
  const k = new ModelKit("compound-landing-stage"),
    deck = 0.9;
  k.box("landing-deck", [0, deck, 0], [width, 0.18, depth], "wood");
  for (let x = -width / 2 + 0.4; x <= width / 2 - 0.3; x += 2)
    for (const z of [-depth / 2 + 0.3, depth / 2 - 0.3])
      k.cylinder("landing-pile", [x, deck / 2, z], 0.14, deck, "oak");
  for (const x of [-width / 3, 0, width / 3])
    k.cylinder("bollard", [x, deck + 0.35, -depth / 2 + 0.4], 0.12, 0.5, "oak");
  if (quality === "high") {
    k.box("cargo-crate", [width * 0.25, deck + 0.4, 0], [0.8, 0.6, 0.8], "wood");
    k.vessel("barrel", [-width * 0.25, deck + 0.09, 0.4], 0.3, 0.8, "wood");
  }
  return k.finish();
}
