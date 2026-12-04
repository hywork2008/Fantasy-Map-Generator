import { describe, expect, it } from "vitest";
import { isRiverLane, isSeaLane, routeVessel } from "./routeVessel";

describe("routeVessel", () => {
  it("reads the vessel of lanes generated from stage H4", () => {
    expect(routeVessel({ group: "searoutes", vessel: "sea" })).toBe("sea");
    expect(routeVessel({ group: "searoutes", vessel: "river" })).toBe("river");
  });

  it("derives the vessel of older lanes from the legacy river marker", () => {
    expect(routeVessel({ group: "searoutes", navigation: "river" })).toBe("river");
    expect(routeVessel({ group: "searoutes" })).toBe("sea");
  });

  it("has no vessel on land routes", () => {
    expect(routeVessel({ group: "roads" })).toBeNull();
    expect(isSeaLane({ group: "trails" })).toBe(false);
    expect(isRiverLane({ group: "trails" })).toBe(false);
  });
});
