import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type BlenderModelData, blenderModelGeometry } from "@/buildings/blender/blenderModel";
import stoneArchHigh from "@/buildings/blender/models/bridge.modular-stone-arch.high.json";
import stoneArchLow from "@/buildings/blender/models/bridge.modular-stone-arch.low.json";
import stoneBayHigh from "@/buildings/blender/models/bridge.modular-stone-bay.high.json";
import stoneBayLow from "@/buildings/blender/models/bridge.modular-stone-bay.low.json";
import stoneParapetHigh from "@/buildings/blender/models/bridge.modular-stone-parapet.high.json";
import stoneParapetLow from "@/buildings/blender/models/bridge.modular-stone-parapet.low.json";
import stonePierHigh from "@/buildings/blender/models/bridge.modular-stone-pier.high.json";
import stonePierLow from "@/buildings/blender/models/bridge.modular-stone-pier.low.json";
import timberBayHigh from "@/buildings/blender/models/bridge.modular-timber-bay.high.json";
import timberBayLow from "@/buildings/blender/models/bridge.modular-timber-bay.low.json";
import timberBentHigh from "@/buildings/blender/models/bridge.modular-timber-bent.high.json";
import timberBentLow from "@/buildings/blender/models/bridge.modular-timber-bent.low.json";
import timberPostHigh from "@/buildings/blender/models/bridge.modular-timber-post.high.json";
import timberPostLow from "@/buildings/blender/models/bridge.modular-timber-post.low.json";
import type { BridgeGeometryKit, BridgeModelQuality } from "./modularBridge";

/** The canonical sizes the parts are made at (assets-src/models/bridge.py). */
const STONE_BAY = 12,
  TIMBER_BAY = 6,
  DECK = 6,
  PIER = 1.8,
  RISE = 3,
  DECK_THICKNESS = 0.45;

const PARTS = {
  high: {
    stoneBay: stoneBayHigh,
    stoneArch: stoneArchHigh,
    stoneParapet: stoneParapetHigh,
    stonePier: stonePierHigh,
    timberBay: timberBayHigh,
    timberBent: timberBentHigh,
    timberPost: timberPostHigh
  },
  low: {
    stoneBay: stoneBayLow,
    stoneArch: stoneArchLow,
    stoneParapet: stoneParapetLow,
    stonePier: stonePierLow,
    timberBay: timberBayLow,
    timberBent: timberBentLow,
    timberPost: timberPostLow
  }
} as const;

const part = (data: unknown, matrix: THREE.Matrix4) =>
  blenderModelGeometry(data as BlenderModelData).applyMatrix4(matrix);
const merged = (pieces: THREE.BufferGeometry[]) => {
  const geometry = mergeGeometries(pieces)!;
  for (const piece of pieces) piece.dispose();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
};

/**
 * The Blender bridge parts (docs/plan/mv-blender-models.md §49) as a kit for createModularBridge: each part is
 * stretched to CE's bay length, deck width, arch rise, pier width and height; the parapets keep their thickness.
 */
export function blenderBridgeKit(level: BridgeModelQuality): BridgeGeometryKit {
  const parts = PARTS[level];
  return {
    pierCourses: false,
    bay(material, length, width, pierWidth, rise) {
      if (material === "timber")
        return merged([part(parts.timberBay, new THREE.Matrix4().makeScale(length / TIMBER_BAY, 1, width / DECK))]);
      const sx = length / STONE_BAY,
        run = (length - pierWidth) / 2;
      const archRise = Math.min(rise, run * 0.9);
      // The arch hangs from the deck's underside: stretch it about y = -thickness.
      const arch = new THREE.Matrix4()
        .makeTranslation(0, -DECK_THICKNESS, 0)
        .multiply(new THREE.Matrix4().makeScale(sx, archRise / RISE, width / DECK))
        .multiply(new THREE.Matrix4().makeTranslation(0, DECK_THICKNESS, 0));
      return merged([
        part(parts.stoneBay, new THREE.Matrix4().makeScale(sx, 1, width / DECK)),
        part(parts.stoneArch, arch),
        ...[-1, 1].map(side =>
          part(
            parts.stoneParapet,
            new THREE.Matrix4()
              .makeTranslation(0, 0, side * (width / 2 - 0.15))
              .multiply(new THREE.Matrix4().makeScale(sx, 1, 1))
          )
        )
      ]);
    },
    pier: (width, pierWidth) =>
      merged([part(parts.stonePier, new THREE.Matrix4().makeScale(pierWidth / PIER, 1, width / DECK))]),
    timberBent: (width, drop) =>
      merged([part(parts.timberBent, new THREE.Matrix4().makeScale(1, drop / 2, width / DECK))]),
    timberPier: () => merged([part(parts.timberPost, new THREE.Matrix4())])
  };
}
