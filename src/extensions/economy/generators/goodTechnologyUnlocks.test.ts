import { describe, expect, it } from "vitest";
import { TECHNOLOGY_DEFINITION_BY_ID } from "../../../generators/technologyDefinitions";
import { GOODS_DATA } from "./goods-generator";
import { GOOD_MANUFACTURE_TECHNOLOGY_MINIMUM, listGoodTechnologyUnlocks } from "./goodTechnologyUnlocks";

describe("listGoodTechnologyUnlocks", () => {
  const unlocks = listGoodTechnologyUnlocks(GOODS_DATA);

  it("lists every technology-gated Good at the manufacture stage", () => {
    const gated = GOODS_DATA.filter(good => good.requiredTechnology);
    expect(gated.length).toBeGreaterThan(0);
    for (const good of gated) {
      expect(unlocks).toContainEqual(
        expect.objectContaining({
          technologyId: good.requiredTechnology,
          minimum: GOOD_MANUFACTURE_TECHNOLOGY_MINIMUM,
          label: good.name
        })
      );
    }
  });

  it("includes state-only gates and names only defined technologies", () => {
    expect(unlocks).toContainEqual(expect.objectContaining({ technologyId: "distillation", label: "Liquor" }));
    expect(unlocks.filter(unlock => !TECHNOLOGY_DEFINITION_BY_ID.has(unlock.technologyId))).toEqual([]);
  });
});
