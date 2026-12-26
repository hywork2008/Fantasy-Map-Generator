import { describe, expect, it } from "vitest";
import { HISTORICAL_PERIODS } from "@/types/historicalPeriod";
import { fortificationPart } from "./fortificationManifest";
import {
  timberWallStyle,
  townWallFramePoint,
  townWallGatePart,
  townWallHasCurtain,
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
    const part = fortificationPart("late-medieval.d-tower")!;
    // A wall running east with the town to the north: the drum projects south.
    const frame = townWallStationFrame(part, [10, 0], [5, 0], [10, 50], 8);
    expect(frame.field[0]).toBeCloseTo(0);
    expect(frame.field[1]).toBeCloseTo(-1);
    expect(frame.scale).toBe(townWallPartScale(8, part));
    const front = townWallFramePoint(frame, 0, 5);
    expect(front[1]).toBeLessThan(0);
    // Part +X, field +Z and up form a right-handed frame: +X is the field turned a quarter left.
    const right = townWallFramePoint(frame, 1, 0);
    expect(right[0] - 10).toBeCloseTo(-frame.field[1]);
    expect(right[1]).toBeCloseTo(frame.field[0]);
  });

  it("gives late-medieval towns D-shaped or square towers, one kind per town, and the twin-tower gatehouse", () => {
    const towers = Array.from({ length: 200 }, (_, i) => townWallTowerPart("late-medieval", `town-${i}`)!.id);
    expect(new Set(towers)).toEqual(new Set(["late-medieval.d-tower", "late-medieval.square-tower"]));
    expect(townWallTowerPart("late-medieval", "town-3")!.id).toBe(towers[3]);
    const gate = townWallGatePart("late-medieval")!;
    expect(gate.kind).toBe("gate");
    const passage = gate.sockets.find(socket => socket.kind === "passage");
    expect(passage?.kind === "passage" && passage.passageWidth).toBeGreaterThanOrEqual(3.5);
    expect(townWallHasCurtain("late-medieval")).toBe(true);
  });

  it("gives towns of the gunpowder age the low roundel and the roundel gate in rusticated sandstone", () => {
    for (const period of ["ageOfExploration", "maritimeEra"] as const) {
      const style = townWallStyle(period, "any");
      expect(townWallTowerPart(style, "any")!.id).toBe("artillery.roundel");
      const gate = townWallGatePart(style)!;
      expect(gate.id).toBe("artillery.gate");
      expect(gate.material).toBe("rusticated-sandstone");
      const passage = gate.sockets.find(socket => socket.kind === "passage");
      expect(passage?.kind === "passage" && passage.passageWidth).toBeGreaterThanOrEqual(4);
      expect(townWallHasCurtain(style)).toBe(true);
    }
  });

  it("gives late-antique and early-medieval towns the U-shaped tower and the twin-tower gate in opus mixtum", () => {
    for (const period of ["lateAntiquity", "earlyMedieval"] as const) {
      const style = townWallStyle(period, "any");
      expect(townWallTowerPart(style, "any")!.id).toBe("late-roman.u-tower");
      const gate = townWallGatePart(style)!;
      expect(gate.id).toBe("late-roman.gate");
      expect(gate.material).toBe("late-roman-mixtum");
      expect(townWallHasCurtain(style)).toBe(true);
    }
  });

  it("gives high-medieval towns square or round towers and the matching gate, one kind per town", () => {
    const parts = new Map<string, string>();
    for (let i = 0; i < 50; i++) {
      const style = townWallStyle("highMedieval", `town-${i}`)!;
      parts.set(townWallTowerPart(style, `town-${i}`)!.id, townWallGatePart(style)!.id);
      expect(townWallHasCurtain(style)).toBe(true);
    }
    expect(parts).toEqual(
      new Map([
        ["high-medieval.square-tower", "high-medieval.gate-tower"],
        ["high-medieval.round-tower", "high-medieval.twin-round-gate"]
      ])
    );
  });

  it("gives classical towns the square Roman tower and the double-arched gate in Roman ashlar", () => {
    expect(townWallTowerPart("roman", "any")!.id).toBe("roman.square-tower");
    const gate = townWallGatePart("roman")!;
    expect(gate.id).toBe("roman.gate");
    expect(gate.material).toBe("roman-ashlar");
    const passage = gate.sockets.find(socket => socket.kind === "passage");
    expect(passage?.kind === "passage" && passage.lanes).toBe(2);
    expect(townWallHasCurtain("roman")).toBe(true);
  });

  it("gives a small place a plain palisade and a larger one a timber wall with watchtowers", () => {
    expect(timberWallStyle(499)).toBe("timber-palisade");
    expect(timberWallStyle(500)).toBe("timber-towered");
    expect(timberWallStyle(undefined)).toBe("timber-towered");
    expect(townWallTowerPart("timber-palisade", "any")).toBeUndefined();
    expect(townWallGatePart("timber-palisade")!.id).toBe("timber-palisade.gate");
    const tower = townWallTowerPart("timber-towered", "any")!;
    expect(tower.id).toBe("timber-towered.watchtower");
    expect(townWallGatePart("timber-towered")!.id).toBe("timber-towered.gate-tower");
    // Timber parts are modelled at the timber wall's own height, so they stand at full size on it.
    expect(townWallPartScale(4.5, tower)).toBe(1);
  });
});
