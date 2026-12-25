import { describe, expect, it } from "vitest";
import { EXPECTED_CASTLE_QUARTERS } from "@/city-editor/generators/vector/generation/castleProfile";
import { CITADEL_QUARTERS, estimateTownWallPhysicalBill } from "./townWallEstimate";
import { evaluatePhysicalBill, PENCE_PER_SP } from "./valuation";

describe("town wall estimate (docs/plan/town-wall-valuation-1300.md)", () => {
  it("comes to what the walls of Caernarfon cost", () => {
    const bill = estimateTownWallPhysicalBill(734, "stone", { towers: 8, gates: 2 });
    const pounds = (evaluatePhysicalBill(bill, { profile: "castle-site-sourced" }).totalValueSp * PENCE_PER_SP) / 240;
    expect(pounds).toBeGreaterThan(3_500 * 0.9);
    expect(pounds).toBeLessThan(3_500 * 1.1);
  });

  it("quarters the people City Editor's castles do", () => {
    expect(CITADEL_QUARTERS.small).toBe(EXPECTED_CASTLE_QUARTERS.small);
    expect(CITADEL_QUARTERS.standard).toBe(EXPECTED_CASTLE_QUARTERS.standard);
  });
});
