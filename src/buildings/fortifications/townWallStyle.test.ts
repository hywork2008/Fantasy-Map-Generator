import { describe, expect, it } from "vitest";
import { HISTORICAL_PERIODS } from "@/types/historicalPeriod";
import {
  townWallFramePoint,
  townWallPartScale,
  townWallStationFrame,
  townWallStyle,
  townWallTowerPart
} from "./townWallStyle";

describe("town wall styles", () => {
  it("maps every period to its style (§9 decisions 3 and 5)", () => {
    expect(townWallStyle("classicalAntiquity", "a")).toBe("roman");
    expect(townWallStyle("earlyMedieval", "a")).toBe("late-roman");
    expect(townWallStyle("lateMedieval", "a")).toBe("late-medieval");
    expect(townWallStyle("maritimeEra", "a")).toBe("artillery");
    for (const period of HISTORICAL_PERIODS) expect(townWallStyle(period, "a")).toBeDefined();
  });

  it("chooses square or round high-medieval towers per town, about 60 % square (decision 4)", () => {
    const styles = Array.from({ length: 400 }, (_, i) => townWallStyle("highMedieval", `town-${i}`));
    expect(new Set(styles)).toEqual(new Set(["high-medieval-square", "high-medieval-round"]));
    const square = styles.filter(style => style === "high-medieval-square").length / styles.length;
    expect(square).toBeGreaterThan(0.5);
    expect(square).toBeLessThan(0.7);
    expect(townWallStyle("highMedieval", "town-7")).toBe(styles[7]);
  });

  it("frames a tower on the curtain with its field side away from the town, never mirrored", () => {
    const part = townWallTowerPart("late-medieval", "a")!;
    expect(part.id).toBe("late-medieval.d-tower");
    // A wall running east with the town to the north: the drum projects south.
    const frame = townWallStationFrame(part, [10, 0], [5, 0], [10, 50], 8);
    expect(frame.field[0]).toBeCloseTo(0);
    expect(frame.field[1]).toBeCloseTo(-1);
    expect(frame.scale).toBe(townWallPartScale(8));
    const front = townWallFramePoint(frame, 0, 5);
    expect(front[1]).toBeLessThan(0);
    // Part +X, field +Z and up form a right-handed frame: +X is the field turned a quarter left.
    const right = townWallFramePoint(frame, 1, 0);
    expect(right[0] - 10).toBeCloseTo(-frame.field[1]);
    expect(right[1]).toBeCloseTo(frame.field[0]);
  });
});
