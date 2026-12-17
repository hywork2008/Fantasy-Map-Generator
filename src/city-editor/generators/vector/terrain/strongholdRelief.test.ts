import { describe, expect, it } from "vitest";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { naturalHeightFunction } from "@/city-editor/generators/vector/relief";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import { sampleStrongholdReliefMetrics } from "@/city-editor/generators/vector/validation/fortTerrainMetrics";
import { FORT_RELIEF_CLASS_SPECS, resolveFortReliefClass, STRONGHOLD_MAX_RISE_METERS } from "./strongholdBlueprint";
import { buildStrongholdRelief, type StrongholdReliefInput } from "./strongholdRelief";

const BASE: StrongholdReliefInput = {
  seed: "stronghold-test",
  archetype: "summit-crag",
  reliefClass: "mountain",
  hub: [0, 0],
  townExtentMeters: 800,
  rangeExtentMeters: 4000,
  castleRadiusMeters: 28
};

describe("stronghold blueprint and relief (steep-stronghold H2)", () => {
  it("resolves the relief class: lowland moats are hills, an asked class holds, auto draws by seed", () => {
    expect(resolveFortReliefClass("s", "lowland-moated", "mountain")).toBe("hill");
    expect(resolveFortReliefClass("s", "mesa", "upland")).toBe("upland");
    expect(resolveFortReliefClass("s", "pinnacle")).toBe(resolveFortReliefClass("s", "pinnacle", "auto"));
    expect(resolveFortReliefClass("s", "mountain-pass", "auto")).not.toBe("hill");
  });

  it("raises the castle over its foot hub by the class's rise, with the class's cliffs, deterministically", () => {
    const res = buildStrongholdRelief(BASE),
      again = buildStrongholdRelief(BASE),
      b = res.blueprint,
      heightAt = naturalHeightFunction(res.relief);
    expect(JSON.stringify(again.relief)).toBe(JSON.stringify(res.relief));
    expect(b.feasible).toBe(true);
    const spec = FORT_RELIEF_CLASS_SPECS.mountain;
    expect(b.summitRise).toBeGreaterThanOrEqual(spec.rise[0]);
    expect(b.summitRise).toBeLessThanOrEqual(spec.rise[1]);
    // The hub stays off the rock: the ground there is the soft ground the rise is measured from.
    expect(heightAt(b.hub)).toBeCloseTo(res.hubMeters, 6);
    expect(heightAt(b.castlePoint)).toBeCloseTo(res.summitMeters, 6);
    const m = sampleStrongholdReliefMetrics(heightAt, b.castlePoint, b.hub, { castleRing: b.brow });
    // A summit crag's cliffs stand as rock bands over ledges (stepped castle §9.1): tall pitches, never one wall.
    expect(m.maxCliffMeters).toBeGreaterThanOrEqual(25);
    expect(m.maxCliffMeters).toBeLessThan(80);
    expect(b.crown?.dropMeters).toBeGreaterThan(0);
    expect(res.totalJsonChars).toBeLessThan(60_000);
  });

  it("keeps a landform's defining scarp as one sheer wall of the class's height", () => {
    const res = buildStrongholdRelief({ ...BASE, archetype: "escarpment-edge" }),
      b = res.blueprint,
      m = sampleStrongholdReliefMetrics(naturalHeightFunction(res.relief), b.castlePoint, b.hub, {
        castleRing: b.brow
      });
    expect(m.maxCliffMeters).toBeGreaterThanOrEqual(80);
  });

  it("holds the rise under its cap when the relief multiplier asks for more, and says so", () => {
    const res = buildStrongholdRelief({ ...BASE, elevationRelief: 8 });
    expect(res.blueprint.capped).toBe(true);
    expect(res.blueprint.summitRise).toBeLessThanOrEqual(STRONGHOLD_MAX_RISE_METERS);
  });

  it("passes the document check with its relief, terraces and ways up", () => {
    const res = buildStrongholdRelief({ ...BASE, archetype: "crag-and-tail", reliefClass: "upland", multiWard: true });
    // No gate plateau (redesign N2): the castle's lowest tier is its gate ward and only the confirmed road is graded.
    expect(res.blueprint.terraces.map(t => t.role)).toEqual(["lower-ward"]);
    const doc = createVectorDocument("stronghold-test", 2400);
    doc.frame.townExtentMeters = 800;
    doc.frame.rangeExtentMeters = 4000;
    doc.environment = { ...(doc.environment ?? { features: {}, hidden: [] }), relief: res.relief };
    expect(validateVectorDocument(doc)).toEqual([]);
  });
});
