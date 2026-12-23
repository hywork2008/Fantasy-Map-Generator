import { describe, expect, it } from "vitest";
import type { FortTerrainArchetype } from "@/city-editor/types/generationSettings";
import { resolveFortTerrainArchetype } from "./fortTerrainArchetypes";

describe("fortTerrainArchetypes (Phase T2)", () => {
  it("resolves weighted auto-selection across environments, styles, and explicit overrides", () => {
    expect(resolveFortTerrainArchetype({ seed: "off", fortTerrain: "off" })).toBeUndefined();
    expect(resolveFortTerrainArchetype({ seed: "explicit", fortTerrain: "mountain-pass" })).toBe("mountain-pass");
    expect(resolveFortTerrainArchetype({ seed: "tpl", terrainTemplate: "spur" })).toBeUndefined();

    let lowlandCount = 0;
    const total = 200;
    for (let i = 0; i < total; i++) {
      const a = resolveFortTerrainArchetype({ seed: `t2-inland-${i}` });
      expect(a).toBeDefined();
      if (a === "lowland-moated") lowlandCount++;
    }
    // §3.2 / §10-5: ~90% upland strongholds, ~10% lowland-moated.
    expect(lowlandCount).toBeGreaterThanOrEqual(8);
    expect(lowlandCount).toBeLessThanOrEqual(38);

    // Motte-and-bailey favors lowland-moated (75%) or river-bend / escarpment-edge.
    let motteLow = 0;
    for (let i = 0; i < 60; i++) {
      if (resolveFortTerrainArchetype({ seed: `m-${i}`, castleStyle: "motte-bailey" }) === "lowland-moated") motteLow++;
    }
    expect(motteLow).toBeGreaterThan(30);

    // River + coast prioritizes coastal-headland and river-bend.
    const rcCounts = new Map<FortTerrainArchetype, number>();
    for (let i = 0; i < 120; i++) {
      const a = resolveFortTerrainArchetype({ seed: `rc-${i}`, hasRivers: true, hasCoast: true })!;
      rcCounts.set(a, (rcCounts.get(a) ?? 0) + 1);
    }
    expect((rcCounts.get("coastal-headland") ?? 0) + (rcCounts.get("river-bend") ?? 0)).toBeGreaterThan(45);

    // Explicit elevationPreset & approachMode constraints (§3.2 / §6.1).
    expect(["mountain-pass", "river-bend", "spur-fort"]).toContain(
      resolveFortTerrainArchetype({ seed: "val", elevationPreset: "valley" })
    );
    expect(["lowland-moated", "river-bend", "escarpment-edge"]).toContain(
      resolveFortTerrainArchetype({ seed: "moat", approachMode: "barbican-moat" })
    );
  });

  it("follows §6.1 interaction matrix across fortTerrain, elevationPreset, terrainField, approachMode and siteTerrain", () => {
    // 1. `fortTerrain: "off"` always suppresses broad stronghold terrain.
    expect(resolveFortTerrainArchetype({ seed: "m1", fortTerrain: "off", elevationPreset: "valley" })).toBeUndefined();
    // 2. Explicit `terrainField.template` (except `"cells"`) suppresses `"auto"` stronghold terrain, whereas explicit archetype overrides.
    expect(resolveFortTerrainArchetype({ seed: "m2", fortTerrain: "auto", terrainTemplate: "crag" })).toBeUndefined();
    expect(resolveFortTerrainArchetype({ seed: "m2", fortTerrain: "spur-fort", terrainTemplate: "crag" })).toBe(
      "spur-fort"
    );
    expect(resolveFortTerrainArchetype({ seed: "m2", fortTerrain: "auto", terrainTemplate: "cells" })).toBeDefined();
    // 3. Explicit `elevationPreset` filters compatible archetypes while macro-composing.
    expect(["escarpment-edge", "spur-fort", "coastal-headland", "cuesta-crest"]).toContain(
      resolveFortTerrainArchetype({ seed: "m3", fortTerrain: "auto", elevationPreset: "slope" })
    );
    expect(["summit-crag", "ridge-crest", "spur-fort", "crag-and-tail", "pinnacle"]).toContain(
      resolveFortTerrainArchetype({ seed: "m4", fortTerrain: "auto", elevationPreset: "dome" })
    );
    expect(["lowland-moated", "summit-crag", "pinnacle"]).toContain(
      resolveFortTerrainArchetype({ seed: "m5", fortTerrain: "auto", elevationPreset: "basin" })
    );
    // 4. Explicit `castle.siteTerrain: "low-hill"` and `"cliff-crag"` align with compatible archetypes.
    expect(["spur-fort", "escarpment-edge", "river-bend", "crag-and-tail", "lowland-moated"]).toContain(
      resolveFortTerrainArchetype({ seed: "m6", fortTerrain: "auto", siteTerrain: "low-hill" })
    );
    expect(resolveFortTerrainArchetype({ seed: "m7", fortTerrain: "auto", siteTerrain: "cliff-crag" })).not.toBe(
      "lowland-moated"
    );
  });
});
