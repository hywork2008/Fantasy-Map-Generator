import { describe, expect, it } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import { drawsPlannedLine } from "./townDeadEnds";

describe("drawsPlannedLine", () => {
  const planned: Point[] = [
    [0, 0],
    [30, 0],
    [30, 40]
  ];
  it("knows a planned street whole or cut back at either end", () => {
    expect(drawsPlannedLine(planned, planned)).toBe(true);
    expect(drawsPlannedLine([planned[0], [12, 0]], planned)).toBe(true);
    expect(drawsPlannedLine([planned[0], planned[1], [30, 9]], planned)).toBe(true);
    expect(drawsPlannedLine([[30, 9], planned[2]], planned)).toBe(true);
  });
  it("refuses a street that runs elsewhere, on past the plan's, or the other way", () => {
    expect(drawsPlannedLine([planned[0], [12, 1]], planned)).toBe(false);
    expect(drawsPlannedLine([planned[0], [31, 0]], planned)).toBe(false);
    expect(drawsPlannedLine([...planned].reverse(), planned)).toBe(false);
  });
});
