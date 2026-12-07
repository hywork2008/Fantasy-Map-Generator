import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { adoptedVariant } from "@/city3d/adoption";
import { models as villageHouseModels } from "./62-village-housesModels";
import {
  createGeminiVillageLonghouse,
  GEMINI_VILLAGE_LONGHOUSE_AUTHOR,
  type GeminiLonghouseProfile
} from "./geminiVillageLonghouse";

const PROFILES: readonly GeminiLonghouseProfile[] = [
  "atlantic",
  "northern-wooded",
  "northern-urban",
  "stone-upland",
  "mediterranean"
];

function triangleCount(group: THREE.Group): number {
  let count = 0;
  group.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const positions = object.geometry.getAttribute("position");
    const index = object.geometry.getIndex();
    count += (index ? index.count : positions.count) / 3;
  });
  return count;
}

describe("Gemini 4 Neon village longhouse", () => {
  it.each(PROFILES)("builds grounded low and high tiers for %s with valid geometry", profile => {
    const low = createGeminiVillageLonghouse({ profile, length: 14, width: 5.5 }, "low");
    const high = createGeminiVillageLonghouse({ profile, length: 14, width: 5.5 }, "high");
    try {
      const lowBounds = new THREE.Box3().setFromObject(low.group);
      const highBounds = new THREE.Box3().setFromObject(high.group);

      expect(lowBounds.min.y).toBeCloseTo(0, 3);
      expect(highBounds.min.y).toBeCloseTo(0, 3);

      const lowSize = lowBounds.getSize(new THREE.Vector3());
      expect(lowSize.x).toBeGreaterThanOrEqual(14);
      expect(lowSize.x).toBeLessThan(17.5);
      expect(lowSize.z).toBeGreaterThanOrEqual(5.5);
      expect(lowSize.z).toBeLessThan(8);
      expect(lowSize.y).toBeGreaterThan(3.5);
      expect(lowSize.y).toBeLessThan(7.5);

      expect(triangleCount(high.group)).toBeGreaterThan(triangleCount(low.group));

      for (const mesh of [...low.pickables, ...high.pickables]) {
        const normals = mesh.geometry.getAttribute("normal");
        expect(normals).toBeDefined();
        for (let i = 0; i < normals.count; i++) {
          expect(Number.isFinite(normals.getX(i))).toBe(true);
          expect(Number.isFinite(normals.getY(i))).toBe(true);
          expect(Number.isFinite(normals.getZ(i))).toBe(true);
        }
      }
    } finally {
      low.dispose();
      high.dispose();
    }
  });

  it("registers Gemini 4 Neon variants on village-house.longhouse with full MV presentation options", () => {
    const longhouse = villageHouseModels.find(model => model.id === "village-house.longhouse");
    expect(longhouse).toBeDefined();

    const geminiVariants = longhouse!.variants!.filter(v => v.author === GEMINI_VILLAGE_LONGHOUSE_AUTHOR);
    expect(geminiVariants.map(v => v.level).sort()).toEqual(["high", "low"]);

    for (const variant of geminiVariants) {
      expect(longhouse!.presentation?.applies(variant.id)).toBe(true);
    }

    const highId = geminiVariants.find(v => v.level === "high")!.id;
    const defaultModel = longhouse!.presentation!.create(highId, {
      profile: "atlantic",
      length: "14",
      width: "5.5",
      entrance: "eave",
      end: "right"
    });
    const wideGableLeft = longhouse!.presentation!.create(highId, {
      profile: "stone-upland",
      length: "19",
      width: "6",
      entrance: "gable",
      end: "left"
    });
    try {
      const dSize = new THREE.Box3().setFromObject(defaultModel.group).getSize(new THREE.Vector3());
      const wSize = new THREE.Box3().setFromObject(wideGableLeft.group).getSize(new THREE.Vector3());
      expect(wSize.x).toBeGreaterThan(dSize.x + 3.5);
      expect(wSize.z).toBeGreaterThan(dSize.z);
    } finally {
      defaultModel.dispose();
      wideGableLeft.dispose();
    }
  });

  it("keeps CE adoption on Claude Opus 5.5 for both low and high tiers", () => {
    expect(adoptedVariant("medieval.village-house.longhouse", "low").author).toBe("Claude Opus 5.5");
    expect(adoptedVariant("medieval.village-house.longhouse", "high").author).toBe("Claude Opus 5.5");
  });
});
